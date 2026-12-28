package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.entity.OfficeCart;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.LocalDateTime;
import java.util.HexFormat;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class OfficeModuleRecommendationService {
    private final OfficeService office;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final OfficeCartMapper carts;
    private final ObjectMapper json;
    private final OfficeStyleRankingService styles;
    private final ApplicationEventPublisher events;

    private record Context(CanvasDto canvas, List<JsonNode> objects, JsonNode module, List<JsonNode> sameModules) {}
    private record RoomProductContext(CanvasDto canvas, List<JsonNode> objects, JsonNode zone, List<JsonNode> available) {}
    private record PreviewChoice(OfficeProductBundleDtos.Item item, List<ModuleRecommendationDto.Candidate> candidates) {}

    private Context context(String projectId, ModuleRecommendationRequest request) {
        if (request == null || request.getZoneId() == null || request.getModuleId() == null || request.getCanvasRevision() == null) throw new BusinessException("请选择已确认的单位模块");
        CanvasDto canvas = office.getCanvas(projectId);
        if (canvas == null || !Objects.equals(canvas.getRevision(), request.getCanvasRevision())) throw new BusinessException("排版版本已变化，请重新读取推荐");
        JsonNode array = json.valueToTree(canvas.getObjects());
        OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(array, request.getZoneId());
        OfficeCanvasReviewPolicy.requireZoneLayoutReady(array, request.getZoneId());
        List<JsonNode> objects = new ArrayList<>(); array.forEach(objects::add);
        List<JsonNode> modules = confirmedModules(objects, request.getZoneId());
        JsonNode module = modules.stream().filter(item -> request.getModuleId().equals(item.path("id").asText())).findFirst().orElseThrow(() -> new BusinessException("当前空间不存在此单位模块"));
        if (OfficeProductMatching.positive(module.get("w")) == null || OfficeProductMatching.positive(module.get("h")) == null) throw new BusinessException("单位模块的毫米尺寸无效");
        List<JsonNode> same = modules.stream().filter(item -> sameModule(module, item)).toList();
        return new Context(canvas, objects, module, same);
    }

    private List<JsonNode> confirmedModules(List<JsonNode> objects, String zoneId) {
        List<JsonNode> modules = objects.stream().filter(item -> "furniture".equals(item.path("kind").asText())
            && zoneId.equals(item.path("zoneId").asText())).toList();
        Set<String> ids = new HashSet<>();
        if (modules.isEmpty() || modules.stream().anyMatch(item -> !item.path("layoutConfirmed").asBoolean()
            || item.path("id").asText().isBlank() || !ids.add(item.path("id").asText()))) {
            throw new BusinessException("请先确认当前空间的全部排版");
        }
        return modules;
    }

    private boolean sameModule(JsonNode a, JsonNode b) {
        return Objects.equals(OfficeFurnitureRelevance.selectionTemplateId(a.path("furnitureTemplateId").asText("")),
                OfficeFurnitureRelevance.selectionTemplateId(b.path("furnitureTemplateId").asText("")))
            && Objects.equals(a.path("moduleSnapshot"), b.path("moduleSnapshot"))
            && Objects.equals(a.path("heightMm"), b.path("heightMm"))
            && a.path("w").decimalValue().compareTo(b.path("w").decimalValue()) == 0
            && a.path("h").decimalValue().compareTo(b.path("h").decimalValue()) == 0;
    }

    private ModuleRecommendationDto recommendations(Context context, ModuleRecommendationRequest request, boolean refreshCatalog) {
        BigDecimal width = OfficeProductMatching.positive(context.module().get("w"));
        BigDecimal depth = OfficeProductMatching.positive(context.module().get("h"));
        var target = OfficeFurnitureRelevance.target(context.module());
        List<ModuleRecommendationDto.Candidate> matches = new ArrayList<>();
        int missing = 0;
        List<OfficeProductDto> catalog = target == null ? List.of()
            : refreshCatalog ? office.refreshOfficeProducts() : office.listOfficeProducts();
        for (OfficeProductDto product : catalog) {
            if (product.getWidthMm() == null || product.getDepthMm() == null) { missing++; continue; }
            var match = OfficeProductMatching.match(product, width, depth, request.isAllowRotation());
            if (match == null) continue;
            var relevance = OfficeFurnitureRelevance.match(target, product);
            if (relevance == null) continue;
            match.setMatchReason(relevance.reason());
            // The 0–15 size contribution sorts offers with comparable category evidence.
            match.setRelevanceScore(BigDecimal.valueOf(relevance.points()).add(match.getFitRatio().multiply(BigDecimal.valueOf(15))));
            matches.add(match);
        }
        matches.sort(Comparator.comparing(ModuleRecommendationDto.Candidate::getRelevanceScore).reversed()
            .thenComparing(ModuleRecommendationDto.Candidate::getFitRatio, Comparator.reverseOrder())
            .thenComparingInt(ModuleRecommendationDto.Candidate::getRotationDeg)
            .thenComparing(item -> item.getProduct().getId()));
        ModuleRecommendationDto result = new ModuleRecommendationDto();
        result.setModuleId(request.getModuleId()); result.setZoneId(request.getZoneId());
        result.setCanvasRevision(context.canvas().getRevision()); result.setWidthMm(width); result.setDepthMm(depth);
        result.setTargetCategory(target == null ? null : target.label);
        result.setSeatStyleAvailable(target != null && target.allowsSeatStyle());
        result.setSameModuleCount(context.sameModules().size());
        office.priceCandidates(context.canvas().getProjectId(), matches, false);
        result.setCandidates(matches); result.setMissingDimensions(missing); result.setEligibleVariantCount(catalog.size());
        return result;
    }

    public ModuleRecommendationDto recommend(String projectId, ModuleRecommendationRequest request) {
        return recommendations(context(projectId, request), request, false);
    }

    /** Runs AI ranking only after using the current confirmed canvas and current catalog to match variants. */
    public ModuleRecommendationDto recommendStyles(String floorId, ModuleStyleRecommendationRequest request, MultipartFile image) {
        if (request == null) throw new BusinessException("请选择已确认的单位模块");
        var layout = request.layout();
        Context current = styleContext(floorId, layout);
        String description = request.description() == null ? "" : request.description().strip();
        if (description.length() > 100 || (description.isEmpty() && request.seatStyle() == null && image == null)) {
            throw new BusinessException("请选择款式偏好或参考图，也可输入最多 100 字的描述");
        }
        var target = OfficeFurnitureRelevance.target(current.module());
        if (request.seatStyle() != null && (target == null || !target.allowsSeatStyle())) {
            throw new BusinessException("当前家具不适用此座椅偏好");
        }
        var result = recommendations(current, layout, true);
        styles.rank(result, request.seatStyle(), description, image);
        styleContext(floorId, layout);
        return result;
    }

    private Context styleContext(String floorId, ModuleRecommendationRequest request) {
        Context current = context(floorId, request);
        if (!Objects.equals(current.canvas().getSchemeToken(), request.getSchemeToken())) {
            throw new BusinessException("房间方案已变化，请重新匹配款式");
        }
        return current;
    }

    /** Recheck saved geometry and live SKU availability at selection time, then bind without resizing reservations. */
    @Transactional
    public ModuleRecommendationDto.Selection select(String projectId, ModuleRecommendationRequest request) {
        workspaceLocks.lockWorkspace(projectId);
        Context context = context(projectId, request);
        if (!Objects.equals(context.canvas().getSchemeToken(), request.getSchemeToken())) {
            throw new BusinessException("房间方案已变化，请刷新选品后重试");
        }
        var current = selectionProduct(request);
        if (current == null) {
            throw new BusinessException("商品已不可用，请刷新推荐并重新选择");
        }
        var width = OfficeProductMatching.positive(context.module().get("w"));
        var depth = OfficeProductMatching.positive(context.module().get("h"));
        var match = OfficeProductMatching.match(current, width, depth, request.isAllowRotation());
        var relevanceTarget = OfficeFurnitureRelevance.target(context.module());
        var relevance = relevanceTarget == null ? null : OfficeFurnitureRelevance.match(relevanceTarget, current);
        if (match == null || relevance == null) {
            throw new BusinessException("商品规格或品类已变化，请刷新推荐并重新选择");
        }
        match.setMatchReason(relevance.reason());
        match.setRelevanceScore(BigDecimal.valueOf(relevance.points()).add(match.getFitRatio().multiply(BigDecimal.valueOf(15))));
        if (!canBind(current)) throw new BusinessException("商品尚未报价，请补齐报价后加入方案");
        List<JsonNode> same = context.sameModules();
        List<JsonNode> targets;
        if (request.isApplyToSameModules() && request.getTargetIds() != null && !request.getTargetIds().isEmpty()) {
            Set<String> targetIdSet = new HashSet<>(request.getTargetIds());
            Set<String> allowed = same.stream().map(item -> item.path("id").asText()).collect(Collectors.toSet());
            allowed.add(context.module().path("id").asText());
            if (!allowed.containsAll(targetIdSet)) {
                throw new BusinessException("批量替换目标包含不属于同组模块的家具");
            }
            targets = same.stream().filter(item -> targetIdSet.contains(item.path("id").asText())).toList();
            if (targets.isEmpty()) targets = List.of(context.module());
        } else {
            targets = request.isApplyToSameModules() ? same : List.of(context.module());
        }
        List<CartItemDto> lines = new ArrayList<>();
        String zoneName = context.objects().stream().filter(item -> request.getZoneId().equals(item.path("id").asText()) && "zone".equals(item.path("kind").asText())).findFirst().orElseThrow().path("name").asText();
        for (JsonNode target : targets) {
            lines.add(bind(projectId, request.getZoneId(), zoneName, target, match, context.canvas().getRevision()));
        }
        ModuleRecommendationDto.Selection selection = new ModuleRecommendationDto.Selection();
        selection.setCanvas(office.saveCanvas(nextCanvas(context.canvas(), context.objects())));
        office.priceCandidates(projectId, List.of(match), true);
        selection.setCartItems(lines); selection.setMatch(match);
        return selection;
    }

    private OfficeProductDto selectionProduct(ModuleRecommendationRequest request) {
        String variantId = request.getProductId();
        if (!StringUtils.hasText(variantId)) throw new BusinessException(400, "请选择商品规格");
        String rspuId = request.getRspuId();
        if (rspuId != null && !StringUtils.hasText(rspuId)) throw new BusinessException(400, "商品主档 ID 无效");

        if (LocalProductReference.isLocal(variantId)) {
            var local = office.currentLocalProductVariant(variantId);
            return local != null && (rspuId == null || rspuId.equals(local.getRspuId())) ? local : null;
        }

        if (rspuId == null) {
            // 旧页面只提交规格 ID。可见目录只用于定位主档，商品仍须实时核验。
            rspuId = office.listOfficeProducts().stream()
                .filter(product -> variantId.equals(product.getId()))
                .map(OfficeProductDto::getRspuId)
                .filter(StringUtils::hasText)
                .findFirst().orElse(null);
        }
        return rspuId == null || LocalProductReference.isLocal(rspuId) ? null : office.currentProductVariant(rspuId, variantId);
    }

    @Transactional
    public OfficeSchemeDtos.Result applyRoomProducts(String floorId, OfficeProductBundleDtos.Apply request) {
        if (request == null || request.zoneId() == null || request.revision() == null) throw new BusinessException("请选择当前空间");
        workspaceLocks.lockWorkspace(floorId);
        CanvasDto canvas = office.getCanvas(floorId);
        if (canvas == null || !Objects.equals(canvas.getRevision(), request.revision())
            || !Objects.equals(canvas.getSchemeToken(), request.schemeToken())) throw new BusinessException("房间方案已变化，请刷新后重试");
        JsonNode array = json.valueToTree(canvas.getObjects());
        OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(array, request.zoneId());
        OfficeCanvasReviewPolicy.requireZoneLayoutReady(array, request.zoneId());
        List<JsonNode> objects = new ArrayList<>();
        array.forEach(objects::add);
        JsonNode zone = objects.stream().filter(item -> "zone".equals(item.path("kind").asText())
            && request.zoneId().equals(item.path("id").asText())).findFirst().orElseThrow();
        if ("DEMO".equals(zone.path("evidenceKind").asText())) throw new BusinessException("演示空间不能批量绑定正式商品");
        List<JsonNode> available = confirmedModules(objects, request.zoneId()).stream()
            .filter(item -> item.path("productId").asText().isBlank() && !item.hasNonNull("productSelection")).toList();
        if (available.isEmpty()) throw new BusinessException("当前房间没有待选品家具");
        var matches = request.automatic() ? automaticMatches(available) : explicitMatches(available, request.items());
        for (var entry : matches.entrySet()) {
            bind(floorId, request.zoneId(), zone.path("name").asText(), entry.getKey(), entry.getValue(), canvas.getRevision());
        }
        CanvasDto saved = office.replaceSchemeCanvas(nextCanvas(canvas, objects));
        return new OfficeSchemeDtos.Result(saved, office.listCart(floorId), null);
    }

    private RoomProductContext roomProductContext(String floorId, OfficeProductBundleDtos.Apply request) {
        if (request == null || request.zoneId() == null || request.revision() == null) throw new BusinessException("请选择当前空间");
        workspaceLocks.lockWorkspace(floorId);
        CanvasDto canvas = office.getCanvas(floorId);
        if (canvas == null || !Objects.equals(canvas.getRevision(), request.revision())
            || !Objects.equals(canvas.getSchemeToken(), request.schemeToken())) throw new BusinessException("房间方案已变化，请刷新后重试");
        JsonNode array = json.valueToTree(canvas.getObjects());
        OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(array, request.zoneId());
        OfficeCanvasReviewPolicy.requireZoneLayoutReady(array, request.zoneId());
        List<JsonNode> objects = new ArrayList<>();
        array.forEach(objects::add);
        JsonNode zone = objects.stream().filter(item -> "zone".equals(item.path("kind").asText())
            && request.zoneId().equals(item.path("id").asText())).findFirst().orElseThrow();
        if ("DEMO".equals(zone.path("evidenceKind").asText())) throw new BusinessException("演示空间不能批量绑定正式商品");
        List<JsonNode> available = confirmedModules(objects, request.zoneId()).stream()
            .filter(item -> item.path("productId").asText().isBlank() && !item.hasNonNull("productSelection")).toList();
        if (available.isEmpty()) throw new BusinessException("当前房间没有待选品家具");
        return new RoomProductContext(canvas, objects, zone, available);
    }

    @Transactional
    public OfficeSchemeDtos.Preview previewRoomProducts(String floorId, OfficeProductBundleDtos.Apply request) {
        RoomProductContext context = roomProductContext(floorId, request);
        if (request.automatic()) throw new BusinessException("预览仅支持明确的商品明细");
        OfficeProductBundleService.validateItems(request.items(), false);
        List<PreviewChoice> choices = new ArrayList<>();
        Map<List<String>, OfficeSchemeDtos.Excluded> excluded = new LinkedHashMap<>();
        for (var item : request.items()) {
            List<String> key = List.of(item.rspuId(), item.variantId());
            var product = office.currentProductVariant(item.rspuId(), item.variantId());
            if (product == null) {
                excluded.put(key, new OfficeSchemeDtos.Excluded(item.rspuId(), item.variantId(), item.quantity(), "商品变体已不可用"));
                continue;
            }
            if (!canBind(product)) {
                excluded.put(key, new OfficeSchemeDtos.Excluded(item.rspuId(), item.variantId(), item.quantity(), "商品尚未报价"));
                continue;
            }
            var candidates = context.available().stream().map(module -> candidate(module, product)).toList();
            int copies = item.quantity();
            for (int copy = 0; copy < copies; copy++) choices.add(new PreviewChoice(item, candidates));
        }
        List<List<ModuleRecommendationDto.Candidate>> candidates = choices.stream().map(PreviewChoice::candidates).toList();
        int[] owners = new int[context.available().size()];
        Arrays.fill(owners, -1);
        Map<List<String>, Integer> assignedCounts = new LinkedHashMap<>();
        for (int index = 0; index < choices.size(); index++) {
            var item = choices.get(index).item();
            List<String> key = List.of(item.rspuId(), item.variantId());
            if (!assign(index, candidates, owners, new boolean[owners.length])) {
                excluded.merge(key, new OfficeSchemeDtos.Excluded(item.rspuId(), item.variantId(), 1, "没有品类和尺寸匹配的待选家具"),
                    (current, ignored) -> new OfficeSchemeDtos.Excluded(current.rspuId(), current.variantId(), current.quantity() + 1, current.reason()));
            }
        }
        List<OfficeSchemeDtos.Assignment> assignments = new ArrayList<>();
        for (int moduleIndex = 0; moduleIndex < owners.length; moduleIndex++) {
            int choiceIndex = owners[moduleIndex];
            if (choiceIndex < 0) continue;
            var module = context.available().get(moduleIndex);
            var match = candidates.get(choiceIndex).get(moduleIndex);
            var product = match.getProduct();
            var item = choices.get(choiceIndex).item();
            assignedCounts.merge(List.of(item.rspuId(), item.variantId()), 1, Integer::sum);
            assignments.add(new OfficeSchemeDtos.Assignment(module.path("id").asText(), module.path("label").asText("当前家具"),
                item.rspuId(), item.variantId(), product.getName(), product.getVariantName()));
        }
        List<OfficeProductBundleDtos.Item> applicable = new ArrayList<>();
        Set<List<String>> added = new HashSet<>();
        for (var item : request.items()) {
            List<String> key = List.of(item.rspuId(), item.variantId());
            int quantity = assignedCounts.getOrDefault(key, 0);
            if (quantity > 0 && added.add(key)) applicable.add(new OfficeProductBundleDtos.Item(item.rspuId(), item.variantId(), quantity));
        }
        return new OfficeSchemeDtos.Preview(request.zoneId(), context.canvas().getRevision(), applicable, assignments, List.copyOf(excluded.values()));
    }

    @Transactional
    public OfficeSchemeDtos.TargetPreview previewProductTargets(String floorId, OfficeSchemeDtos.TargetPreviewRequest request) {
        if (request == null || request.zoneId() == null || request.revision() == null
            || request.rspuId() == null || request.variantId() == null) throw new BusinessException("请选择商品规格和当前空间");
        workspaceLocks.lockWorkspace(floorId);
        CanvasDto canvas = office.getCanvas(floorId);
        if (canvas == null || !Objects.equals(canvas.getRevision(), request.revision())
            || !Objects.equals(canvas.getSchemeToken(), request.schemeToken())) throw new BusinessException("房间方案已变化，请刷新后重试");
        JsonNode array = json.valueToTree(canvas.getObjects());
        OfficeCanvasReviewPolicy.requireZoneReviewConfirmed(array, request.zoneId());
        OfficeCanvasReviewPolicy.requireZoneLayoutReady(array, request.zoneId());
        List<JsonNode> objects = new ArrayList<>();
        array.forEach(objects::add);
        JsonNode zone = objects.stream().filter(item -> "zone".equals(item.path("kind").asText())
            && request.zoneId().equals(item.path("id").asText())).findFirst().orElseThrow(() -> new BusinessException("当前空间不存在"));
        if ("DEMO".equals(zone.path("evidenceKind").asText())) throw new BusinessException("演示空间不能绑定正式商品");
        List<JsonNode> modules = confirmedModules(objects, request.zoneId());
        Set<String> requested = request.targetIds() == null ? Set.of() : new LinkedHashSet<>(request.targetIds());
        if (!requested.isEmpty()) {
            Set<String> owned = modules.stream().map(item -> item.path("id").asText()).collect(Collectors.toSet());
            if (!owned.containsAll(requested)) throw new BusinessException("目标家具已变化，请重新选择");
            modules = modules.stream().filter(item -> requested.contains(item.path("id").asText())).toList();
        }
        OfficeProductDto product = office.currentLocalProductVariant(request.variantId());
        if (product == null && !LocalProductReference.isLocal(request.rspuId())) product = office.currentProductVariant(request.rspuId(), request.variantId());
        if (product == null) throw new BusinessException("商品已不可用，请刷新后重新选择");
        if (!canBind(product)) throw new BusinessException("商品尚未报价，请补齐报价后加入方案");
        List<OfficeSchemeDtos.ProductTarget> targets = new ArrayList<>();
        for (JsonNode module : modules) {
            BigDecimal width = OfficeProductMatching.positive(module.get("w"));
            BigDecimal depth = OfficeProductMatching.positive(module.get("h"));
            var target = OfficeFurnitureRelevance.target(module);
            var relevance = target == null ? null : OfficeFurnitureRelevance.match(target, product);
            var match = OfficeProductMatching.match(product, width, depth, true);
            boolean compatible = relevance != null && match != null;
            String reason = compatible ? "" : target == null ? "无法识别当前家具品类"
                : relevance == null ? "商品品类与当前家具不匹配"
                : sizeMismatchReason(product, width, depth);
            BigDecimal minWidth = width == null ? null : width.subtract(OfficeProductMatching.MIN_SIZE_TOLERANCE_MM).max(BigDecimal.ZERO);
            BigDecimal minDepth = depth == null ? null : depth.subtract(OfficeProductMatching.MIN_SIZE_TOLERANCE_MM).max(BigDecimal.ZERO);
            boolean waiting = module.path("productId").asText().isBlank() && !module.hasNonNull("productSelection");
            targets.add(new OfficeSchemeDtos.ProductTarget(module.path("id").asText(), module.path("label").asText("当前家具"),
                width, depth, target == null ? null : target.label, waiting, compatible, reason,
                minWidth, width, minDepth, depth, groupKey(module)));
        }
        return new OfficeSchemeDtos.TargetPreview(request.zoneId(), canvas.getRevision(), product.getRspuId(), product.getId(),
            product.getName(), product.getVariantName(), product.getWidthMm(), product.getDepthMm(), targets);
    }

    private String groupKey(JsonNode module) {
        String raw = String.join("|",
            OfficeFurnitureRelevance.selectionTemplateId(module.path("furnitureTemplateId").asText("")),
            module.path("moduleSnapshot").toString(),
            module.path("heightMm").asText(""),
            module.path("w").asText(""),
            module.path("h").asText(""));
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }

    private String sizeMismatchReason(OfficeProductDto product, BigDecimal width, BigDecimal depth) {
        if (width == null || depth == null) return "当前家具缺少有效宽深尺寸";
        if (product.getWidthMm() == null || product.getDepthMm() == null) return "商品规格缺少有效宽深尺寸";
        BigDecimal minWidth = width.subtract(OfficeProductMatching.MIN_SIZE_TOLERANCE_MM).max(BigDecimal.ZERO);
        BigDecimal minDepth = depth.subtract(OfficeProductMatching.MIN_SIZE_TOLERANCE_MM).max(BigDecimal.ZERO);
        List<String> differences = new ArrayList<>();
        if (product.getWidthMm().compareTo(width) > 0) differences.add("宽度超出 " + product.getWidthMm().subtract(width).stripTrailingZeros().toPlainString() + " mm");
        else if (product.getWidthMm().compareTo(minWidth) < 0) differences.add("宽度小于推荐下限");
        if (product.getDepthMm().compareTo(depth) > 0) differences.add("深度超出 " + product.getDepthMm().subtract(depth).stripTrailingZeros().toPlainString() + " mm");
        else if (product.getDepthMm().compareTo(minDepth) < 0) differences.add("深度小于推荐下限");
        return differences.isEmpty() ? "商品规格超出推荐尺寸范围" : String.join("，", differences) + "，超出推荐尺寸范围";
    }

    private Map<JsonNode, ModuleRecommendationDto.Candidate> automaticMatches(List<JsonNode> modules) {
        var catalog = office.listOfficeProducts();
        Map<List<String>, Optional<OfficeProductDto>> current = new HashMap<>();
        Map<JsonNode, ModuleRecommendationDto.Candidate> result = new LinkedHashMap<>();
        for (JsonNode module : modules) {
            var matches = catalog.stream().filter(product -> product.getRspuId() != null && product.getId() != null)
                .map(product -> candidate(module, product)).filter(Objects::nonNull)
                .sorted(Comparator.comparing(ModuleRecommendationDto.Candidate::getRelevanceScore).reversed()
                    .thenComparing(match -> match.getProduct().getId())).toList();
            for (var match : matches) {
                var product = match.getProduct();
                var live = current.computeIfAbsent(List.of(product.getRspuId(), product.getId()),
                    key -> Optional.ofNullable(office.currentProductVariant(key.get(0), key.get(1))));
                var verified = live.map(item -> candidate(module, item)).orElse(null);
                if (verified != null) {
                    result.put(module, verified);
                    break;
                }
            }
        }
        if (result.isEmpty()) throw new BusinessException("没有找到规格匹配且可选用的商品");
        return result;
    }

    private Map<JsonNode, ModuleRecommendationDto.Candidate> explicitMatches(List<JsonNode> modules, List<OfficeProductBundleDtos.Item> items) {
        OfficeProductBundleService.validateItems(items, false);
        if (items.stream().mapToInt(OfficeProductBundleDtos.Item::quantity).sum() > modules.size()) {
            throw new BusinessException("组合商品数量超过当前房间的待选品家具数量");
        }
        List<List<ModuleRecommendationDto.Candidate>> choices = new ArrayList<>();
        for (var item : items) {
            var product = office.currentProductVariant(item.rspuId(), item.variantId());
            if (product == null) throw new BusinessException("有商品变体已不可用，请调整后重试");
            if (!canBind(product)) {
                throw new BusinessException("组合中有尚未报价的商品，请使用已报价商品后再应用到房间");
            }
            var candidates = modules.stream().map(module -> candidate(module, product)).toList();
            for (int copy = 0; copy < item.quantity(); copy++) choices.add(candidates);
        }
        int[] owners = new int[modules.size()];
        Arrays.fill(owners, -1);
        for (int index = 0; index < choices.size(); index++) {
            if (!assign(index, choices, owners, new boolean[owners.length])) throw new BusinessException("待选品家具的品类或尺寸无法容纳全部商品");
        }
        Map<JsonNode, ModuleRecommendationDto.Candidate> result = new LinkedHashMap<>();
        for (int index = 0; index < owners.length; index++) {
            if (owners[index] >= 0) result.put(modules.get(index), choices.get(owners[index]).get(index));
        }
        return result;
    }

    private boolean assign(int item, List<List<ModuleRecommendationDto.Candidate>> choices, int[] owners, boolean[] visited) {
        for (int module = 0; module < owners.length; module++) {
            if (visited[module] || choices.get(item).get(module) == null) continue;
            visited[module] = true;
            if (owners[module] < 0 || assign(owners[module], choices, owners, visited)) {
                owners[module] = item;
                return true;
            }
        }
        return false;
    }

    private ModuleRecommendationDto.Candidate candidate(JsonNode module, OfficeProductDto product) {
        var target = OfficeFurnitureRelevance.target(module);
        var width = OfficeProductMatching.positive(module.get("w"));
        var depth = OfficeProductMatching.positive(module.get("h"));
        if (target == null || width == null || depth == null || !canBind(product)) return null;
        var relevance = OfficeFurnitureRelevance.match(target, product);
        var match = OfficeProductMatching.match(product, width, depth, true);
        if (relevance == null || match == null) return null;
        match.setMatchReason(relevance.reason());
        match.setRelevanceScore(BigDecimal.valueOf(relevance.points()).add(match.getFitRatio().multiply(BigDecimal.valueOf(15))));
        return match;
    }

    private boolean canBind(OfficeProductDto product) {
        return LocalProductReference.isLocal(product.getRspuId()) || (product.getPrice() != null && product.getPrice().signum() > 0);
    }

    private CartItemDto bind(String projectId, String zoneId, String zoneName, JsonNode target, ModuleRecommendationDto.Candidate match, int revision) {
        String lineId = "module-" + UUID.nameUUIDFromBytes((projectId + ":" + target.path("id").asText()).getBytes(StandardCharsets.UTF_8));
        OfficeCart line = carts.selectById(lineId);
        boolean exists = line != null;
        if (!exists) {
            line = new OfficeCart();
            line.setLineId(lineId);
            line.setCreatedAt(LocalDateTime.now());
        } else if (!projectId.equals(line.getProjectId())) {
            throw new BusinessException("选品清单行归属与当前楼层不一致");
        }
        line.setProjectId(projectId);
        line.setZoneId(zoneId);
        line.setZoneName(zoneName);
        line.setProductId(match.getProduct().getId());
        line.setQty(1);
        line.setUpdatedAt(LocalDateTime.now());
        if (exists) carts.updateById(line); else carts.insert(line);
        ObjectNode object = (ObjectNode) target;
        object.put("productId", match.getProduct().getId());
        ObjectNode selection = json.valueToTree(match);
        selection.put("cartLineId", lineId);
        selection.put("sourceCanvasRevision", revision);
        object.set("productSelection", selection);
        var product = match.getProduct();
        if (!LocalProductReference.isLocal(product.getRspuId()) && StringUtils.hasText(product.getImageUrl())) {
            events.publishEvent(new RenderProductReferences.ProductBound(product.getId(),product.getRspuId(),product.getName(),product.getImageUrl()));
        }
        CartItemDto dto = new CartItemDto();
        dto.setLineId(lineId);
        dto.setProjectId(projectId);
        dto.setZoneId(zoneId);
        dto.setZoneName(zoneName);
        dto.setProductId(line.getProductId());
        dto.setQty(1);
        return dto;
    }

    private SaveCanvasRequest nextCanvas(CanvasDto canvas, List<JsonNode> objects) {
        SaveCanvasRequest save = new SaveCanvasRequest();
        save.setProjectId(canvas.getProjectId()); save.setRevision(canvas.getRevision() + 1);
        save.setSchemeToken(canvas.getSchemeToken());
        save.setMode(canvas.getMode()); save.setDesignZoneId(canvas.getDesignZoneId());
        save.setObjects(new ArrayList<Object>(objects)); save.setFiles(canvas.getFiles()); save.setBlank(canvas.getBlank());
        return save;
    }
}
