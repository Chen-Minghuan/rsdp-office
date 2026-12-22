package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeSchemeDtos;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRoomSchemeMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.awt.geom.Rectangle2D;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;

@Service
@RequiredArgsConstructor
public class OfficeRoomSchemeService {
    private static final List<String> SLOT_ORDER = List.of("A", "B", "C");

    private final OfficeService office;
    private final OfficeWorkspaceLockMapper locks;
    private final OfficeRoomSchemeMapper schemes;
    private final OfficeCartMapper carts;
    private final ObjectMapper json;
    private final com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper canvasRecords;

    private record Room(List<JsonNode> objects, JsonNode zone, List<JsonNode> furniture) {}
    private record Slot(JsonNode geometry, List<JsonNode> furniture, List<CartItemDto> cart) {}

    public OfficeSchemeDtos.State state(String floorId, String zoneId) {
        room(office.getCanvas(floorId), zoneId);
        return state(schemes.find(floorId, zoneId));
    }

    @Transactional
    public OfficeSchemeDtos.Result activate(String floorId, OfficeSchemeDtos.Change change) {
        if (change == null || !isSlot(change.targetSlot())) {
            throw new BusinessException("请选择 Plan A、Plan B 或 Plan C");
        }
        CanvasDto canvas = lockCurrent(floorId, change);
        Room room = room(canvas, change.zoneId());
        var saved = schemes.find(floorId, change.zoneId());
        var currentState = state(saved);
        var allCart = office.listCart(floorId);
        if (currentState.activeSlot().equals(change.targetSlot())) return new OfficeSchemeDtos.Result(canvas, allCart, currentState);
        if (room.zone().path("locked").asBoolean(false)) {
            throw new BusinessException(409, "当前房间已锁定，请先解锁后再切换方案");
        }
        if (saved != null && saved.confirmedSlot() != null) {
            throw new BusinessException("当前空间已确认使用 Plan " + saved.activeSlot() + "，请先取消确认");
        }

        String currentSlot = saved == null ? "A" : saved.activeSlot();
        Map<String, Slot> savedSlots = saved == null ? new LinkedHashMap<>() : decodeSlots(saved.inactiveJson(), currentSlot);
        List<String> existing = SLOT_ORDER.stream()
            .filter(slot -> slot.equals(currentSlot) || savedSlots.containsKey(slot)).toList();
        Slot incoming = savedSlots.get(change.targetSlot());
        if (incoming == null) {
            // 新方案按 A→B→C 顺序创建，首次进入时复制当前激活方案的内容。
            String next = SLOT_ORDER.stream().filter(slot -> !existing.contains(slot)).findFirst().orElse(null);
            if (next == null) throw new BusinessException("最多只能创建 Plan A、Plan B 和 Plan C 三种方案");
            if (!next.equals(change.targetSlot())) throw new BusinessException("请先创建 Plan " + next);
        }
        JsonNode geometry = layoutConstraints(room.zone());
        Slot outgoing = new Slot(geometry, room.furniture(),
            allCart.stream().filter(line -> change.zoneId().equals(line.getZoneId())).toList());
        if (incoming == null) incoming = outgoing;
        ArrayNode next = json.createArrayNode();
        var occupied = new HashSet<String>();
        for (JsonNode item : room.objects()) {
            if (!furnitureIn(item, change.zoneId())) {
                next.add(item);
                occupied.add(item.path("id").asText());
            }
        }
        boolean constraintsChanged = !OfficeSpaceReviewSupport.jsonEquivalent(geometry, incoming.geometry());
        for (JsonNode item : incoming.furniture()) {
            if (!(item instanceof ObjectNode furniture) || !furnitureIn(furniture, change.zoneId())
                || !occupied.add(furniture.path("id").asText())) throw new BusinessException("方案家具记录冲突");
            ObjectNode copy = furniture.deepCopy();
            if (constraintsChanged) copy.put("layoutConfirmed", false);
            next.add(copy);
        }
        clearRoomCart(floorId, change.zoneId());
        for (CartItemDto line : incoming.cart()) restoreCart(floorId, change.zoneId(), room.zone().path("name").asText(), line);
        CanvasDto updated = persist(canvas, next);
        Map<String, Slot> nextSlots = new LinkedHashMap<>(savedSlots);
        nextSlots.put(currentSlot, outgoing);
        nextSlots.remove(change.targetSlot());
        schemes.save(floorId, change.zoneId(), change.targetSlot(), encodeSlots(nextSlots));
        return new OfficeSchemeDtos.Result(updated, office.listCart(floorId),
            new OfficeSchemeDtos.State(change.targetSlot(), true, null, createdSlots(change.targetSlot(), nextSlots)));
    }

