package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest.SceneReference.InstanceProjection;
import org.springframework.stereotype.Service;
import java.util.*;

@Service
final class RenderProductHotspotService {
    private static final Set<String> VISIBILITY = Set.of("VISIBLE", "OCCLUDED", "OUTSIDE", "MISSING", "UNCERTAIN");
    private final RenderProperties.ProductHotspots limits;

    RenderProductHotspotService(RenderProperties properties) {
        limits = properties.getProductHotspots();
    }

    record Box(int left, int top, int right, int bottom) {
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

        boolean matches(Box other, RenderProperties.ProductHotspots limits, ObjectNode item) {
            double ratio = other.area() / area();
            double distance = Math.hypot(left + right - other.left - other.right, top + bottom - other.top - other.bottom) / 2;
            double offset = distance / Math.hypot(right - left, bottom - top);
            double overlap = iou(other);
            item.put("areaRatio", ratio).put("centerOffset", offset).put("iou", overlap);
            return ratio >= limits.getMinAreaRatio() && ratio <= limits.getMaxAreaRatio() && overlap >= limits.getMinIou()
                && offset <= limits.getMaxCenterOffset();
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
        var result = JsonNodeFactory.instance.objectNode().put("version", "product-hotspots-v2")
            .put("coordinateSystem", "IMAGE_1000").put("status", "PENDING").put("locatedCount", 0);
        var items = result.putArray("items");
        for (var binding : bindings.items()) {
            var projection = byId.get(binding.furnitureId());
            if (projection == null) throw invalid;
            if (!binding.selected()) continue;
            var item = items.addObject().put("furnitureId", binding.furnitureId()).put("furnitureReferenceId", binding.referenceId())
                .put("productId", binding.productId()).put("productReferenceId", binding.productReferenceId())
                .put("type", binding.type()).put("status", "PENDING");
            if ("VISIBLE".equals(projection.visibility())) item.set("projectedBbox1000", projection.bbox1000().deepCopy());
        }
        return result.put("totalCount", items.size());
    }

    static ObjectNode unavailable(ObjectNode pending, String reason) {
        var result = pending.deepCopy();
        for (var item : result.path("items")) ((ObjectNode)item).put("status", "UNLOCATED").put("reason", reason);
        return summarize(result.put("reason", reason).put("recoveredCount", 0));
    }

    ObjectNode resolve(ObjectNode pending, JsonNode raw) {
        var result = pending.deepCopy();
        var report = result.putArray("requests").addObject();
        apply(result, pending.path("items"), raw, report, null);
        return summarize(result.put("rawBoxCount", report.path("rawBoxCount").asInt())
            .put("validBoxCount", report.path("validBoxCount").asInt()).put("recoveredCount", 0));
    }

    void supplement(ObjectNode result, JsonNode targets, JsonNode raw, ObjectNode report, RenderLocationCrop crop) {
        int before = result.path("unlocatedCount").asInt();
        apply(result, targets, raw, report, crop);
        summarize(result);
        result.put("recoveredCount", result.path("recoveredCount").asInt() + before - result.path("unlocatedCount").asInt());
    }

    private static String reference(JsonNode item) { return item.path("furnitureReferenceId").asText(""); }

