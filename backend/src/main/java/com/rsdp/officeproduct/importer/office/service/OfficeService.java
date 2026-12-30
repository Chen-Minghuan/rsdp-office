package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper.HistoricalSelection;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Slf4j
@Service
@RequiredArgsConstructor
public class OfficeService {

    private static final Duration SHARED_SELECTION_CATALOG_WAIT = Duration.ofSeconds(3);

    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final OfficeProjectService projectService;
    private final OfficeProjectAccessService accessService;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeCartMapper cartMapper;
    private final RsdpCatalogGateway rsdpCatalogGateway;
    private final SharedCatalogService sharedCatalogService;
    private final OfficeCatalogLinks links;
    private final ObjectMapper objectMapper;
    private final LocalOfficeProductCatalog localCatalog;
    private final SpaceStructureCanvasSynchronizer spaceStructureSynchronizer;

    public CanvasDto getCanvas(String projectId) {
        accessService.requireFloorAccess(projectId);
        OfficeCanvas canvas = latestCanvas(projectId);
        return canvas == null ? null : toCanvasDto(canvas);
    }

    private OfficeCanvas latestCanvas(String floorId) {
        List<OfficeCanvas> list = canvasMapper.selectList(
            new QueryWrapper<OfficeCanvas>().eq("project_id", floorId).orderByDesc("created_at").orderByDesc("canvas_id").last("limit 1"));
        return list.isEmpty() ? null : list.getFirst();
    }

    @Transactional
    public CanvasDto saveCustomerComment(String floorId, String zoneId, SaveCustomerCommentRequest request) {
        projectService.requireFloor(floorId);
        accessService.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        OfficeCanvas current = latestCanvas(floorId);
        if (current == null || request == null || request.baseCanvasRevision() == null
            || !Objects.equals(current.getRevision(), request.baseCanvasRevision())
            || !Objects.equals(current.getSchemeToken(), request.schemeToken())) {
            throw new BusinessException(409, "当前画布已变化，请刷新后重新保存批注");
        }

        JsonNode objects;
        try {
            objects = objectMapper.readTree(current.getObjectsJson());
        } catch (JsonProcessingException | IllegalArgumentException invalid) {
            throw new BusinessException("当前画布数据无效，请刷新后重试");
        }
        if (objects == null || !objects.isArray()) throw new BusinessException("当前画布数据无效，请刷新后重试");
        ObjectNode target = null;
        for (JsonNode item : objects) {
            if (item instanceof ObjectNode zone && "zone".equals(item.path("kind").asText())
                && zoneId.equals(item.path("id").asText())) {
                if (target != null) throw new BusinessException("当前画布的空间 ID 重复，请刷新后重试");
                target = zone;
            }
        }
        if (target == null) throw new BusinessException("空间不存在或已被删除");
        JsonNode comment = request.customerComment();
        JsonNode previous = target.get("customerComment");
        if (comment == null || comment.isNull()) {
            if (previous == null || previous.isNull()) return toCanvasDto(current);
            target.remove("customerComment");
        } else {
            validateCustomerComment(comment);
            if (comment.equals(previous)) return toCanvasDto(current);
            target.set("customerComment", comment);
        }

        OfficeCanvas updated = new OfficeCanvas();
        updated.setProjectId(floorId);
        updated.setRevision(current.getRevision() + 1);
        updated.setSchemeToken(current.getSchemeToken());
        updated.setMode(current.getMode());
        updated.setDesignZoneId(current.getDesignZoneId());
        updated.setFilesJson(current.getFilesJson());
        updated.setBlank(current.getBlank());
        updated.setCreatedAt(LocalDateTime.now());
        try {
            updated.setObjectsJson(objectMapper.writeValueAsString(objects));
        } catch (JsonProcessingException invalid) {
            throw new BusinessException("客户批注无法保存，请重试");
        }
        canvasMapper.insert(updated);
        canvasMapper.retireProposalConfirmations(floorId);
        return toCanvasDto(updated);
    }

    private void validateCustomerComment(JsonNode comment) {
        JsonNode version = comment.path("version");
        JsonNode blocks = comment.path("blocks");
        if (!version.isIntegralNumber() || !version.canConvertToInt() || version.intValue() != 1 || !blocks.isArray()) {
            throw new BusinessException("客户批注格式无效");
        }
        for (JsonNode block : blocks) {
            boolean valid = switch (block.path("type").asText()) {
                case "text" -> block.path("text").isTextual();
                case "product" -> List.of("mentionId", "productId", "productName").stream()
                    .allMatch(field -> block.path(field).isTextual() && StringUtils.hasText(block.path(field).asText()));
                default -> false;
            };
            if (!valid) throw new BusinessException("客户批注格式无效");
        }
    }

    @Transactional
    public CanvasDto saveCanvas(SaveCanvasRequest request) {
        return saveCanvas(request, false, null).canvas();
    }

    /** Authoritative room mutations rotate the token under the same floor lock. */
    @Transactional
    public CanvasDto replaceSchemeCanvas(SaveCanvasRequest request) {
        return saveCanvas(request, true, null).canvas();
    }