    private ObjectNode layoutConstraints(JsonNode zone) {
        ObjectNode snapshot = OfficeSpaceReviewSupport.snapshot(json, zone);
        var clearances = OfficeLayoutValidationPolicy.fireClearanceBounds(zone).stream()
            .sorted(Comparator.comparingDouble(Rectangle2D::getX).thenComparingDouble(Rectangle2D::getY)
                .thenComparingDouble(Rectangle2D::getWidth).thenComparingDouble(Rectangle2D::getHeight))
            .map(bounds -> List.of(bounds.x, bounds.y, bounds.width, bounds.height))
            .distinct().toList();
        // 无有效净空时仍与旧方案的空间快照等价。
        if (!clearances.isEmpty()) snapshot.set("fireClearances", json.valueToTree(clearances));
        return snapshot;
    }

    @Transactional
    public OfficeSchemeDtos.Result clearSelection(String floorId, OfficeSchemeDtos.Change change) {
        CanvasDto canvas = lockCurrent(floorId, change);
        Room room = room(canvas, change.zoneId());
        for (JsonNode item : room.furniture()) {
            ObjectNode furniture = (ObjectNode) item;
            furniture.remove(List.of("productId", "productSelection"));
        }
        clearRoomCart(floorId, change.zoneId());
        CanvasDto updated = persist(canvas, room.objects());
        return new OfficeSchemeDtos.Result(updated, office.listCart(floorId), state(schemes.find(floorId, change.zoneId())));
    }

    /**
     * 确认使用当前激活的方案（Plan A/B/C）：确认后 activate 被拒绝，须先取消确认。
     * 校验用户所见版本及目标槽，不能把旧页面的 A 确认成后台已切换的 B。
     */
    @Transactional
    public OfficeSchemeDtos.State confirmChoice(String floorId, OfficeSchemeDtos.Change change) {
        CanvasDto canvas = lockVersion(floorId, change);
        room(canvas, change.zoneId());
        var saved = schemes.find(floorId, change.zoneId());
        if (saved == null) throw new BusinessException("当前空间还没有可确认的方案");
        requireExpectedSlot(saved, change);
        if (saved.confirmedSlot() != null) return state(saved);
        schemes.setConfirmedSlot(floorId, change.zoneId(), saved.activeSlot());
        canvasRecords.retireProposalConfirmations(floorId);
        return confirmedState(saved, saved.activeSlot());
    }

    /** 取消方案选择确认，恢复 Plan A/B/C 切换。 */
    @Transactional
    public OfficeSchemeDtos.State cancelChoice(String floorId, OfficeSchemeDtos.Change change) {
        CanvasDto canvas = lockVersion(floorId, change);
        room(canvas, change.zoneId());
        var saved = schemes.find(floorId, change.zoneId());
        if (saved == null) throw new BusinessException("当前空间还没有方案记录");
        requireExpectedSlot(saved, change);
        if (saved.confirmedSlot() == null) return state(saved);
        schemes.setConfirmedSlot(floorId, change.zoneId(), null);
        canvasRecords.retireProposalConfirmations(floorId);
        return confirmedState(saved, null);
    }

