package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.CanvasSpace;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Floor;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.FloorChange;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Kind;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Node;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Update;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class OfficeSpacePlanService {

    private static final Set<String> STANDARD_USES = Set.of("OPEN_OFFICE", "MEETING_ROOM", "EXECUTIVE_OFFICE", "RECEPTION",
        "COLLABORATION", "TRAINING_ROOM", "PHONE_BOOTH", "PANTRY", "PRINT_AREA", "STORAGE", "SERVER_ROOM", "CORRIDOR", "BATHROOM", "OTHER");
    private static final TypeReference<List<Node>> NODE_LIST = new TypeReference<>() {};

    private final OfficeProjectAccessService access;
    private final OfficeWorkspaceLockMapper locks;
    private final JdbcTemplate jdbc;
    private final ObjectMapper json;

    @Transactional(readOnly = true)
    public List<Floor> read(String projectId) {
        access.requireProjectRead(projectId);
        return readFloors(projectId);
    }

    @Transactional
    public List<Floor> save(String projectId, Update request) {
        access.requirePermission(projectId, OfficeProjectPermission.EDIT);
        if (request == null || request.floors() == null || request.floors().isEmpty() || request.floors().size() > 100) {
            throw new BusinessException("请选择要保存的楼层（最多 100 层）");
        }
        Map<String, FloorChange> changes = new TreeMap<>();
        for (FloorChange floor : request.floors()) {
            if (floor == null || floor.floorId() == null || floor.floorId().length() > 64 || floor.revision() == null
                || floor.revision() < 0 || changes.putIfAbsent(floor.floorId(), floor) != null) {
                throw new BusinessException("楼层规划参数无效");
            }
        }
        locks.lockProject(projectId);
        Set<String> projectFloors = new HashSet<>(jdbc.queryForList(
            "SELECT floor_id FROM office_design_floor WHERE project_id = ?", String.class, projectId));
        if (!projectFloors.containsAll(changes.keySet())) throw new BusinessException("楼层不属于当前项目");
        // 与画布保存及删楼层共用锁，先锁项目，再按稳定顺序锁楼层。
        changes.keySet().forEach(locks::lockWorkspace);

        Map<String, Floor> existing = readFloors(projectId).stream()
            .collect(Collectors.toMap(Floor::floorId, floor -> floor));
        for (FloorChange change : changes.values()) {
            Floor floor = existing.get(change.floorId());
            List<Node> nodes = validate(change.nodes(), floor);
            // 相同请求可重试，返回已保存的最新修订号。
            if (nodes.equals(floor.nodes())) continue;
            if (change.revision() != floor.revision()) {
                throw new BusinessException("空间规划已被其他人修改，请重新打开项目编辑后再保存");
            }
            jdbc.update("""
                INSERT INTO office_floor_space_plan (floor_id, revision, nodes) VALUES (?, 1, CAST(? AS jsonb))
                ON CONFLICT (floor_id) DO UPDATE
                SET revision = office_floor_space_plan.revision + 1, nodes = EXCLUDED.nodes
                """, floor.floorId(), writeNodes(nodes));
        }
        return readFloors(projectId);
    }

    private List<Floor> readFloors(String projectId) {
        List<Floor> floors = jdbc.query("""
            SELECT f.floor_id, COALESCE(p.revision, 0) AS revision, COALESCE(p.nodes, '[]'::jsonb)::text AS nodes
            FROM office_design_floor f LEFT JOIN office_floor_space_plan p ON p.floor_id = f.floor_id
            WHERE f.project_id = ? ORDER BY f.sort_order, f.floor_id
            """, (row, index) -> new Floor(row.getString("floor_id"), row.getInt("revision"),
                readNodes(row.getString("nodes")), List.of()), projectId);
        Map<String, List<CanvasSpace>> spaces = new HashMap<>();
        jdbc.query("""
            SELECT f.floor_id, zone->>'id' AS space_id, zone->>'name' AS space_name
            FROM office_design_floor f
            CROSS JOIN LATERAL (
                SELECT objects_json FROM office_canvas WHERE project_id = f.floor_id
                ORDER BY created_at DESC, canvas_id DESC LIMIT 1
            ) canvas
            CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(canvas.objects_json) = 'array' THEN canvas.objects_json ELSE '[]'::jsonb END) zone
            WHERE f.project_id = ? AND zone->>'kind' = 'zone' AND zone->>'id' IS NOT NULL
            """, row -> {
                spaces.computeIfAbsent(row.getString("floor_id"), id -> new ArrayList<>())
                    .add(new CanvasSpace(row.getString("space_id"), row.getString("space_name")));
            }, projectId);
        return floors.stream().map(floor -> new Floor(floor.floorId(), floor.revision(), floor.nodes(),
            spaces.getOrDefault(floor.floorId(), List.of()))).toList();
    }

    private List<Node> validate(List<Node> submitted, Floor floor) {
        if (submitted == null || submitted.size() > 500) throw new BusinessException("每个楼层最多保存 500 个规划节点");
        Set<String> ids = new HashSet<>();
        Set<String> regions = new HashSet<>();
        List<Node> nodes = new ArrayList<>(submitted.size());
        for (Node node : submitted) {
            if (node == null || node.id() == null || !node.id().matches("[A-Za-z0-9_-]{1,64}") || node.kind() == null
                || !ids.add(node.id())) throw new BusinessException("空间规划节点无效或重复");
            String name = optionalText(node.name());
            if (name == null || name.length() > 120) throw new BusinessException("分区和房间名称须为 1 至 120 个字符");
            Node normalized = new Node(node.id(), node.kind(), name, optionalText(node.parentId()),
                optionalText(node.standardUse()), optionalText(node.canvasSpaceId()));
            if (node.kind() == Kind.REGION) {
                if (normalized.parentId() != null || normalized.standardUse() != null || normalized.canvasSpaceId() != null) {
                    throw new BusinessException("功能分区须直接归属楼层");
                }
                regions.add(node.id());
            }
            nodes.add(normalized);
        }
        Set<String> canvasIds = floor.canvasSpaces().stream().map(CanvasSpace::id).collect(Collectors.toSet());
        Map<String, String> priorLinks = new HashMap<>();
        for (Node node : floor.nodes()) priorLinks.put(node.id(), node.canvasSpaceId());
        Set<String> links = new HashSet<>();
        for (Node node : nodes) {
            if (node.parentId() != null && !regions.contains(node.parentId())) {
                throw new BusinessException("房间须归属当前楼层或该楼层的功能分区");
            }
            if (node.standardUse() != null && !STANDARD_USES.contains(node.standardUse())) {
                throw new BusinessException("标准用途不在现有分类中");
            }
            String link = node.canvasSpaceId();
            if (link != null && (!links.add(link) || (!canvasIds.contains(link) && !link.equals(priorLinks.get(node.id()))))) {
                throw new BusinessException("画布空间须存在于当前楼层，且同一空间只能关联一次");
            }
        }
        return List.copyOf(nodes);
    }

    private static String optionalText(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private List<Node> readNodes(String nodes) {
        try {
            return json.readValue(nodes, NODE_LIST);
        } catch (JsonProcessingException cause) {
            throw new IllegalStateException("无法读取楼层空间规划", cause);
        }
    }

    private String writeNodes(List<Node> nodes) {
        try {
            return json.writeValueAsString(nodes);
        } catch (JsonProcessingException cause) {
            throw new IllegalStateException("无法保存楼层空间规划", cause);
        }
    }
}