    private void apply(ObjectNode result, JsonNode targets, JsonNode raw, ObjectNode report, RenderLocationCrop crop) {
        String source = crop == null ? "VISION_FULL" : "VISION_REGION";
        if (raw.get("diagnostics") instanceof ObjectNode diagnostics) report.setAll(diagnostics);
        report.put("source", source).put("model", raw.path("model").asText("")).put("providerRequestId", raw.path("providerRequestId").asText(""));
        var observations = report.putArray("observations");
        var expected = new HashSet<String>();
        targets.forEach(item -> expected.add(reference(item)));
        var byId = new HashMap<String, ObjectNode>();
        var duplicates = new HashSet<String>();
        int returned = 0;
        if (raw.path("items").isArray()) for (var item : raw.path("items")) {
            String id = reference(item);
            String visibility = item.path("visibility").asText("");
            var observation = observations.addObject().put("furnitureReferenceId", expected.contains(id) || id.matches("F[0-9]{1,9}") ? id : "")
                .put("visibility", VISIBILITY.contains(visibility) ? visibility : "UNCERTAIN")
                .put("identityStatus", "CONFIRMED".equals(item.path("identityStatus").asText()) ? "CONFIRMED" : "UNCERTAIN");
            if (item.hasNonNull("resultBbox1000")) {
                returned++;
                var coordinates = item.get("resultBbox1000");
                if (Box.read(coordinates) == null) observation.put("reason", "INVALID_BOX");
                else observation.set("resultBbox1000", coordinates);
            }
            if (!expected.contains(id)) observation.put("reason", "UNKNOWN_F");
            else if (byId.put(id, observation) != null) duplicates.add(id);
        }
        var proposals = new LinkedHashMap<String, ObjectNode>();
        var boxes = new HashMap<String, Box>();
        for (var target : targets) {
            String id = reference(target);
            ObjectNode proposal = target.deepCopy();
            proposals.put(id, proposal);
            var observation = byId.get(id);
            proposal.put("status", "UNLOCATED");
            if (observation == null) proposal.put("reason", "NOT_RETURNED");
            else if (duplicates.contains(id)) proposal.put("reason", "DUPLICATE_F");
            else {
                var visibility = observation.path("visibility").asText();
                proposal.put("identityStatus", observation.path("identityStatus").asText()).put("visibility", visibility);
                if (!"VISIBLE".equals(visibility)) {
                    proposal.put("reason", Set.of("OCCLUDED", "OUTSIDE", "MISSING").contains(visibility) ? visibility : "UNCERTAIN");
                    continue;
                }
                JsonNode coordinates = observation.path("resultBbox1000");
                if (crop != null && Box.read(coordinates) != null) coordinates = crop.map(Box.read(coordinates));
                var box = Box.read(coordinates);
                if (box == null) proposal.put("reason", "INVALID_BOX");
                else {
                    boxes.put(id, box);
                    proposal.put("source", source).set("resultBbox1000", coordinates);
                    classify(proposal, box);
                }
            }
        }
        report.put("returnedCount", observations.size()).put("rawBoxCount", returned).put("validBoxCount", boxes.size());
        var items = (ArrayNode)result.path("items");
        var existing = new HashMap<String, Box>();
        for (var item : items) if (item.has("resultBbox1000")) existing.put(reference(item), Box.read(item.get("resultBbox1000")));
        for (int index = 0; index < items.size(); index++) {
            var current = items.get(index);
            String id = reference(current);
            var proposal = proposals.get(id);
            if (proposal == null) continue;
            var box = boxes.get(id);
            if (box != null && (conflicts(id, box, boxes) || conflicts(id, box, existing))) {
                proposal.put("status", "UNLOCATED").put("reason", "CONFLICT").remove("resultBbox1000");
            }
            if (crop == null || proposal.has("resultBbox1000") && (!current.has("resultBbox1000") || "LOCATED".equals(proposal.path("status").asText()))) {
                items.set(index, proposal);
            } else if (!current.has("resultBbox1000") && "CONFLICT".equals(proposal.path("reason").asText())) {
                items.set(index, proposal);
            }
        }
    }

    private boolean conflicts(String id, Box box, Map<String, Box> boxes) {
        return boxes.entrySet().stream().anyMatch(other -> !id.equals(other.getKey()) && box.iou(other.getValue()) >= limits.getDuplicateIou());
    }

    private void classify(ObjectNode item, Box box) {
        var expected = Box.read(item.get("projectedBbox1000"));
        boolean match = expected != null && expected.matches(box, limits, item);
        item.put("projectionStatus", expected == null ? "UNAVAILABLE" : match ? "MATCH" : "DEVIATION");
        boolean certain = "CONFIRMED".equals(item.path("identityStatus").asText());
        if (match && certain) item.put("status", "LOCATED");
        else item.put("status", "CANDIDATE").put("reason", !certain ? "IDENTITY_UNCERTAIN" : expected == null ? "NO_PROJECTION" : "POSITION_MISMATCH");
    }

    private static ObjectNode summarize(ObjectNode result) {
        int located = 0, candidates = 0, total = result.path("items").size();
        var reasons = result.putObject("reasonCounts");
        for (var item : result.path("items")) {
            if ("LOCATED".equals(item.path("status").asText())) located++;
            if ("CANDIDATE".equals(item.path("status").asText())) candidates++;
            if (item.has("reason")) {
                var reason = item.path("reason").asText();
                reasons.put(reason, reasons.path(reason).asInt() + 1);
            }
        }
        return result.put("locatedCount", located).put("candidateCount", candidates).put("unlocatedCount", total - located - candidates)
            .put("status", located + candidates == 0 ? "UNAVAILABLE" : located == total ? "READY" : "PARTIAL");
    }
}