    private void requireExpectedSlot(OfficeRoomSchemeMapper.Row saved, OfficeSchemeDtos.Change change) {
        if (!saved.activeSlot().equals(change.targetSlot())) {
            throw new BusinessException("房间方案已切换，请刷新后重新确认选择");
        }
    }

    /** 方案对比：激活槽家具取自画布，其余已创建槽家具取自 inactive_json 映射（无方案行时仅 Plan A）。 */
    public OfficeSchemeDtos.Slots slots(String floorId, String zoneId) {
        CanvasDto canvas = office.getCanvas(floorId);
        Room room = room(canvas, zoneId);
        var saved = schemes.find(floorId, zoneId);
        String activeSlot = saved == null ? "A" : saved.activeSlot();
        List<OfficeSchemeDtos.SlotFurniture> active = room.furniture().stream().map(OfficeRoomSchemeService::summarize).toList();
        Map<String, Slot> savedSlots = saved == null ? Map.of() : decodeSlots(saved.inactiveJson(), activeSlot);
        Map<String, List<OfficeSchemeDtos.SlotFurniture>> bySlot = new LinkedHashMap<>();
        for (String slot : SLOT_ORDER) {
            if (slot.equals(activeSlot)) {
                bySlot.put(slot, active);
            } else if (savedSlots.containsKey(slot)) {
                bySlot.put(slot, savedSlots.get(slot).furniture().stream().map(OfficeRoomSchemeService::summarize).toList());
            }
        }
        List<OfficeSchemeDtos.SlotFurniture> inactive = bySlot.entrySet().stream()
            .filter(entry -> !entry.getKey().equals(activeSlot))
            .map(Map.Entry::getValue).findFirst().orElse(List.of());
        return new OfficeSchemeDtos.Slots(activeSlot, active, inactive, bySlot);
    }

    private static OfficeSchemeDtos.SlotFurniture summarize(JsonNode item) {
        String label = item.path("label").isTextual() ? item.path("label").asText() : null;
        JsonNode productName = item.path("productSelection").path("product").path("name");
        return new OfficeSchemeDtos.SlotFurniture(item.path("id").asText(), label,
            productName.isTextual() ? productName.asText() : null, item.path("w").asInt(), item.path("h").asInt());
    }

    private CanvasDto lockCurrent(String floorId, OfficeSchemeDtos.Change change) {
        CanvasDto canvas = lockVersion(floorId, change);
        JsonNode objects = json.valueToTree(canvas.getObjects());
        OfficeCanvasReviewPolicy.requireZoneLayoutReady(objects, change.zoneId());
        OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(objects, change.zoneId());
        return canvas;
    }

    private CanvasDto lockVersion(String floorId, OfficeSchemeDtos.Change change) {
        if (change == null || change.zoneId() == null || change.revision() == null) throw new BusinessException("缺少当前房间或画布版本");
        locks.lockWorkspace(floorId);
        CanvasDto canvas = office.getCanvas(floorId);
        if (canvas == null || !Objects.equals(canvas.getRevision(), change.revision())
            || !Objects.equals(canvas.getSchemeToken(), change.schemeToken())) {
            throw new BusinessException("房间方案已变化，请刷新画布后重试");
        }
        return canvas;
    }

    private Room room(CanvasDto canvas, String zoneId) {
        if (canvas == null || canvas.getObjects() == null || zoneId == null || zoneId.isBlank()) throw new BusinessException("请选择已保存的空间");
        JsonNode array = json.valueToTree(canvas.getObjects());
        List<JsonNode> objects = new ArrayList<>();
        array.forEach(objects::add);
        JsonNode zone = objects.stream().filter(item -> "zone".equals(item.path("kind").asText()) && zoneId.equals(item.path("id").asText()))
            .findFirst().orElseThrow(() -> new BusinessException("当前楼层不存在该空间"));
        return new Room(objects, zone, objects.stream().filter(item -> furnitureIn(item, zoneId)).toList());
    }

