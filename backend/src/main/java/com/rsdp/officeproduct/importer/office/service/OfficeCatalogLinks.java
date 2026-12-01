package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RsdpMainProperties;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import org.springframework.beans.BeanUtils;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.util.UriComponentsBuilder;

import java.io.IOException;
import java.math.BigDecimal;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/** Confirmed RSDP links hide the entire public model for the signed-in workspace. */
@Service
public class OfficeCatalogLinks {
    private final CurrentUserService users;
    private final RsdpMainProperties main;
    private final ObjectMapper json;
    private final String key;
    private final Set<String> workspaces;
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();

    public OfficeCatalogLinks(CurrentUserService users, RsdpMainProperties main, ObjectMapper json,
                              @Value("${RSDP_OFFICE_LINK_READ_KEY:}") String key,
                              @Value("${RSDP_OFFICE_LINK_WORKSPACES:}") String workspaces,
                              @Value("${RSDP_OFFICE_INTAKE_WORKSPACES:}") String intakeWorkspaces) {
        this.users = users;
        this.main = main;
        this.json = json;
        this.key = key;
        this.workspaces = Stream.concat(Arrays.stream(workspaces.split(",")), Arrays.stream(intakeWorkspaces.split(","))).map(String::strip)
            .filter(workspace -> !workspace.isEmpty()).collect(Collectors.toUnmodifiableSet());
    }

    public Set<String> hiddenRspuIds() {
        return policy().hidden();
    }

    /** Office workspace prices always use the separate Office price feed. */
    public boolean usesOfficePrices() {
        return users.authEnabled();
    }

    public BigDecimal variantPrice(String rspuId, String variantId) {
        if (rspuId == null || variantId == null) return null;
        var price = policy().prices().get(variantId);
        return price != null && price.rspuId().equals(rspuId) ? price.amount() : null;
    }

    public BigDecimal productPrice(String rspuId) {
        return rspuId == null ? null : policy().minimums().get(rspuId);
    }

    public List<Replacement> replacements(String rspuId, String variantId) {
        return policy().links().stream().filter(link -> link.rspuId().equals(rspuId))
            .map(link -> new Replacement(link.localProductId(), variantId == null ? null : link.localVariant(variantId)))
            .filter(link -> variantId == null || link.localVariantId() != null).toList();
    }

    public ProductListItemDto priceSummary(ProductListItemDto product) {
        if (!usesOfficePrices()) return product;
        var result = new ProductListItemDto();
        BeanUtils.copyProperties(product, result);
        result.setRetailPrice(productPrice(product.getRspuId()));
        return result;
    }

    public OfficeProductDto priceVariant(OfficeProductDto product) {
        if (product == null || !usesOfficePrices()) return product;
        var result = new OfficeProductDto();
        BeanUtils.copyProperties(product, result);
        var price = variantPrice(product.getRspuId(), product.getId());
        result.setPrice(price == null ? BigDecimal.ZERO : price);
        return result;
    }

    private Policy policy() {
        if (workspaces.isEmpty()) return Policy.EMPTY;
        var request = RequestContextHolder.getRequestAttributes();
        String attribute = OfficeCatalogLinks.class.getName();
        if (request != null && request.getAttribute(attribute, RequestAttributes.SCOPE_REQUEST) instanceof Policy snapshot) {
            return snapshot;
        }
        var user = users.currentUser();
        String workspace = user == null ? null : user.getWorkspaceId();
        var snapshot = workspace != null && workspaces.contains(workspace) ? read(workspace) : Policy.EMPTY;
        if (request != null) request.setAttribute(attribute, snapshot, RequestAttributes.SCOPE_REQUEST);
        return snapshot;
    }

    public void requirePublicProduct(String rspuId) {
        if (rspuId != null && hiddenRspuIds().contains(rspuId)) {
            throw new BusinessException(404, "该款式由当前工作区的本地商品提供，请在本地商品中查看");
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
        if (response == null || response.links() == null || response.prices() == null) throw unavailable();
        var hidden = new HashSet<String>();
        var prices = new HashMap<String, Price>();
        var minimums = new HashMap<String, BigDecimal>();
        for (var link : response.links()) {
            if (link == null || blank(link.localProductId()) || blank(link.rspuId()) || link.variants() == null) throw unavailable();
            UUID.fromString(link.localProductId());
            hidden.add(link.rspuId());
            for (var entry : link.variants().entrySet()) {
                if (blank(entry.getKey()) || blank(entry.getValue())) throw unavailable();
                UUID.fromString(entry.getKey());
            }
        }
        for (var price : response.prices()) {
            if (price == null || blank(price.rspuId()) || blank(price.variantId()) || price.amount() == null
                    || price.amount().signum() <= 0) throw unavailable();
            if (hidden.contains(price.rspuId())) continue;
            if (prices.putIfAbsent(price.variantId(), price) != null) throw unavailable();
            minimums.merge(price.rspuId(), price.amount(), BigDecimal::min);
        }
        return new Policy(Set.copyOf(hidden), List.copyOf(response.links()), Map.copyOf(prices), Map.copyOf(minimums));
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
    private record Price(String rspuId, String variantId, BigDecimal amount) {}
    private record PolicyResponse(List<Link> links, List<Price> prices) {}
    private record PolicyEnvelope(int code, PolicyResponse data) {}
    private record Policy(Set<String> hidden, List<Link> links, Map<String, Price> prices, Map<String, BigDecimal> minimums) {
        private static final Policy EMPTY = new Policy(Set.of(), List.of(), Map.of(), Map.of());
    }
}