    @Transactional
    public CanvasCartTransaction.Result saveCanvasAndCart(String floorId, CanvasCartTransaction transaction) {
        SaveCanvasRequest request = transaction.canvas();
        if (request == null || request.getExpectedCanvasRevision() == null || Boolean.TRUE.equals(request.getClearCart())) {
            throw new BusinessException("缺少画布版本或选品提交参数无效");
        }
        request.setProjectId(floorId);
        return saveCanvas(request, true, transaction);
    }

    private CanvasCartTransaction.Result saveCanvas(SaveCanvasRequest request, boolean rotateSchemeToken,
                                                      CanvasCartTransaction transaction) {
        JsonNode objects = objectMapper.valueToTree(request.getObjects());
        OfficeLayoutValidationPolicy.requireConfirmedValid(objects);
        if (request.getFiles() != null && request.getFiles().size() > 1) {
            throw new BusinessException("一次只能上传一张图纸，请移除多余文件");
        }
        JsonNode files = objectMapper.valueToTree(request.getFiles());
        OfficeDrawingTracePolicy.requireValid(files);
        boolean clearCart = Boolean.TRUE.equals(request.getClearCart());
        Integer expectedCanvasRevision = request.getExpectedCanvasRevision();
        if (clearCart) {
            if (expectedCanvasRevision == null || !"overview".equals(request.getMode())
                || request.getDesignZoneId() != null || !objects.isArray()) {
                throw new BusinessException("只能在空间总览替换草稿并清除选品清单");
            }
            for (JsonNode object : objects) {
                if (!"zone".equals(object.path("kind").asText())) {
                    throw new BusinessException("替换草稿前请先移除旧家具和标注");
                }
            }
        }
        boolean replaceStructureSpaces = Boolean.TRUE.equals(request.getReplaceStructureSpaces());
        var restoreStructure = request.getRestoreStructure();
        boolean changesStructure = replaceStructureSpaces || restoreStructure != null;
        if (changesStructure && (transaction == null || clearCart || !"overview".equals(request.getMode())
            || (replaceStructureSpaces && restoreStructure != null))) {
            throw new BusinessException("结构空间整体替换只能在识别覆盖或其撤销事务中进行");
        }
        if ("design".equals(request.getMode())) {
            OfficeCanvasReviewPolicy.requireZoneLayoutReady(objects, request.getDesignZoneId());
        }
        String projectId = request.getProjectId();
        projectService.requireFloor(projectId);
        accessService.requireFloorPermission(projectId, OfficeProjectPermission.EDIT);
        workspaceLocks.lockWorkspace(projectId);
        projectService.requireFloorForWrite(projectId);
        projectService.filterArchivedSpaceCategories(projectId, objects);
        // 阶段判断必须用库内原始 mode：读取投影会把失效 design 降级为 overview，
        // 用降级值会把"已在排版模式内的继续保存"误判为进入转换而误拦。
        OfficeCanvas latestRow = latestCanvas(projectId);
        CanvasDto latest = latestRow == null ? null : toCanvasDto(latestRow, false);
        if (request.getExpectedCanvasVersion() != null
            && !request.getExpectedCanvasVersion().equals(latestRow == null ? "0" : String.valueOf(latestRow.getCanvasId()))) {
            throw new BusinessException(409, "画布已变化，请刷新后重试");
        }
        int revision = request.getRevision() != null ? request.getRevision() : 1;
        String currentToken = latest == null ? null : latest.getSchemeToken();
        if (!Objects.equals(currentToken, request.getSchemeToken())) {
            throw new BusinessException(409, "画布或房间方案已变化，请刷新画布后重试");
        }
        if (latest != null && latest.getRevision() != null && revision < latest.getRevision()) {
            throw new BusinessException("画布版本已过期，请刷新后重新操作");
        }
        if (expectedCanvasRevision != null) {
            int currentRevision = latest == null || latest.getRevision() == null ? 1 : latest.getRevision();
            boolean revisionAllowed = transaction == null ? revision == (long) currentRevision + 1 : revision > currentRevision;
            if (expectedCanvasRevision != currentRevision || !revisionAllowed) {
                if (transaction == null) throw new BusinessException("画布已变化，请刷新后重新替换草稿");
                throw new BusinessException(409, "画布已变化，请刷新后重试");
            }
        }

        var previousStructure = changesStructure ? spaceStructureSynchronizer.prepareStructureChange(
            projectId, request.getExpectedStructureRevision(), restoreStructure, objects) : null;
        JsonNode previousObjects = latest == null ? objectMapper.createArrayNode() : objectMapper.valueToTree(latest.getObjects());
        Set<String> renamedZones = SpaceStructureCanvasSynchronizer.changedZoneNames(previousObjects, objects);
        OfficeOpeningGeometry.requireValidDoorOpeningEdits(previousObjects, objects);
        maintainSpaceReviewConfirmations(objects, latest, transaction == null ? null : projectId);

        // 只在「总览 → 排版」的进入转换上要求目标空间已完成复核确认；
        // 已在排版模式内的继续保存不受此门禁约束（几何失效会把凭据置 STALE，重新进入时再拦截）。
        boolean enteringDesign = "design".equals(request.getMode())
            && (latest == null || !"design".equals(latest.getMode()));
        if (enteringDesign) {
            OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(objects, request.getDesignZoneId());
        }

        OfficeCanvasCartPolicy.Change cartChange = null;
        if (transaction != null) {
            if (!objects.isArray()) throw new BusinessException("画布数据无效");
            cartChange = prepareCanvasCart(projectId, transaction, previousObjects, objects);
        }

        OfficeCanvas canvas = new OfficeCanvas();
        canvas.setProjectId(projectId);
        canvas.setRevision(request.getRevision() != null ? request.getRevision() : 1);
        // 图纸底稿切换后，旧编辑器即使保存相同版本也不能覆盖新底稿。
        canvas.setSchemeToken(rotateSchemeToken || expectedCanvasRevision != null ? UUID.randomUUID().toString() : currentToken);
        canvas.setMode(StringUtils.hasText(request.getMode()) ? request.getMode() : "overview");
        canvas.setDesignZoneId(request.getDesignZoneId());
        canvas.setObjectsJson(writeJson(objects));
        canvas.setFilesJson(writeJson(request.getFiles()));
        canvas.setBlank(request.getBlank() != null ? request.getBlank() : false);
        canvas.setCreatedAt(LocalDateTime.now());
        if (canvasMapper.insert(canvas) != 1 && transaction != null) throw new BusinessException("画布保存失败");
        CanvasCartTransaction.StructureChange structureChange = null;
        if (changesStructure) {
            structureChange = spaceStructureSynchronizer.applyStructureChange(projectId, renamedZones, previousStructure, restoreStructure);
        } else {
            spaceStructureSynchronizer.syncFloorFromCanvas(projectId, renamedZones);
        }
        if (clearCart) cartMapper.delete(new QueryWrapper<OfficeCart>().eq("project_id", projectId));
        if (cartChange != null) applyCanvasCartChange(projectId, cartChange);
        if (clearCart || cartChange != null || latest != null && revision > latest.getRevision()) canvasMapper.retireProposalConfirmations(projectId);
        return new CanvasCartTransaction.Result(toCanvasDto(canvas), cartChange == null ? null : cartChange.cart(), structureChange);
    }

