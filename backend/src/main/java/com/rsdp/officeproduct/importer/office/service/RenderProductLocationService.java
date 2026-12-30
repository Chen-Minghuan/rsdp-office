package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.office.service.RenderProductHotspotService.Box;
import com.rsdp.officeproduct.importer.service.vision.VisionFailure;
import com.rsdp.officeproduct.importer.service.vision.VisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionRequest;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.TimeUnit;
import java.util.function.Supplier;

@Service
@Slf4j
final class RenderProductLocationService {
    enum Scope {
        VISION_FULL, VISION_REGION;

        int maxTokens(int count) {
            return this == VISION_FULL ? Math.clamp(8192L + count * 200L, 16384, 32768)
                : Math.clamp(4096L + count * 200L, 8192, 16384);
        }
    }

    private final RenderLocationModelResolver models;
    private final RenderProductHotspotService hotspots;
    private final RenderProperties.ProductHotspots limits;

    RenderProductLocationService(RenderLocationModelResolver models, RenderProductHotspotService hotspots, RenderProperties properties) {
        this.models = models;
        this.hotspots = hotspots;
        limits = properties.getProductHotspots();
    }

    ObjectNode locate(ObjectNode pending, Supplier<byte[]> imageSource, Supplier<byte[]> guideSource,
                      long deadline, String renderId) {
        long started = System.nanoTime();
        var targets = pending.path("items");
        ObjectNode result;
        VisionModel model = null;
        byte[] image, guide;
        try {
            model = models.resolve(renderId);
            try {
                image = imageSource.get();
                guide = guideSource.get();
            } catch (RuntimeException unreadable) {
                throw new VisionFailure("UNAVAILABLE", JsonNodeFactory.instance.objectNode());
            }
            result = hotspots.resolve(pending, request(model, targets, image, guide, Scope.VISION_FULL));
        } catch (VisionFailure failure) {
            result = RenderProductHotspotService.unavailable(pending, failure.report().path("reason").asText());
            result.putArray("requests").add(report(failure.report(), Scope.VISION_FULL, targets.size(), started, model));
            return result;
        }
        if (targets.size() >= limits.getDenseThreshold() && limits.getMaxRegionRequests() > 0) {
            var groups = regions(targets, result.path("items"));
            if (!groups.isEmpty()) supplement(result, groups, image, guide, deadline, model);
        }
        log.info("Location raw={}, valid={}, recovered={}, located={}, candidates={}, reasons={}", result.get("rawBoxCount"),
            result.get("validBoxCount"), result.get("recoveredCount"), result.get("locatedCount"), result.get("candidateCount"), result.get("reasonCounts"));
        return result;
    }

