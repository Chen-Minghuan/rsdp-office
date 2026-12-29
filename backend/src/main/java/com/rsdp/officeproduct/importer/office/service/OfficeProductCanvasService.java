package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductCanvasDtos;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeSchemeDtos;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.HashMap;

@Service
@RequiredArgsConstructor
public class OfficeProductCanvasService {
    private final OfficeService office;
    private final OfficeProjectService projectService;
    private final OfficeProjectAccessService accessService;
    private final OfficeRoomSchemeService roomSchemes;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final ObjectMapper json;

    /** 产品画布上下文：服务端基于权威画布独立判定只读、未保存、待复核与待确认排版。 */
    public OfficeProductCanvasDtos.Context context(String floorId, String zoneId, Integer clientRevision) {
        if (!StringUtils.hasText(zoneId)) throw new BusinessException("请选择有效的空间");
        projectService.requireFloor(floorId);
        accessService.requireFloorPermission(floorId, OfficeProjectPermission.READ);
        boolean readOnly = !accessService.canFloor(floorId, OfficeProjectPermission.EDIT);
        CanvasDto canvas = office.getCanvas(floorId);
        if (canvas == null) throw new BusinessException("当前楼层尚未保存画布，请先保存空间");
        JsonNode objects = json.valueToTree(canvas.getObjects() == null ? List.of() : canvas.getObjects());
        List<JsonNode> items = new ArrayList<>();
        if (objects != null && objects.isArray()) objects.forEach(items::add);
        JsonNode zone = items.stream()
            .filter(item -> "zone".equals(item.path("kind").asText()) && zoneId.equals(item.path("id").asText()))
            .findFirst().orElse(null);
        if (zone == null) throw new BusinessException("当前楼层不存在该空间");
        List<JsonNode> furniture = items.stream()
            .filter(item -> "furniture".equals(item.path("kind").asText()) && zoneId.equals(item.path("zoneId").asText()))
            .toList();
        boolean reviewConfirmed = "CONFIRMED".equals(zone.path("reviewConfirmation").path("status").asText());
        boolean layoutConfirmed = !furniture.isEmpty()
            && furniture.stream().allMatch(item -> item.path("layoutConfirmed").asBoolean());
        OfficeProductCanvasDtos.Blocker blocker = null;
        if (clientRevision != null && canvas.getRevision() != null && clientRevision > canvas.getRevision()) {
            blocker = new OfficeProductCanvasDtos.Blocker("UNSAVED", "画布尚未保存，请先保存当前编辑后再进入产品画布");
        } else if (!reviewConfirmed) {
            blocker = new OfficeProductCanvasDtos.Blocker("REVIEW_PENDING", "当前空间待复核确认，请先完成空间复核");
        } else if (!layoutConfirmed) {
            blocker = new OfficeProductCanvasDtos.Blocker("LAYOUT_PENDING", "当前空间待确认排版，请先完成排版并确认家具");
        }
        OfficeSchemeDtos.State schemeState = roomSchemes.state(floorId, zoneId);
        OfficeProductCanvasDtos.Scheme scheme = new OfficeProductCanvasDtos.Scheme(
            schemeState.activeSlot(), schemeState.confirmedSlot(), schemeState.confirmedSlot() != null, schemeState.slots());
        OfficeDesignFloor floor = floorMapper.selectById(floorId);
        OfficeDesignProject project = floor == null ? null : projectMapper.selectById(floor.getProjectId());
        String floorName = floor == null || floor.getName() == null ? "" : floor.getName();
        String projectName = project == null || project.getName() == null ? "" : project.getName();
        String projectId = floor == null || floor.getProjectId() == null ? "" : floor.getProjectId();
        var prices = new HashMap<String, BigDecimal>();
        var roomCart = office.listCart(floorId).stream().filter(line -> zoneId.equals(line.getZoneId())).toList();
        if (!roomCart.isEmpty()) {
            try {
                for (OfficeProductDto product : office.proposalCsvProducts(floorId, roomCart, canvas)) {
                    if (product.getPrice() != null && product.getPrice().signum() > 0) prices.put(product.getId(), product.getPrice());
                }
            } catch (BusinessException | AccessDeniedException unavailable) {
                // 目录不可用或无价格权限时保留布局和选品，价格由界面标为待核价。
            }
        }
        List<OfficeProductCanvasDtos.Furniture> furnitureItems = furniture.stream().map(item -> furniture(item, prices)).toList();
        return new OfficeProductCanvasDtos.Context(
            projectId, projectName, floorId, floorName, zoneId, zone.path("name").asText(""),
            canvas.getRevision(), canvas.getSchemeToken(), scheme, readOnly, reviewConfirmed, layoutConfirmed,
            blocker, blocker == null && !readOnly, furnitureItems);
    }

    private OfficeProductCanvasDtos.Furniture furniture(JsonNode item, Map<String, BigDecimal> prices) {
        JsonNode product = item.path("productSelection").path("product");
        String label = item.path("label").asText("");
        if (label.isBlank()) label = "未命名家具";
        String productId = textOrNull(item.path("productId"));
        BigDecimal price = prices.get(productId);
        return new OfficeProductCanvasDtos.Furniture(
            item.path("id").asText(""), label,
            item.path("x").asDouble(0), item.path("y").asDouble(0),
            item.path("w").asDouble(0), item.path("h").asDouble(0), item.path("rotation").asDouble(0),
            item.path("layoutConfirmed").asBoolean(false), productId,
            textOrNull(product.path("name")), textOrNull(product.path("variant")), price,
            textOrNull(product.path("imageUrl")));
    }

    private static String textOrNull(JsonNode node) {
        if (node == null || !node.isTextual()) return null;
        String value = node.asText("").trim();
        return value.isEmpty() ? null : value;
    }
}