    /**
     * 设计复核确认状态由服务端维护：普通保存不得携带伪造的“已确认”；
     * 与已确认几何快照逐字段比对，变化置 STALE，恢复吻合则回到 CONFIRMED。
     */
    private void maintainSpaceReviewConfirmations(JsonNode objects, CanvasDto latest, String restoreFloorId) {
        if (objects == null || !objects.isArray()) {
            return;
        }
        Map<String, JsonNode> previousZones = new HashMap<>();
        JsonNode previous = objectMapper.valueToTree(latest != null && latest.getObjects() != null ? latest.getObjects() : List.of());
        if (previous.isArray()) {
            for (JsonNode node : previous) {
                if ("zone".equals(node.path("kind").asText())) {
                    previousZones.put(node.path("id").asText(), node);
                }
            }
        }
        for (JsonNode node : objects) {
            if (!(node instanceof ObjectNode zone) || !"zone".equals(zone.path("kind").asText())) {
                continue;
            }
            String zoneId = zone.path("id").asText();
            JsonNode previousZone = previousZones.get(zoneId);
            if (previousZone == null && restoreFloorId != null && zone.has("reviewConfirmation")) {
                // 撤销删除时，复核凭据来自同一楼层的历史画布，并继续与恢复后的几何比对。
                String savedZone = canvasMapper.selectLastSavedZone(restoreFloorId, zoneId);
                if (savedZone != null) {
                    try {
                        previousZone = objectMapper.readTree(savedZone);
                    } catch (JsonProcessingException invalid) {
                        throw new BusinessException("无法读取空间复核记录，请刷新后重试");
                    }
                }
            }
            JsonNode previousConfirmation = previousZone != null ? previousZone.path("reviewConfirmation") : null;
            if (previousConfirmation == null || !previousConfirmation.isObject()) {
                zone.remove("reviewConfirmation");
                continue;
            }
            String status = previousConfirmation.path("status").asText();
            if (!"CONFIRMED".equals(status) && !"STALE".equals(status)) {
                zone.set("reviewConfirmation", previousConfirmation);
                continue;
            }
            // 建筑约束已移出快照：旧凭据的 confirmedGeometry 可能仍带 obstacles，比对前剥离，避免误置 STALE。
            JsonNode confirmedGeometry = previousConfirmation.get("confirmedGeometry");
            JsonNode normalized = OfficeSpaceReviewSupport.normalizeReviewGeometry(confirmedGeometry);
            if (normalized != confirmedGeometry) ((ObjectNode) previousConfirmation).set("confirmedGeometry", normalized);
            boolean unchanged = OfficeSpaceReviewSupport.jsonEquivalent(
                OfficeSpaceReviewSupport.reviewSnapshot(objectMapper, zone), normalized);
            if (unchanged) {
                if ("STALE".equals(status)) {
                    ((ObjectNode) previousConfirmation).put("status", "CONFIRMED");
                }
            } else if ("CONFIRMED".equals(status)) {
                ((ObjectNode) previousConfirmation).put("status", "STALE");
            }
            zone.set("reviewConfirmation", previousConfirmation);
        }
    }