    private ObjectNode report(ObjectNode diagnostics, Scope scope, int count, long started, VisionModel model) {
        var node = diagnostics.deepCopy().put("source", scope.name()).put("targetCount", count).put("maxTokens", scope.maxTokens(count));
        if (model != null) {
            var settings = model.settings();
            if (!node.hasNonNull("modelId")) node.put("modelId", settings.id());
            if (!node.hasNonNull("protocol")) node.put("protocol", settings.protocol());
            if (!node.hasNonNull("requestedModel")) node.put("requestedModel", settings.modelName());
            String gateway = new Connection(settings.baseUrl(), null).gatewayHost();
            if (gateway != null) node.put("gatewayHost", gateway);
        }
        if (!node.hasNonNull("reasoningEffort")) {
            node.put("reasoningEffort", VisionRequest.normalizeReasoningEffort(limits.getReasoningEffort()));
        }
        if (!node.has("elapsedMs")) node.put("elapsedMs", TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
        if (!node.hasNonNull("model")) node.put("model", node.path("requestedModel").asText(""));
        return node;
    }

    private JsonNode request(VisionModel model, JsonNode targets, byte[] image, byte[] guide, Scope scope) {
        long started = System.nanoTime();
        if (image == null || guide == null || image.length == 0 || guide.length == 0) {
            var settings = model.settings();
            throw new VisionFailure("REQUEST_REJECTED", JsonNodeFactory.instance.objectNode()
                .put("modelId", settings.id()).put("protocol", settings.protocol()).put("requestedModel", settings.modelName()));
        }
        var manifest = JsonNodeFactory.instance.arrayNode();
        for (var item : targets) manifest.addObject().put("furnitureReferenceId", item.path("furnitureReferenceId").asText())
            .put("type", item.path("type").asText());
        var prompt = PromptResources.load("prompts/render/product-hotspots.md") + "\n本次目标清单：" + manifest;
        var response = model.recognize(new VisionRequest(prompt, List.of(image, guide), scope.maxTokens(targets.size()), 0, limits.getReasoningEffort()));
        var items = response.content().path("items");
        if (!items.isArray()) throw new VisionFailure("INVALID_RESPONSE", report(response.diagnostics(), scope, targets.size(), started, model));
        var raw = JsonNodeFactory.instance.objectNode().put("model", response.model()).put("providerRequestId", response.providerRequestId());
        raw.set("items", items);
        return raw.set("diagnostics", report(response.diagnostics(), scope, targets.size(), started, model));
    }

    private List<Map.Entry<Integer,ArrayNode>> regions(JsonNode targets, JsonNode items) {
        var groups = new TreeMap<Integer,ArrayNode>();
        for (int index = 0; index < items.size(); index++) {
            var item = items.get(index);
            var box = Box.read(item.get("projectedBbox1000"));
            if (box == null || "LOCATED".equals(item.path("status").asText()) || "POSITION_MISMATCH".equals(item.path("reason").asText())) continue;
            int quadrant = (box.left() + box.right() >= 1000 ? 1 : 0) + (box.top() + box.bottom() >= 1000 ? 2 : 0);
            groups.computeIfAbsent(quadrant, key -> JsonNodeFactory.instance.arrayNode()).add(targets.get(index));
        }
        return groups.entrySet().stream().sorted(Comparator.comparingInt(entry -> -entry.getValue().size()))
            .limit(Math.min(2, limits.getMaxRegionRequests())).toList();
    }

    private Box region(int quadrant, ArrayNode targets) {
        int left = (quadrant % 2) * 500, top = (quadrant / 2) * 500;
        int right = left + 500, bottom = top + 500;
        for (var item : targets) {
            var box = Box.read(item.get("projectedBbox1000"));
            left = Math.min(left, box.left()); top = Math.min(top, box.top());
            right = Math.max(right, box.right()); bottom = Math.max(bottom, box.bottom());
        }
        double padding = Math.clamp(limits.getRegionPadding(), 0, 1);
        int horizontal = (int)Math.ceil((right - left) * padding), vertical = (int)Math.ceil((bottom - top) * padding);
        return new Box(Math.max(0, left - horizontal), Math.max(0, top - vertical), Math.min(1000, right + horizontal), Math.min(1000, bottom + vertical));
    }

    private void supplement(ObjectNode result, List<Map.Entry<Integer,ArrayNode>> groups, byte[] image, byte[] guide,
                            long deadline, VisionModel model) {
        try {
            var full = ImageIO.read(new ByteArrayInputStream(image));
            var labels = ImageIO.read(new ByteArrayInputStream(guide));
            if (full == null || labels == null) throw new IOException();
            for (var group : groups) {
                if (System.currentTimeMillis() >= deadline) break;
                var targets = group.getValue();
                var region = region(group.getKey(), targets);
                var crop = RenderLocationCrop.of(full, region);
                var report = result.withArray("requests").addObject().put("source", "VISION_REGION");
                report.putArray("cropPixels").add(crop.left()).add(crop.top()).add(crop.right()).add(crop.bottom());
                report.putArray("imageSize").add(crop.width()).add(crop.height());
                var ids = report.putArray("targets");
                targets.forEach(item -> ids.add(item.path("furnitureReferenceId")));
                long regionStarted = System.nanoTime();
                try {
                    var raw = request(model, targets, crop.png(full), RenderLocationCrop.of(labels, region).png(labels), Scope.VISION_REGION);
                    hotspots.supplement(result, targets, raw, report, crop);
                } catch (VisionFailure failure) {
                    report.setAll(report(failure.report(), Scope.VISION_REGION, targets.size(), regionStarted, model));
                } catch (IOException | RuntimeException failure) {
                    report.put("reason", "UNAVAILABLE");
                    report.setAll(report(report, Scope.VISION_REGION, targets.size(), regionStarted, model));
                }
            }
        } catch (IOException | RuntimeException failure) {
            result.put("regionFailure", "UNAVAILABLE");
        }
    }
}
