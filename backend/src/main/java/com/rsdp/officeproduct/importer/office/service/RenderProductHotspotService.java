package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest.SceneReference.InstanceProjection;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
final class RenderProductHotspotService {
    private final RenderProperties.ProductHotspots limits;

    RenderProductHotspotService(RenderProperties properties) {
        limits = properties.getProductHotspots();
    }

    private record Box(int left, int top, int right, int bottom) {
        static Box read(JsonNode value) {
            if (value == null || !value.isArray() || value.size() != 4) return null;
            for (var point : value) {
                if (!point.canConvertToExactIntegral() || !point.canConvertToInt() || point.intValue() < 0 || point.intValue() > 1000) return null;
            }
            var box = new Box(value.get(0).intValue(), value.get(1).intValue(), value.get(2).intValue(), value.get(3).intValue());
            return box.left < box.right && box.top < box.bottom ? box : null;
        }

        double area() { return (right - left) * (bottom - top); }

        double iou(Box other) {
            double intersection = Math.max(0, Math.min(right, other.right) - Math.max(left, other.left))
                * Math.max(0, Math.min(bottom, other.bottom) - Math.max(top, other.top));
            return intersection / (area() + other.area() - intersection);
        }

        boolean matches(Box other, RenderProperties.ProductHotspots limits) {
            double ratio = other.area() / area();
            double distance = Math.hypot(left + right - other.left - other.right, top + bottom - other.top - other.bottom) / 2;
            return ratio >= limits.getMinAreaRatio() && ratio <= limits.getMaxAreaRatio() && iou(other) >= limits.getMinIou()
                && distance <= limits.getMaxCenterOffset() * Math.hypot(right - left, bottom - top);
        }
    }

    static ObjectNode prepare(RenderFurnitureBindings.Prepared bindings, List<InstanceProjection> projections) {
        var invalid = new BusinessException("家具可见区域与生成快照不一致，请重新导出装修底图");
        if (projections.size() != bindings.items().size()) throw invalid;
        Map<String, InstanceProjection> byId = new HashMap<>();
        for (var projection : projections) {
            if (projection == null || byId.put(projection.furnitureId(), projection) != null) throw invalid;
            if ("VISIBLE".equals(projection.visibility())) {
                if (Box.read(projection.bbox1000()) == null) throw invalid;
            } else if (!"NOT_VISIBLE".equals(projection.visibility())
                || projection.bbox1000() != null && !projection.bbox1000().isNull()) throw invalid;
        }
        var result = JsonNodeFactory.instance.objectNode().put("version", "product-hotspots-v1")
            .put("coordinateSystem", "IMAGE_1000").put("status", "PENDING").put("locatedCount", 0);
        var items = result.putArray("items");
        for (var binding : bindings.items()) {
            var projection = byId.get(binding.furnitureId());
            if (projection == null) throw invalid;
            if (!binding.selected()) continue;
            var item = items.addObject().put("furnitureId", binding.furnitureId()).put("furnitureReferenceId", binding.referenceId())
                .put("productId", binding.productId()).put("productReferenceId", binding.productReferenceId()).put("status", "PENDING");
            if ("VISIBLE".equals(projection.visibility())) item.set("projectedBbox1000", projection.bbox1000().deepCopy());
        }
        return result.put("totalCount", items.size());
    }

    static boolean validBox(JsonNode coordinates) { return Box.read(coordinates) != null; }

    ObjectNode resolve(ObjectNode pending, JsonNode audit) {
        ObjectNode result = pending.deepCopy();
        Map<String, JsonNode> observed = new HashMap<>();
        for (var observation : audit.path("items")) observed.put(observation.path("furnitureReferenceId").asText(), observation);
        boolean usable = "PASS".equals(audit.at("/composition/status").asText());
        record Candidate(ObjectNode item, JsonNode coordinates, Box box) {}
        List<Candidate> candidates = new ArrayList<>();
        for (var node : result.path("items")) {
            var item = (ObjectNode) node;
            item.put("status", "UNLOCATED");
            var evidence = observed.get(item.path("furnitureReferenceId").asText());
            Box expected = Box.read(item.get("projectedBbox1000"));
            if (expected == null) item.put("reason", "NOT_VISIBLE");
            else if (!usable || evidence == null) item.put("reason", "UNVERIFIED");
            else if (!"PASS".equals(evidence.path("status").asText())
                || !item.path("productReferenceId").equals(evidence.path("observedProductReferenceId"))) item.put("reason", "UNVERIFIED");
            else if (!"VISIBLE".equals(evidence.path("visibility").asText())) item.put("reason", "NOT_VISIBLE");
            else {
                var coordinates = evidence.path("resultBbox1000");
                var box = Box.read(coordinates);
                if (box == null || !expected.matches(box, limits)) item.put("reason", "POSITION_MISMATCH");
                else candidates.add(new Candidate(item, coordinates, box));
            }
        }
        int located = 0;
        for (var candidate : candidates) {
            var item = candidate.item();
            if (candidates.stream().anyMatch(other -> other != candidate && candidate.box().iou(other.box()) >= limits.getDuplicateIou())) {
                item.put("reason", "CONFLICT");
            } else {
                item.put("status", "LOCATED").put("source", "VISION_VERIFIED").set("resultBbox1000", candidate.coordinates());
                located++;
            }
        }
        return result.put("locatedCount", located).put("status", located == 0 ? "UNAVAILABLE"
            : located == result.path("items").size() ? "READY" : "PARTIAL");
    }
}