    public List<CartItemDto> listCart(String projectId) {
        accessService.requireFloorAccess(projectId);
        return readCart(projectId);
    }

    private List<CartItemDto> readCart(String projectId) {
        List<OfficeCart> list = cartMapper.selectList(
            new QueryWrapper<OfficeCart>().eq("project_id", projectId).orderByAsc("created_at"));
        return list.stream().map(this::toCartItemDto).collect(Collectors.toList());
    }

    private OfficeCanvasCartPolicy.Change prepareCanvasCart(String floorId, CanvasCartTransaction transaction,
                                                           JsonNode previousObjects, JsonNode objects) {
        var persisted = readCart(floorId);
        var change = OfficeCanvasCartPolicy.plan(floorId, persisted, transaction.previousCart(),
            transaction.cart(), previousObjects, objects);
        var previousBindings = new HashSet<HistoricalSelection>();
        for (JsonNode item : previousObjects) {
            if (hasCartBinding(item)) previousBindings.add(furnitureBinding(item));
        }
        var candidates = new ArrayList<ObjectNode>();
        var bindings = objectMapper.createArrayNode();
        for (JsonNode item : objects) {
            if (!(item instanceof ObjectNode furniture) || !hasCartBinding(furniture)
                || previousBindings.contains(furnitureBinding(furniture))) continue;
            candidates.add(furniture);
            bindings.addObject().put("kind", "furniture").put("id", furniture.path("id").asText())
                .put("zoneId", furniture.path("zoneId").asText()).put("productId", furniture.path("productId").asText());
        }
        if (candidates.isEmpty()) return change;

        Set<HistoricalSelection> historical = Set.copyOf(canvasMapper.selectHistoricallySelectedFurniture(floorId, writeJson(bindings)));
        var availability = new HashMap<List<String>, Boolean>();
        var rejectedByLine = new HashMap<String, Integer>();
        for (ObjectNode furniture : candidates) {
            JsonNode selection = furniture.path("productSelection");
            String variantId = furniture.path("productId").asText();
            String lineId = selection.path("cartLineId").asText();
            if (historical.contains(furnitureBinding(furniture))) continue;
            String rspuId = selection.path("product").path("rspuId").asText("");
            if (variantId.equals(selection.path("product").path("id").asText(variantId))
                && availability.computeIfAbsent(List.of(rspuId, variantId), key -> currentSelectionAvailable(key.get(0), key.get(1)))) continue;
            rejectedByLine.merge(lineId, 1, Integer::sum);
            furniture.remove("productSelection");
            furniture.put("productId", "");
        }
        if (rejectedByLine.isEmpty()) return change;

        var previousRows = persisted.stream().collect(Collectors.toMap(CartItemDto::getLineId, row -> row));
        var filtered = new ArrayList<CartItemDto>();
        for (CartItemDto row : change.cart()) {
            int rejected = rejectedByLine.getOrDefault(row.getLineId(), 0);
            if (rejected > 0) {
                CartItemDto previous = previousRows.get(row.getLineId());
                int retained = previous != null && Objects.equals(previous.getZoneId(), row.getZoneId())
                    && Objects.equals(previous.getProductId(), row.getProductId()) ? Objects.requireNonNullElse(previous.getQty(), 0) : 0;
                row.setQty(Math.max(Math.min(row.getQty(), retained), row.getQty() - rejected));
                if (row.getQty() == 0) continue;
            }
            filtered.add(row);
        }
        return OfficeCanvasCartPolicy.plan(floorId, persisted, transaction.previousCart(), filtered, previousObjects, objects);
    }

    private static boolean hasCartBinding(JsonNode item) {
        return "furniture".equals(item.path("kind").asText())
            && StringUtils.hasText(item.path("productSelection").path("cartLineId").asText());
    }

    private static HistoricalSelection furnitureBinding(JsonNode furniture) {
        return new HistoricalSelection(furniture.path("id").asText(), furniture.path("zoneId").asText(),
            furniture.path("productId").asText());
    }

    private boolean currentSelectionAvailable(String rspuId, String variantId) {
        try {
            return (!StringUtils.hasText(rspuId) && LocalProductReference.isLocal(variantId)
                ? currentLocalProductVariant(variantId) : currentProductVariant(rspuId, variantId)) != null;
        } catch (AccessDeniedException denied) {
            return false;
        } catch (BusinessException error) {
            if (error.getCode() == 404) return false;
            throw error;
        }
    }