    private boolean furnitureIn(JsonNode item, String zoneId) {
        return "furniture".equals(item.path("kind").asText()) && zoneId.equals(item.path("zoneId").asText());
    }

    private OfficeSchemeDtos.State state(OfficeRoomSchemeMapper.Row saved) {
        if (saved == null) return new OfficeSchemeDtos.State("A", false, null, List.of("A"));
        List<String> created = createdSlots(saved.activeSlot(), decodeSlots(saved.inactiveJson(), saved.activeSlot()));
        return new OfficeSchemeDtos.State(saved.activeSlot(), created.size() > 1, saved.confirmedSlot(), created);
    }

    private OfficeSchemeDtos.State confirmedState(OfficeRoomSchemeMapper.Row saved, String confirmedSlot) {
        List<String> created = createdSlots(saved.activeSlot(), decodeSlots(saved.inactiveJson(), saved.activeSlot()));
        return new OfficeSchemeDtos.State(saved.activeSlot(), created.size() > 1, confirmedSlot, created);
    }

    private List<String> createdSlots(String activeSlot, Map<String, Slot> savedSlots) {
        return SLOT_ORDER.stream().filter(slot -> slot.equals(activeSlot) || savedSlots.containsKey(slot)).toList();
    }

    private static boolean isSlot(String slot) {
        return slot != null && SLOT_ORDER.contains(slot);
    }

    private void clearRoomCart(String floorId, String zoneId) {
        carts.delete(new QueryWrapper<OfficeCart>().eq("project_id", floorId).eq("zone_id", zoneId));
    }

    private void restoreCart(String floorId, String zoneId, String zoneName, CartItemDto saved) {
        OfficeCart line = new OfficeCart();
        line.setLineId(saved.getLineId());
        line.setProjectId(floorId);
        line.setZoneId(zoneId);
        line.setZoneName(zoneName);
        line.setProductId(saved.getProductId());
        line.setQty(saved.getQty());
        line.setCreatedAt(LocalDateTime.now());
        line.setUpdatedAt(line.getCreatedAt());
        carts.insert(line);
    }

    private CanvasDto persist(CanvasDto canvas, Iterable<JsonNode> items) {
        SaveCanvasRequest save = new SaveCanvasRequest();
        save.setProjectId(canvas.getProjectId());
        save.setRevision(canvas.getRevision() + 1);
        save.setSchemeToken(canvas.getSchemeToken());
        save.setMode(canvas.getMode());
        save.setDesignZoneId(canvas.getDesignZoneId());
        save.setFiles(canvas.getFiles());
        save.setBlank(canvas.getBlank());
        List<Object> objects = new ArrayList<>();
        items.forEach(objects::add);
        save.setObjects(objects);
        return office.replaceSchemeCanvas(save);
    }

    private String encodeSlots(Map<String, Slot> slots) {
        try { return json.writeValueAsString(slots); }
        catch (JsonProcessingException error) { throw new BusinessException("无法保存房间方案"); }
    }

    /** 读取非激活槽映射；兼容旧版只保存单个非激活槽的 Slot 结构。 */
    private Map<String, Slot> decodeSlots(String value, String activeSlot) {
        try {
            JsonNode node = json.readTree(value);
            Map<String, Slot> slots = new LinkedHashMap<>();
            if (node == null || node.isNull() || node.isMissingNode()) return slots;
            if (node.has("geometry") || node.has("furniture")) {
                String other = "A".equals(activeSlot) ? "B" : "A";
                slots.put(other, json.treeToValue(node, Slot.class));
                return slots;
            }
            for (String slot : SLOT_ORDER) {
                JsonNode entry = node.path(slot);
                if (!entry.isMissingNode() && !entry.isNull()) slots.put(slot, json.treeToValue(entry, Slot.class));
            }
            return slots;
        } catch (JsonProcessingException error) {
            throw new BusinessException("无法读取已保存的房间方案");
        }
    }
}
