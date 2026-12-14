package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RsdpMainProperties;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogReader;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Confirmed RSDP links hide the entire public model within the user's Office catalog. */
@Service
public class OfficeCatalogLinks {
    private final CurrentUserService users;
    private final RsdpMainProperties main;
    private final ObjectMapper json;
    private final String key;
    private final Set<String> workspaces;
    private final LocalCatalogReader catalog;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public OfficeCatalogLinks(CurrentUserService users, RsdpMainProperties main, ObjectMapper json, LocalCatalogReader catalog,
                              @Value("${RSDP_OFFICE_LINK_READ_KEY:}") String key,
                              @Value("${RSDP_OFFICE_LINK_WORKSPACES:}") String workspaces,
                              @Value("${RSDP_OFFICE_INTAKE_WORKSPACES:}") String intakeWorkspaces) {
        this.users = users;
        this.main = main;
        this.json = json;
        this.catalog = catalog;
        this.key = key;
        this.workspaces = Stream.concat(Arrays.stream(workspaces.split(",")), Arrays.stream(intakeWorkspaces.split(","))).map(String::strip)
            .filter(workspace -> !workspace.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    public Set<String> hiddenRspuIds() {
        return policy().hidden();
    }

    /** Office sessions use source prices. Unauthenticated development retains legacy quotation pricing. */
    public boolean usesOfficePrices() {
        return users.authEnabled();
    }

    public List<Replacement> replacements(String rspuId, String variantId) {
        return policy().links().stream().filter(link -> link.rspuId().equals(rspuId))
            .map(link -> new Replacement(link.localProductId(), variantId == null ? null : link.localVariant(variantId)))
            .filter(link -> variantId == null || link.localVariantId() != null).toList();
    }

    /** 同一请求内，业务员自己的工厂与其获准查看的经销区分别解析同款覆盖。 */
    Set<String> hiddenForProject(String workspaceId) {
        return policy(LocalCatalogReader.Scope.catalog(workspaceId)).hidden();
    }

    private Policy policy() {
        if (workspaces.isEmpty()) return Policy.EMPTY;
        return policy(LocalCatalogReader.Scope.forUser(users.currentUser()));
    }

    private Policy policy(LocalCatalogReader.Scope scope) {
        if (workspaces.isEmpty() || !scope.canRead()) return Policy.EMPTY;
        var request = RequestContextHolder.getRequestAttributes();
        String cachePrefix = OfficeCatalogLinks.class.getName();
        String attribute = cachePrefix + ":scope:" + scope;
        if (request != null && request.getAttribute(attribute, RequestAttributes.SCOPE_REQUEST) instanceof Policy snapshot) {
            return snapshot;
        }
        var origins = catalog.originWorkspaces(scope);
        var visible = origins.stream().filter(workspaces::contains).collect(Collectors.toSet());
        if (request == null) return readPolicies(visible);
        // 共用目录的经销商工作区复用同一组来源的远端结果。
        String originsAttribute = cachePrefix + ":origins:" + visible.stream().sorted().toList();
        var snapshot = request.getAttribute(originsAttribute, RequestAttributes.SCOPE_REQUEST) instanceof Policy cached
            ? cached : readPolicies(visible);
        request.setAttribute(originsAttribute, snapshot, RequestAttributes.SCOPE_REQUEST);
        request.setAttribute(attribute, snapshot, RequestAttributes.SCOPE_REQUEST);
        return snapshot;
    }

    public void requirePublicProduct(String rspuId) {
        if (rspuId != null && hiddenRspuIds().contains(rspuId)) {
            throw new BusinessException(404, "该款式由 Office 本地商品提供，请在商品库查看本地版本");
        }
    }

    private Policy readPolicies(Set<String> origins) {
        if (origins.isEmpty()) return Policy.EMPTY;
        if (origins.size() == 1) return read(origins.iterator().next());
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var requests = origins.stream().sorted().map(workspace -> executor.submit(() -> read(workspace))).toList();
            var hidden = new HashSet<String>();
            var links = new ArrayList<Link>();
            for (var request : requests) {
                var policy = request.get();
                hidden.addAll(policy.hidden());
                links.addAll(policy.links());
            }
            return new Policy(Set.copyOf(hidden), List.copyOf(links));
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            throw unavailable();
        } catch (ExecutionException failure) {
            throw unavailable();
        }
    }

    private Policy read(String workspace) {
        if (key.getBytes(StandardCharsets.UTF_8).length < 32 || main.getBaseUrl().isBlank()) throw unavailable();
        try {
            var uri = UriComponentsBuilder.fromUriString(main.getBaseUrl().replaceAll("/+$", ""))
                .path("/api/v1/integrations/office-catalog-policy")
                .queryParam("workspaceId", "{workspace}").encode().buildAndExpand(workspace).toUri();
            var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(3))
                .header("X-Office-Link-Key", key).GET().build();
            var response = client.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw unavailable();
            var result = json.readerFor(PolicyEnvelope.class).without(com.fasterxml.jackson.databind.DeserializationFeature.FAIL_ON_UNKNOWN_PROPERTIES)
                .<PolicyEnvelope>readValue(response.body());
            if (result == null || result.code() != 200) throw unavailable();
            return parse(result.data());
        } catch (IOException | IllegalArgumentException failure) {
            throw unavailable();
        } catch (InterruptedException failure) {
            Thread.currentThread().interrupt();
            throw unavailable();
        }
    }

    private Policy parse(PolicyResponse response) {
        if (response == null || response.links() == null) throw unavailable();
        var hidden = new HashSet<String>();
        for (var link : response.links()) {
            if (link == null || blank(link.localProductId()) || blank(link.rspuId()) || link.variants() == null) throw unavailable();
            UUID.fromString(link.localProductId());
            hidden.add(link.rspuId());
            for (var entry : link.variants().entrySet()) {
                if (blank(entry.getKey()) || blank(entry.getValue())) throw unavailable();
                UUID.fromString(entry.getKey());
            }
        }
        return new Policy(Set.copyOf(hidden), List.copyOf(response.links()));
    }

    private static boolean blank(String value) {
        return value == null || value.isBlank();
    }

    private BusinessException unavailable() {
        return new BusinessException(503, "公共同款关系暂不可核对，本地商品仍可使用");
    }

    public record Replacement(String localProductId, String localVariantId) {}
    private record Link(String localProductId, String rspuId, Map<String, String> variants) {
        String localVariant(String publicVariantId) {
            var matches = variants.entrySet().stream().filter(entry -> publicVariantId.equals(entry.getValue())).toList();
            return matches.size() == 1 ? matches.getFirst().getKey() : null;
        }
    }
    private record PolicyResponse(List<Link> links) {}
    private record PolicyEnvelope(int code, PolicyResponse data) {}
    private record Policy(Set<String> hidden, List<Link> links) {
        private static final Policy EMPTY = new Policy(Set.of(), List.of());
    }
}