    private void applyCanvasCartChange(String floorId, OfficeCanvasCartPolicy.Change change) {
        for (String id : change.removed()) {
            if (cartMapper.delete(new QueryWrapper<OfficeCart>().eq("project_id", floorId).eq("line_id", id)) != 1) {
                throw new BusinessException(409, "清单行已变化，请刷新后重试");
            }
        }
        for (CartItemDto row : change.written()) {
            LocalDateTime now = LocalDateTime.now();
            if (!change.addedIds().contains(row.getLineId())) {
                int updated = cartMapper.update(null, new UpdateWrapper<OfficeCart>()
                    .eq("project_id", floorId).eq("line_id", row.getLineId())
                    .set("zone_id", row.getZoneId()).set("zone_name", row.getZoneName())
                    .set("product_id", row.getProductId()).set("qty", row.getQty()).set("updated_at", now));
                if (updated != 1) throw new BusinessException(409, "清单行已变化，请刷新后重试");
                continue;
            }
            if (cartMapper.selectById(row.getLineId()) != null) {
                throw new BusinessException(409, "清单行已变化，请刷新后重试");
            }
            OfficeCart inserted = new OfficeCart();
            inserted.setLineId(row.getLineId());
            inserted.setProjectId(floorId);
            inserted.setZoneId(row.getZoneId());
            inserted.setZoneName(row.getZoneName());
            inserted.setProductId(row.getProductId());
            inserted.setQty(row.getQty());
            inserted.setCreatedAt(now);
            inserted.setUpdatedAt(now);
            if (cartMapper.insert(inserted) != 1) throw new BusinessException("清单写入失败");
        }
    }

    @Transactional
    public CartItemDto addCartItem(String projectId, CartItemDto dto, String schemeToken) {
        lockCart(projectId, schemeToken);
        String lineId = StringUtils.hasText(dto.getLineId()) ? dto.getLineId() : UUID.randomUUID().toString().replace("-", "");
        OfficeCart existing = cartMapper.selectById(lineId);
        if (existing != null) {
            if (!Objects.equals(existing.getProjectId(), projectId)) throw new BusinessException("购物车行不存在");
            if (!Objects.equals(existing.getQty(), dto.getQty())) canvasMapper.retireProposalConfirmations(projectId);
            existing.setQty(dto.getQty());
            existing.setUpdatedAt(LocalDateTime.now());
            cartMapper.updateById(existing);
            return toCartItemDto(existing);
        }
        OfficeCart cart = new OfficeCart();
        cart.setLineId(lineId);
        cart.setProjectId(projectId);
        cart.setZoneId(dto.getZoneId());
        cart.setZoneName(dto.getZoneName());
        cart.setProductId(dto.getProductId());
        cart.setQty(dto.getQty() != null ? dto.getQty() : 1);
        cart.setCreatedAt(LocalDateTime.now());
        cart.setUpdatedAt(LocalDateTime.now());
        cartMapper.insert(cart);
        canvasMapper.retireProposalConfirmations(projectId);
        return toCartItemDto(cart);
    }

    @Transactional
    public CartItemDto updateCartItemQty(String projectId, String lineId, Integer qty, String schemeToken) {
        lockCart(projectId, schemeToken);
        OfficeCart cart = cartMapper.selectById(lineId);
        if (cart == null || !cart.getProjectId().equals(projectId)) {
            throw new BusinessException("购物车行不存在");
        }
        if (qty == null || qty <= 0) {
            cartMapper.deleteById(lineId);
            canvasMapper.retireProposalConfirmations(projectId);
            return null;
        }
        if (!Objects.equals(cart.getQty(), qty)) canvasMapper.retireProposalConfirmations(projectId);
        cart.setQty(qty);
        cart.setUpdatedAt(LocalDateTime.now());
        cartMapper.updateById(cart);
        return toCartItemDto(cart);
    }

    @Transactional
    public void deleteCartItem(String projectId, String lineId, String schemeToken) {
        lockCart(projectId, schemeToken);
        OfficeCart cart = cartMapper.selectById(lineId);
        if (cart != null && cart.getProjectId().equals(projectId)) {
            cartMapper.deleteById(lineId);
            canvasMapper.retireProposalConfirmations(projectId);
        }
    }

    @Transactional
    public void clearCart(String projectId, String schemeToken) {
        lockCart(projectId, schemeToken);
        if (cartMapper.delete(new QueryWrapper<OfficeCart>().eq("project_id", projectId)) > 0) {
            canvasMapper.retireProposalConfirmations(projectId);
        }
    }

    private void lockCart(String floorId, String schemeToken) {
        accessService.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        workspaceLocks.lockWorkspace(floorId);
        projectService.requireFloorForWrite(floorId);
        String latestToken = canvasMapper.selectLatestSchemeToken(floorId);
        if (!Objects.equals(latestToken, schemeToken)) throw new BusinessException("房间方案已变化，请刷新清单后重试");
    }

    /**
     * 排版选品目录包含工作区本地有效规格和 RSDP 授权目录，
     * viewMode 按当前用户两级公共库开关解析（full=全库只读 / own=仅本厂）。
     */
    public List<OfficeProductDto> listOfficeProducts() {
        return officeProducts(false);
    }

    /** 楼层选品及清单使用项目价格。独立商品库继续展示录入员维护的售价。 */
    public List<OfficeProductDto> listFloorProducts(String floorId) {
        accessService.requireFloorAccess(floorId);
        // 业务员本人的工厂目录可能为空。其项目选品必须按项目所属经销区及已选规格独立解析。
        boolean external = OfficeProjectAccessService.isFactorySales(accessService.currentUserOrNull());
        return projectService.floorProducts(floorId, external ? List.of() : listOfficeProducts(), false);
    }

    public List<OfficeProductDto> listSelectedFloorProducts(String floorId) {
        return projectService.selectedFloorProducts(floorId);
    }

    void priceCandidates(String floorId, List<ModuleRecommendationDto.Candidate> candidates, boolean selection) {
        if (candidates.isEmpty() || !accessService.enforcementEnabled()) return;
        var byId = projectService.floorProducts(floorId, candidates.stream()
                .map(ModuleRecommendationDto.Candidate::getProduct).toList(), selection).stream()
            .collect(Collectors.toMap(OfficeProductDto::getId, product -> product, (a, b) -> a));
        // 未选的推荐不向业务员暴露任何成本。
        for (var candidate : candidates) {
            var product = byId.get(candidate.getProduct().getId());
            if (product == null) {
                product = new OfficeProductDto();
                org.springframework.beans.BeanUtils.copyProperties(candidate.getProduct(), product);
                product.setPrice(null);
                product.setProjectPriced(true);
            }
            candidate.setProduct(product);
        }
    }

    public List<OfficeProductDto> refreshOfficeProducts() {
        return officeProducts(true);
    }

    /** CSV 预览与下载共用：批量目录缺规格时，按清单引用的商品快照补查当前详情与价格。 */
    private List<OfficeProductDto> proposalCsvProducts(String projectId, List<CartItemDto> cart) {
        if (cart.isEmpty()) return List.of();
        return proposalCsvProducts(projectId, cart, getCanvas(projectId));
    }

    List<OfficeProductDto> proposalCsvProducts(String projectId, List<CartItemDto> cart, CanvasDto canvas) {
        if (cart.isEmpty()) return List.of();
        List<OfficeProductDto> directory;
        boolean directoryUnavailable = false;
        try {
            directory = listOfficeProducts();
        } catch (BusinessException unavailable) {
            directory = List.of();
            directoryUnavailable = true;
        } catch (AccessDeniedException denied) {
            directory = List.of();
        }
        Map<String, ProposalCsvBuilder.Snapshot> snapshots = new HashMap<>();
        if (canvas != null && canvas.getObjects() != null) {
            for (Object object : canvas.getObjects()) {
                JsonNode selected = objectMapper.valueToTree(object).path("productSelection").path("product");
                String productId = selected.path("id").asText("");
                String rspuId = selected.path("rspuId").asText("");
                if (!productId.isBlank() && !rspuId.isBlank()) {
                    snapshots.putIfAbsent(productId, new ProposalCsvBuilder.Snapshot(productId, rspuId));
                }
            }
        }
        if (directoryUnavailable && cart.stream().anyMatch(item -> !snapshots.containsKey(item.getProductId()))) {
            throw new BusinessException("暂时无法核验方案商品价格，请稍后重试");
        }
        var resolved = ProposalCsvBuilder.resolveProducts(cart, directory, snapshots, (rspuId, variantId) -> {
            try {
                return currentProductVariant(rspuId, variantId);
            } catch (AccessDeniedException denied) {
                return null;
            } catch (BusinessException unavailable) {
                if (unavailable.getCode() == 404) return null;
                throw new BusinessException("暂时无法核验方案商品价格，请稍后重试", unavailable);
            }
        });
        return projectService.floorProducts(projectId, resolved, false);
    }

    public ProposalCsvBuilder.Preview proposalCsvPreview(String projectId) {
        List<CartItemDto> cart = listCart(projectId);
        return ProposalCsvBuilder.preview(cart, proposalCsvProducts(projectId, cart));
    }

    public String proposalCsv(String projectId) {
        List<CartItemDto> cart = listCart(projectId);
        return ProposalCsvBuilder.build(cart, proposalCsvProducts(projectId, cart));
    }

    private List<OfficeProductDto> officeProducts(boolean refresh) {
        var local = localCatalog.list();
        try {
            String mode = sharedCatalogService.resolveViewMode();
            if ("none".equals(mode)) return local;
            var hidden = links.hiddenRspuIds();
            var shared = local.isEmpty()
                ? (refresh ? rsdpCatalogGateway.listOfficeProducts(mode, true) : rsdpCatalogGateway.listOfficeProducts(mode))
                : rsdpCatalogGateway.listOfficeProducts(mode, refresh, SHARED_SELECTION_CATALOG_WAIT);
            var combined = new ArrayList<>(local);
            var visible = shared.stream().filter(product -> product.getRspuId() == null || !hidden.contains(product.getRspuId()));
            visible.forEach(combined::add);
            return combined;
        } catch (BusinessException | AccessDeniedException unavailable) {
            if (local.isEmpty()) throw unavailable;
            log.info("RSDP 商品目录暂不可用，返回当前工作区本地规格");
            return local;
        }
    }

    /** Verifies real catalog selections on the saved floor without mutating historical design geometry. */
    public void checkProposalCatalog(String projectId) {
        CanvasDto canvas = getCanvas(projectId);
        if (canvas == null || canvas.getObjects() == null) return;
        JsonNode items = objectMapper.valueToTree(canvas.getObjects());
        requireProposalCartMatchesFurniture(projectId, items);
        Map<List<String>, OfficeProductDto> checked = new HashMap<>();
        for (JsonNode item : items) {
            JsonNode selected = item.path("productSelection").path("product");
            String rspuId = selected.path("rspuId").asText(null);
            String variantId = selected.path("id").asText(null);
            if (rspuId == null || variantId == null) continue;
            var key = List.of(rspuId, variantId);
            var current = checked.computeIfAbsent(key, ignored -> currentProductVariant(rspuId, variantId));
            if (current == null || changed(selected.get("widthMm"), current.getWidthMm())
                || changed(selected.get("depthMm"), current.getDepthMm())
                || changed(selected.get("heightMm"), current.getHeightMm())) {
                throw new BusinessException("方案中的商品「" + selected.path("name").asText(variantId)
                    + "」已不可用或规格有变化，请回到款式推荐重新核验");
            }
        }
    }

    private void requireProposalCartMatchesFurniture(String projectId, JsonNode items) {
        Map<String, String> zoneNames = new LinkedHashMap<>();
        Map<String, List<JsonNode>> furnitureByZone = new LinkedHashMap<>();
        for (JsonNode item : items) {
            String kind = item.path("kind").asText();
            String zoneId = item.path("id").asText(null);
            if ("zone".equals(kind) && StringUtils.hasText(zoneId)) {
                zoneNames.put(zoneId, item.path("name").asText(zoneId));
            } else if ("furniture".equals(kind)) {
                zoneId = item.path("zoneId").asText(null);
                if (StringUtils.hasText(zoneId)) {
                    furnitureByZone.computeIfAbsent(zoneId, ignored -> new ArrayList<>()).add(item);
                }
            }
        }

        List<OfficeCart> cart = cartMapper.selectList(new QueryWrapper<OfficeCart>().eq("project_id", projectId));
        Map<String, List<OfficeCart>> cartByZone = cart.stream()
            .filter(line -> StringUtils.hasText(line.getZoneId()))
            .collect(Collectors.groupingBy(OfficeCart::getZoneId, LinkedHashMap::new, Collectors.toList()));
        Set<String> zoneIds = new LinkedHashSet<>(zoneNames.keySet());
        zoneIds.addAll(furnitureByZone.keySet());
        zoneIds.addAll(cartByZone.keySet());

        for (String zoneId : zoneIds) {
            List<JsonNode> furniture = furnitureByZone.getOrDefault(zoneId, List.of());
            List<OfficeCart> zoneCart = cartByZone.getOrDefault(zoneId, List.of());
            int furnitureCount = furniture.size();
            int cartQuantity = zoneCart.stream().map(OfficeCart::getQty)
                .filter(Objects::nonNull).filter(qty -> qty > 0).mapToInt(Integer::intValue).sum();
            if (furnitureCount != cartQuantity) {
                throw new BusinessException("空间「" + zoneNames.getOrDefault(zoneId, zoneId) + "」家具数量为 "
                    + furnitureCount + "，购物车数量为 " + cartQuantity + "，请回到款式推荐核对选品数量");
            }

            Map<String, Integer> remainingByLineId = new HashMap<>();
            Map<String, OfficeCart> cartByLineId = new HashMap<>();
            for (OfficeCart line : zoneCart) {
                if (!StringUtils.hasText(line.getLineId())) continue;
                remainingByLineId.put(line.getLineId(), line.getQty() == null ? 0 : Math.max(0, line.getQty()));
                cartByLineId.put(line.getLineId(), line);
            }
            for (JsonNode item : furniture) {
                String lineId = item.path("productSelection").path("cartLineId").asText(null);
                String productId = item.path("productId").asText(null);
                OfficeCart line = lineId == null ? null : cartByLineId.get(lineId);
                int remaining = lineId == null ? 0 : remainingByLineId.getOrDefault(lineId, 0);
                if (line == null || remaining < 1 || !Objects.equals(productId, line.getProductId())) {
                    throw new BusinessException("空间「" + zoneNames.getOrDefault(zoneId, zoneId)
                        + "」有家具未关联有效购物车商品，请回到款式推荐重新核验");
                }
                remainingByLineId.put(lineId, remaining - 1);
            }
        }
    }

    private boolean changed(JsonNode recorded, BigDecimal current) {
        if (recorded == null || recorded.isNull()) return current != null;
        return !recorded.isNumber() || current == null || recorded.decimalValue().compareTo(current) != 0;
    }

    public OfficeProductDto currentProductVariant(String rspuId, String variantId) {
        if (!StringUtils.hasText(rspuId) || !StringUtils.hasText(variantId)) return null;
        if (LocalProductReference.isLocal(rspuId)) return localCatalog.variant(rspuId, variantId);
        if (LocalProductReference.isLocal(variantId)) return null;
        links.requirePublicProduct(rspuId);
        return rsdpCatalogGateway.currentVariant(sharedCatalogService.resolveViewMode(), rspuId, variantId);
    }

    OfficeProductDto renderProductVariant(String rspuId, String variantId) {
        return renderProductVariant(rspuId,variantId,false);
    }

    OfficeProductDto renderProductVariant(String rspuId, String variantId, boolean refresh) {
        if (LocalProductReference.isLocal(variantId)) {
            var local = currentLocalProductVariant(variantId);
            return local != null && (rspuId == null || rspuId.equals(local.getRspuId())) ? local : null;
        }
        if (LocalProductReference.isLocal(rspuId)) return null;
        String viewMode = sharedCatalogService.resolveViewMode();
        if ("none".equals(viewMode)) throw new AccessDeniedException("当前工作区无权使用公共商品");
        String parent = StringUtils.hasText(rspuId) ? rspuId : rsdpCatalogGateway.renderVariantParent(variantId);
        if (parent == null) return null;
        links.requirePublicProduct(parent);
        return refresh ? rsdpCatalogGateway.refreshRenderVariant(viewMode,parent,variantId)
            : rsdpCatalogGateway.renderVariant(viewMode, parent, variantId);
    }

    OfficeProductDto currentLocalProductVariant(String variantId) {
        if (!LocalProductReference.isLocal(variantId)) return null;
        return localCatalog.byVariantReferences(Set.of(variantId)).get(variantId);
    }

    @Transactional
    public void resetProjectData(String projectId) {
        accessService.requireFloorPermission(projectId, OfficeProjectPermission.EDIT);
        workspaceLocks.lockWorkspace(projectId);
        canvasMapper.deleteRoomSchemes(projectId);
        canvasMapper.retireProposalConfirmations(projectId);
        canvasMapper.delete(new QueryWrapper<OfficeCanvas>().eq("project_id", projectId));
        cartMapper.delete(new QueryWrapper<OfficeCart>().eq("project_id", projectId));
        spaceStructureSynchronizer.resetFloorForDataClear(projectId);
    }

    private CanvasDto toCanvasDto(OfficeCanvas c) {
        return toCanvasDto(c, true);
    }

    /**
     * projectForRead=true 时按权限裁剪价格并校验当前房间，失效 design 降级为 overview。
     * 保存时读取库内原始状态作为阶段和复核版本基准。
     */
    private CanvasDto toCanvasDto(OfficeCanvas c, boolean projectForRead) {
        CanvasDto dto = new CanvasDto();
        dto.setCanvasId(c.getCanvasId());
        dto.setCanvasVersion(String.valueOf(c.getCanvasId()));
        dto.setProjectId(c.getProjectId());
        dto.setRevision(c.getRevision());
        dto.setSchemeToken(c.getSchemeToken());
        dto.setMode(c.getMode());
        dto.setDesignZoneId(c.getDesignZoneId());
        var objects = readJsonList(c.getObjectsJson());
        if (projectForRead) {
            JsonNode displayObjects = objectMapper.valueToTree(objects);
            projectService.filterArchivedSpaceCategories(c.getProjectId(), displayObjects);
            // 快照可能来自旧系数或其他身份。只在响应副本中去价，前端从楼层选品接口取得当前价格。
            if (accessService.enforcementEnabled() || OfficeProjectAccessService.isFactorySales(accessService.currentUserOrNull())) {
                RenderPreviewScene.removeSelectionPrices(displayObjects);
            }
            objects = objectMapper.convertValue(displayObjects, new TypeReference<List<Object>>() {});
        }
        dto.setObjects(objects);
        dto.setFiles(readJsonList(c.getFilesJson()));
        dto.setBlank(c.getBlank());
        if (projectForRead && "design".equals(dto.getMode())) {
            try {
                OfficeCanvasReviewPolicy.requireZoneLayoutReady(objectMapper.valueToTree(dto.getObjects()), dto.getDesignZoneId());
                OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(objectMapper.valueToTree(dto.getObjects()), dto.getDesignZoneId());
            } catch (BusinessException invalidDraft) {
                dto.setMode("overview");
                dto.setDesignZoneId(null);
            }
        }
        return dto;
    }

    private CartItemDto toCartItemDto(OfficeCart c) {
        CartItemDto dto = new CartItemDto();
        dto.setLineId(c.getLineId());
        dto.setProjectId(c.getProjectId());
        dto.setZoneId(c.getZoneId());
        dto.setZoneName(c.getZoneName());
        dto.setProductId(c.getProductId());
        dto.setQty(c.getQty());
        return dto;
    }

    private String writeJson(Object value) {
        try {
            return objectMapper.writeValueAsString(value);
        } catch (JsonProcessingException e) {
            log.error("写入 JSON 失败", e);
            return "[]";
        }
    }

    private List<Object> readJsonList(String json) {
        if (!StringUtils.hasText(json)) {
            return new ArrayList<>();
        }
        try {
            return objectMapper.readValue(json, new TypeReference<List<Object>>() {});
        } catch (Exception e) {
            log.error("读取 JSON 失败: {}", json, e);
            return new ArrayList<>();
        }
    }
}
