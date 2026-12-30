package com.rsdp.officeproduct.importer.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.request.FloorPlanConfirmRequest;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanAnalysisResponse;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanBBox;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanDrawingBounds;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanPoint;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanQualityIssue;
import com.rsdp.officeproduct.importer.dto.response.FloorPlanRoomResponse;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.entity.FloorPlanRoom;
import com.rsdp.officeproduct.importer.entity.FloorPlanSceneRevision;
import com.rsdp.officeproduct.importer.entity.ImageAssets;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanRoomMapper;
import com.rsdp.officeproduct.importer.mapper.FloorPlanSceneRevisionMapper;
import com.rsdp.officeproduct.importer.mapper.ImageAssetsMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.service.spatial.SpaceFunctionalZones;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;

/**
 * 户型图 / 无限画布分析服务（从 RSDP 抽取并简化）。
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class FloorPlanService {

    private static final String UPLOAD_DIR = "uploads/floor-plan";
    private static final List<String> IMAGE_TYPES = List.of("image/jpeg", "image/png", "image/webp", "image/jpg");
    private static final List<String> CAD_TYPES = List.of("application/octet-stream", "application/dwg", "application/dxf");

    private final FloorPlanAnalysisMapper analysisMapper;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeProjectAccessService projectAccess;
    private final FloorPlanRoomMapper roomMapper;
    private final FloorPlanSceneRevisionMapper revisionMapper;
    private final ImageAssetsMapper imageAssetsMapper;
    private final CadParseClient cadParseClient;
    private final VisionRecognitionClient visionRecognitionClient;
    private final FloorPlanDimensionService floorPlanDimensionService;
    private final FloorPlanDesignCorrectionService designCorrectionService;
    private final ObjectMapper objectMapper;
    private final com.rsdp.officeproduct.importer.service.spatial.SpatialGeometryService spatialGeometryService;
    private final SpaceFunctionalZoneClassifier functionalZoneClassifier;

    // ==================== 分析任务 ====================

    /**
     * 上传户型图并同步识别；图片/PDF 的后台模式另用 beginBackground。
     */
    @Transactional
    public Map<String, String> analyze(MultipartFile image, MultipartFile cad, String hint,
                                       String projectId, String sourceName, String baseUrl) {
        return analyze(image, cad, hint, projectId, sourceName, baseUrl, 1);
    }

    @Transactional
    public Map<String, String> analyze(MultipartFile image, MultipartFile cad, String hint,
                                       String projectId, String sourceName, String baseUrl, int pageNumber) {
        return analyze(image, cad, hint, projectId, sourceName, baseUrl, pageNumber, null);
    }

    @Transactional
    public Map<String, String> analyze(MultipartFile image, MultipartFile cad, String hint,
                                       String projectId, String sourceName, String baseUrl, int pageNumber,
                                       FloorPlanVisionClient.Model model) {
        var work = createWork(image, cad, projectId, sourceName, baseUrl);
        var analysis = work.analysis();
        var revision = work.revision();
        String analysisId = analysis.getAnalysisId();
        boolean hasCad = cad != null && !cad.isEmpty();

        // 调用识别服务
        JsonNode rawResult;
        try {
            if (hasCad) {
                rawResult = cadParseClient.parse(cad);
            } else {
                rawResult = model == null ? visionRecognitionClient.recognize(image, pageNumber)
                    : visionRecognitionClient.recognize(image, pageNumber, model);
            }
        } catch (Exception e) {
            log.error("识别失败", e);
            analysis.setStatus(FloorPlanAnalysis.STATUS_FAILED);
            analysis.setErrorMessage(e.getMessage());
            analysis.setUpdatedAt(LocalDateTime.now());
            analysisMapper.updateById(analysis);

            revision.setRevisionStatus(FloorPlanSceneRevision.STATUS_FAILED);
            revisionMapper.updateByRevision(revision);
            return Map.of("analysisId", analysisId, "taskId", "TASK-" + analysisId);
        }

        finishRecognition(analysis, revision, rawResult, hasCad, baseUrl);
        return Map.of("analysisId", analysisId, "taskId", "TASK-" + analysisId);
    }

    private void finishRecognition(FloorPlanAnalysis analysis, FloorPlanSceneRevision revision, JsonNode rawResult, boolean hasCad, String baseUrl) {
        String recognitionModel = !hasCad && FloorPlanVisionClient.isBuiltInGateway(rawResult.path("recognitionGateway").asText())
            ? rawResult.path("model").asText(null) : null;
        applyFunctionalZones(rawResult, recognitionModel);
        String analysisId = analysis.getAnalysisId();
        // 解析结果并落库
        String geometrySource = hasCad ? FloorPlanAnalysis.GEOMETRY_SOURCE_CAD_GEOMETRY
            : FloorPlanAnalysis.GEOMETRY_SOURCE_AI_VISION;
        analysis.setGeometrySource(geometrySource);
        analysis.setRawResult(rawResult.toString());

        // 保存 CAD 规范预览图
        String previewImageId = analysis.getPreviewImageId() != null ? analysis.getPreviewImageId() : extractAndSavePreview(rawResult, baseUrl);
        analysis.setPreviewImageId(previewImageId);
        revision.setPreviewImageId(previewImageId);

        // 提取边界
        FloorPlanDrawingBounds drawingBounds = extractDrawingBounds(rawResult);
        FloorPlanDrawingBounds previewBounds = extractPreviewBounds(rawResult, drawingBounds);
        revision.setDrawingBounds(writeJson(drawingBounds));
        revision.setPreviewBounds(writeJson(previewBounds));
        if (rawResult.has("unitResolution")) {
            revision.setUnitResolution(rawResult.get("unitResolution").toString());
        }

        // 提取质量提示
        List<FloorPlanQualityIssue> qualityIssues = extractQualityIssues(rawResult);
        revision.setQualityIssues(writeJson(qualityIssues));
        analysis.setQualityIssues(writeJson(qualityIssues));

        // 提取房间
        List<FloorPlanRoom> rooms = buildRooms(rawResult, analysisId, 1, geometrySource);
        for (FloorPlanRoom room : rooms) {
            roomMapper.insert(room);
        }

        // 完成
        analysis.setStatus(FloorPlanAnalysis.STATUS_AWAITING_CONFIRM);
        analysis.setWorkingAnalysisRevision(1);
        analysis.setUpdatedAt(LocalDateTime.now());
        analysisMapper.updateById(analysis);

        revision.setRevisionStatus(FloorPlanSceneRevision.STATUS_READY);
        revision.setParseStatus(extractParseStatus(rawResult));
        revision.setReadyAt(LocalDateTime.now());
        revision.setRawResult(rawResult.toString());
        revisionMapper.updateByRevision(revision);

    }

    public record AnalysisWork(String analysisId, Path sourceFile, String filename, String contentType) {}

    @Transactional
    public AnalysisWork beginCadBackground(MultipartFile cad, String projectId, String sourceName, String baseUrl) {
        if (cad == null || cad.isEmpty()) throw new BusinessException("请上传 CAD 图纸");
        var work = createWork(null, cad, projectId, sourceName, baseUrl);
        work.analysis().setRawResult("{\"processing\":{\"stage\":\"QUEUED\"}}");
        analysisMapper.updateById(work.analysis());
        Path sourceFile = Paths.get(System.getProperty("user.dir"), UPLOAD_DIR, "cad", work.cadFileKey());
        return new AnalysisWork(work.analysis().getAnalysisId(), sourceFile, cad.getOriginalFilename(), cad.getContentType());
    }

    @Transactional
    public void completeCadBackground(String id, JsonNode raw, String baseUrl) {
        var analysis = runningAnalysis(id);
        finishRecognition(analysis, revisionMapper.selectByRevision(id, 1), raw, true, baseUrl);
    }

    @Transactional
    public AnalysisWork beginBackground(MultipartFile image, String projectId, String sourceName, String baseUrl, int pageNumber) {
        if (image == null || image.isEmpty() || image.getSize() > 50L * 1024 * 1024) throw new BusinessException("请上传不超过 50MB 的图片或 PDF");
        if (pageNumber < 1) throw new BusinessException("PDF 页码必须从 1 开始");
        var work = createWork(image, null, projectId, sourceName, baseUrl);
        work.analysis().setRawResult("{\"processing\":{\"stage\":\"QUEUED\"}}");
        analysisMapper.updateById(work.analysis());
        return new AnalysisWork(work.analysis().getAnalysisId(), Paths.get(System.getProperty("user.dir"), UPLOAD_DIR,
            work.analysis().getImageId() + "." + extension(image.getOriginalFilename())), image.getOriginalFilename(), image.getContentType());
    }

    @Transactional
    public void publishPreview(String id, ObjectNode raw, String baseUrl) {
        var analysis = runningAnalysis(id);
        var revision = revisionMapper.selectByRevision(id, 1);
        analysis.setPreviewImageId(extractAndSavePreview(raw, baseUrl));
        if (analysis.getPreviewImageId() == null) throw new BusinessException("保存标准底图失败，请重试");
        ObjectNode metadata = raw.deepCopy();
        ((ObjectNode) metadata.path("preview")).remove("pngBase64");
        analysis.setRawResult(metadata.toString());
        analysis.setUpdatedAt(LocalDateTime.now());
        analysisMapper.updateById(analysis);
        revision.setPreviewImageId(analysis.getPreviewImageId());
        revision.setRawResult(metadata.toString());
        revision.setDrawingBounds(raw.path("drawingBounds").toString());
        revision.setPreviewBounds(raw.path("drawingBounds").toString());
        revision.setUnitResolution(raw.path("unitResolution").toString());
        revisionMapper.updateByRevision(revision);
    }

    @Transactional
    public void completeBackground(String id, ObjectNode raw, String baseUrl) {
        var analysis = runningAnalysis(id);
        finishRecognition(analysis, revisionMapper.selectByRevision(id, 1), raw, false, baseUrl);
    }

    private FloorPlanAnalysis runningAnalysis(String id) {
        var analysis = lockAnalysisForWrite(analysisMapper.selectById(id));
        if (analysis == null || !FloorPlanAnalysis.STATUS_ANALYZING.equals(analysis.getStatus())) throw new BusinessException("该识别任务已结束或不存在");
        return analysis;
    }

    @Transactional
    public void updateProgress(String id, ObjectNode progress) {
        var analysis = lockAnalysisForWrite(analysisMapper.selectById(id));
        if (analysis == null || !(FloorPlanAnalysis.STATUS_ANALYZING.equals(analysis.getStatus())
            || FloorPlanAnalysis.STATUS_AWAITING_CONFIRM.equals(analysis.getStatus()))) return;
        JsonNode old = parseJsonNode(analysis.getRawResult());
        ObjectNode raw = old != null && old.isObject() ? (ObjectNode) old : objectMapper.createObjectNode();
        raw.set("processing", progress);
        // Progress only owns this payload; never write back a stale lifecycle/confirmation snapshot.
        var patch = new FloorPlanAnalysis();
        patch.setAnalysisId(id);
        patch.setRawResult(raw.toString());
        analysisMapper.updateById(patch);
    }

    @Transactional
    public void failBackground(String id, String message, ObjectNode progress) {
        var analysis = lockAnalysisForWrite(analysisMapper.selectById(id));
        if (analysis == null || !FloorPlanAnalysis.STATUS_ANALYZING.equals(analysis.getStatus())) return;
        JsonNode old = parseJsonNode(analysis.getRawResult());
        ObjectNode raw = old != null && old.isObject() ? (ObjectNode) old : objectMapper.createObjectNode();
        raw.set("processing", progress);
        analysis.setRawResult(raw.toString());
        analysis.setStatus(FloorPlanAnalysis.STATUS_FAILED);
        analysis.setErrorMessage(message);
        analysis.setUpdatedAt(LocalDateTime.now());
        analysisMapper.updateById(analysis);
        var revision = revisionMapper.selectByRevision(id, 1);
        revision.setRevisionStatus(FloorPlanSceneRevision.STATUS_FAILED);
        revisionMapper.updateByRevision(revision);
    }

    private record Work(FloorPlanAnalysis analysis, FloorPlanSceneRevision revision, String cadFileKey) {}
    private Work createWork(MultipartFile image, MultipartFile cad, String projectId, String sourceName, String baseUrl) {
        requireUploadFloor(projectId);

        boolean hasImage = image != null && !image.isEmpty();
        boolean hasCad = cad != null && !cad.isEmpty();
        if (!hasImage && !hasCad) {
            throw new BusinessException("请上传户型图片或 CAD 图纸");
        }

        String inputMode = hasCad ? "cad" : (isPdf(image) ? "pdf" : "image");
        String analysisId = "FPA-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();

        // 保存源文件
        String imageId = hasImage ? saveImageAsset(image, baseUrl) : null;
        String cadObjectKey = hasCad ? saveCadFile(cad) : null;

        // 创建分析头表与 Revision
        FloorPlanAnalysis analysis = new FloorPlanAnalysis();
        analysis.setAnalysisId(analysisId);
        analysis.setProjectId(projectId);
        analysis.setSourceName(StringUtils.hasText(sourceName) ? sourceName.trim() : null);
        analysis.setStatus(FloorPlanAnalysis.STATUS_ANALYZING);
        analysis.setTaskId("TASK-" + analysisId);
        analysis.setInputMode(inputMode);
        analysis.setImageId(imageId);
        analysis.setLatestAnalysisRevision(1);
        analysis.setCreatedBy(CurrentUserContext.currentUsername());
        analysis.setCreatedAt(LocalDateTime.now());
        analysis.setUpdatedAt(LocalDateTime.now());
        analysisMapper.insert(analysis);

        FloorPlanSceneRevision revision = new FloorPlanSceneRevision();
        revision.setAnalysisId(analysisId);
        revision.setAnalysisRevision(1);
        revision.setRevisionTrigger(FloorPlanSceneRevision.TRIGGER_INITIAL_PARSE);
        revision.setRevisionStatus(FloorPlanSceneRevision.STATUS_PROCESSING);
        revision.setRoomRevision(1);
        revision.setFurnitureRevision(1);
        revision.setCreatedBy(CurrentUserContext.currentUsername());
        revision.setCreatedAt(LocalDateTime.now());
        revisionMapper.insert(revision);

        return new Work(analysis, revision, cadObjectKey);
    }

    /**
     * 查询分析详情（默认装配 working ?? active ?? latest Revision）。
     */
    @Transactional(readOnly = true)
    public FloorPlanAnalysisResponse getAnalysis(String analysisId, Integer analysisRevision) {
        FloorPlanAnalysis analysis = requireAccessibleAnalysis(analysisId);

        Integer targetRevision = analysisRevision;
        if (targetRevision == null) {
            targetRevision = analysis.getWorkingAnalysisRevision() != null
                ? analysis.getWorkingAnalysisRevision()
                : (analysis.getActiveAnalysisRevision() != null
                    ? analysis.getActiveAnalysisRevision()
                    : analysis.getLatestAnalysisRevision());
        }
        if (targetRevision == null) {
            targetRevision = 1;
        }

        FloorPlanSceneRevision revision = revisionMapper.selectByRevision(analysisId, targetRevision);

        List<FloorPlanRoom> rooms = roomMapper.selectByAnalysisRevision(analysisId, targetRevision);

        FloorPlanAnalysisResponse response = new FloorPlanAnalysisResponse();
        response.setAnalysisId(analysisId);
        response.setProjectId(analysis.getProjectId());
        response.setSourceName(analysis.getSourceName());
        response.setStatus(analysis.getStatus());
        response.setTaskId(analysis.getTaskId());
        response.setScaleRatio(analysis.getScaleRatio());
        response.setGeometrySource(analysis.getGeometrySource());
        response.setInputMode(analysis.getInputMode());
        response.setErrorMessage(analysis.getErrorMessage());
        response.setCreatedBy(analysis.getCreatedBy());
        response.setCreatedAt(analysis.getCreatedAt());
        response.setUpdatedAt(analysis.getUpdatedAt());
        response.setImageId(analysis.getImageId());
        response.setImageUrl(resolveImageUrl(analysis.getImageId()));
        response.setPreviewImageId(analysis.getPreviewImageId());
        response.setPreviewUrl(resolveImageUrl(analysis.getPreviewImageId()));
        response.setReferenceImageUrl(response.getImageUrl());
        response.setQualityIssues(parseQualityIssues(analysis.getQualityIssues()));
        response.setRooms(rooms.stream().map(this::toRoomResponse).toList());
        JsonNode currentRaw = parseJsonNode(analysis.getRawResult());
        if (currentRaw != null) {
            response.setProcessing(currentRaw.get("processing"));
            response.setModel(currentRaw.path("model").asText(null));
        }

        response.setAnalysisRevision(targetRevision);
        response.setActiveAnalysisRevision(analysis.getActiveAnalysisRevision());
        response.setWorkingAnalysisRevision(analysis.getWorkingAnalysisRevision());
        response.setLatestAnalysisRevision(analysis.getLatestAnalysisRevision());
        if (revision != null) {
            response.setRevisionStatus(revision.getRevisionStatus());
            response.setParseStatus(revision.getParseStatus());
            response.setRoomRevision(revision.getRoomRevision());
            response.setFurnitureRevision(revision.getFurnitureRevision());
            response.setDrawingBounds(parseBounds(revision.getDrawingBounds()));
            response.setPreviewBounds(parseBounds(revision.getPreviewBounds()));
            response.setUnitResolution(parseJsonNode(revision.getUnitResolution()));
            JsonNode original = parseJsonNode(revision.getRawResult());
            if (original != null) {
                response.setUnresolvedSpaces(original.path("unresolvedSpaces"));
                if (analysisRevision != null) response.setModel(original.path("model").asText(null));
            }
            String imageSha256 = original == null ? null : original.path("imageSha256").asText(null);
            response.setImageSha256(imageSha256);
            if (!"cad".equals(analysis.getInputMode())) response.setDesignCorrections(designCorrectionService.find(analysis.getProjectId(), imageSha256));
            if (original != null && "INDEPENDENT_LABEL_DETECTION".equals(original.path("contourRefinement").path("seedSource").asText())) {
                for (var room : response.getRooms()) {
                    List<JsonNode> matches = new ArrayList<>();
                    for (var candidate : original.path("rooms"))
                        if (java.util.Objects.equals(room.getLabel(), candidate.path("label").asText(null))
                            && java.util.Objects.equals(room.getPolygon(), extractPolygon(candidate.path("polygon")))) matches.add(candidate);
                    room.setContourGrounded(FloorPlanAnalysis.GEOMETRY_SOURCE_AI_VISION.equals(room.getGeometrySource())
                        && matches.size() == 1 && matches.get(0).path("contourGrounded").asBoolean(false));
                }
            }
            String assumedUnit = original == null ? "mm" : original.path("dimensionCalibrationConfirmation").path("assumedUnit").asText("mm");
            response.setDimensionCalibration(floorPlanDimensionService.report(original, analysisId, targetRevision, assumedUnit));
        }

        return response;
    }

    /** 轻量查询参考图底图 URL：不加载 raw_result 大 JSON、房间列表或尺寸校准，避免 /source 接口耗时抖动。 */
    private FloorPlanAnalysis requireLayoutReferenceAnalysis(String floorId, String analysisId, int revision) {
        if (revision < 1) throw new BusinessException("图纸版本无效");
        FloorPlanAnalysis analysis = analysisMapper.selectOne(new QueryWrapper<FloorPlanAnalysis>()
            .select("analysis_id", "project_id", "image_id", "preview_image_id",
                "working_analysis_revision", "active_analysis_revision", "latest_analysis_revision")
            .eq("analysis_id", analysisId));
        if (analysis == null) {
            throw new BusinessException("分析批次不存在: " + analysisId);
        }
        projectAccess.requireFloorAccess(analysis.getProjectId());
        Integer targetRevision = analysis.getWorkingAnalysisRevision() != null
            ? analysis.getWorkingAnalysisRevision()
            : (analysis.getActiveAnalysisRevision() != null
                ? analysis.getActiveAnalysisRevision()
                : (analysis.getLatestAnalysisRevision() != null ? analysis.getLatestAnalysisRevision() : 1));
        if (!floorId.equals(analysis.getProjectId()) || !Integer.valueOf(revision).equals(targetRevision)) {
            throw new BusinessException("当前图纸版本不属于此楼层");
        }
        return analysis;
    }

    public void requireLayoutReferencePlan(String floorId, String analysisId, int revision) {
        requireLayoutReferenceAnalysis(floorId, analysisId, revision);
    }

    public String getLayoutReferenceSourceUrl(String floorId, String analysisId, int revision) {
        FloorPlanAnalysis analysis = requireLayoutReferenceAnalysis(floorId, analysisId, revision);
        String previewUrl = resolveImageUrl(analysis.getPreviewImageId());
        return previewUrl != null ? previewUrl : resolveImageUrl(analysis.getImageId());
    }

    /**
     * 人工校正/确认空间列表（整体替换语义）。
     */
    @Transactional
    public FloorPlanAnalysisResponse confirmRooms(String analysisId, FloorPlanConfirmRequest request) {
        FloorPlanAnalysis current = requireAccessibleAnalysis(analysisId);
        projectAccess.requireFloorPermission(current.getProjectId(), OfficeProjectPermission.EDIT);
        FloorPlanAnalysis analysis = lockAnalysisForWrite(current);
        if (analysis == null) throw new BusinessException("分析批次不存在: " + analysisId);

        if (FloorPlanAnalysis.STATUS_ANALYZING.equals(analysis.getStatus())) throw new BusinessException("空间识别尚未完成，请稍后再编辑识别结果");

        Integer targetRevision = request.getAnalysisRevision() != null ? request.getAnalysisRevision()
            : analysis.getWorkingAnalysisRevision() != null ? analysis.getWorkingAnalysisRevision() : 1;

        FloorPlanSceneRevision revision = revisionMapper.selectByRevision(analysisId, targetRevision);
        if (revision == null) {
            throw new BusinessException("Revision 不存在: " + targetRevision);
        }

        // 软删当前 Revision 下所有房间，再按提交列表重建
        List<FloorPlanRoom> existing = roomMapper.selectByAnalysisRevision(analysisId, targetRevision);
        for (FloorPlanRoom room : existing) {
            roomMapper.deleteById(room.getRoomId());
        }

        int sortOrder = 0;
        for (FloorPlanConfirmRequest.RoomItem item : request.getRooms()) {
            FloorPlanRoom room = new FloorPlanRoom();
            room.setRoomId(StringUtils.hasText(item.getRoomId()) ? item.getRoomId() : "FPR-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
            room.setAnalysisId(analysisId);
            room.setAnalysisRevision(targetRevision);
            room.setRoomType(item.getRoomType());
            String functionalZone = SpaceFunctionalZones.normalize(item.getFunctionalZone());
            room.setFunctionalZone(functionalZone == null ? SpaceFunctionalZones.OTHER : functionalZone);
            room.setLabel(item.getLabel());
            room.setWidthMm(item.getWidthMm());
            room.setDepthMm(item.getDepthMm());
            room.setPolygon(writeJson(item.getPolygon()));
            room.setBbox(writeJson(item.getBbox()));
            room.setAreaM2(calculateAreaFromPolygon(item.getPolygon(), item.getWidthMm(), item.getDepthMm()));
            room.setConfirmationStatus(FloorPlanRoom.CONFIRMATION_STATUS_CONFIRMED);
            room.setGeometrySource(FloorPlanAnalysis.GEOMETRY_SOURCE_MANUAL_GEOMETRY);
            room.setSortOrder(sortOrder++);
            room.setCreatedAt(LocalDateTime.now());
            room.setUpdatedAt(LocalDateTime.now());
            roomMapper.insert(room);
        }

        if (request.getScaleRatio() != null) {
            analysis.setScaleRatio(request.getScaleRatio());
        }
        analysis.setStatus(FloorPlanAnalysis.STATUS_CONFIRMED);
        analysis.setActiveAnalysisRevision(targetRevision);
        analysis.setWorkingAnalysisRevision(null);
        analysis.setUpdatedAt(LocalDateTime.now());
        analysisMapper.updateById(analysis);

        revision.setRevisionStatus(FloorPlanSceneRevision.STATUS_ACTIVE);
        revision.setConfirmedAt(LocalDateTime.now());
        revision.setRoomRevision(revision.getRoomRevision() + 1);
        revisionMapper.updateByRevision(revision);

        return getAnalysis(analysisId, targetRevision);
    }

    // ==================== 私有工具 ====================

    private void applyFunctionalZones(JsonNode rawResult, String recognitionModel) {
        if (!(rawResult instanceof ObjectNode root)) return;
        long functionalZoneStarted = System.nanoTime();
        ArrayNode rooms = root.path("rooms").isArray() ? (ArrayNode) root.path("rooms") : null;
        if (rooms != null && !rooms.isEmpty()) {
            List<SpaceFunctionalZoneClassifier.RoomBrief> briefs = new ArrayList<>();
            for (int i = 0; i < rooms.size(); i++) {
                JsonNode room = rooms.get(i);
                briefs.add(new SpaceFunctionalZoneClassifier.RoomBrief(
                    room.path("label").isTextual() ? room.path("label").asText() : "",
                    room.path("roomType").asText("OTHER")));
            }
            List<String> zones;
            try {
                zones = recognitionModel == null ? functionalZoneClassifier.classify(briefs)
                    : functionalZoneClassifier.classify(briefs, recognitionModel);
            } catch (RuntimeException failure) {
                zones = List.of();
            }
            for (int i = 0; i < rooms.size(); i++) {
                JsonNode room = rooms.get(i);
                if (!(room instanceof ObjectNode target)) continue;
                String code = zones != null && i < zones.size() ? SpaceFunctionalZones.normalize(zones.get(i)) : null;
                if (code == null || !SpaceFunctionalZones.isBuiltinCode(code)) code = SpaceFunctionalZones.OTHER;
                target.put("functionalZone", code);
            }
        }
        JsonNode unnamed = root.path("unnamedRegions");
        if (unnamed instanceof ArrayNode array) {
            for (JsonNode room : array) {
                if (room instanceof ObjectNode target && SpaceFunctionalZones.normalize(target.path("functionalZone").asText(null)) == null) {
                    target.put("functionalZone", SpaceFunctionalZones.OTHER);
                }
            }
        }
        root.put("functionalZoneTimingMs", (System.nanoTime() - functionalZoneStarted) / 1_000_000);
        root.put("functionalZonePromptVersion", SpaceFunctionalZoneClassifier.promptVersion());
    }

    private FloorPlanAnalysis requireAccessibleAnalysis(String analysisId) {
        FloorPlanAnalysis analysis = analysisMapper.selectById(analysisId);
        if (analysis == null) {
            throw new BusinessException("分析批次不存在: " + analysisId);
        }
        projectAccess.requireFloorAccess(analysis.getProjectId());
        return analysis;
    }

    private void requireUploadFloor(String floorId) {
        if (!StringUtils.hasText(floorId)) {
            throw new BusinessException("请先选择项目和楼层，再识别图纸");
        }
        if (floorId.length() > 64) {
            throw new BusinessException("设计工作区 ID 无效");
        }
        projectAccess.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        if (floorMapper.lockForUse(floorId) == null) {
            throw new BusinessException("楼层不存在，请先创建项目和楼层");
        }
    }

    private FloorPlanAnalysis lockAnalysisForWrite(FloorPlanAnalysis analysis) {
        if (analysis == null || !StringUtils.hasText(analysis.getProjectId())) return analysis;
        if (floorMapper.lockForUse(analysis.getProjectId()) == null) return null;
        // 等锁时楼层或批次可能已被删除，后续只使用锁内重新读取的状态。
        return analysisMapper.selectById(analysis.getAnalysisId());
    }

    private boolean isPdf(MultipartFile file) {
        if (file == null) return false;
        String name = file.getOriginalFilename();
        return name != null && name.toLowerCase().endsWith(".pdf");
    }

    private String saveImageAsset(MultipartFile file, String baseUrl) {
        String imageId = IdGenerator.imageId();
        String ext = extension(file.getOriginalFilename());
        String filename = imageId + "." + ext;
        Path dir = Paths.get(System.getProperty("user.dir"), UPLOAD_DIR);
        try {
            if (!Files.exists(dir)) Files.createDirectories(dir);
            try (var input = file.getInputStream()) { Files.copy(input, dir.resolve(filename)); }
        } catch (IOException e) {
            throw new BusinessException("保存户型图失败", e);
        }

        ImageAssets asset = new ImageAssets();
        asset.setImageId(imageId);
        asset.setImageType("floor_plan_source");
        asset.setStorageUrl(baseUrl + "/uploads/floor-plan/" + filename);
        asset.setFileSize(file.getSize());
        asset.setFormat(ext);
        asset.setUploadedBy(CurrentUserContext.currentUsername());
        asset.setCreatedAt(LocalDateTime.now());
        imageAssetsMapper.insert(asset);
        return imageId;
    }

    private String saveCadFile(MultipartFile file) {
        String ext = extension(file.getOriginalFilename());
        if (!"dwg".equals(ext) && !"dxf".equals(ext)) ext = "dwg";
        String key = "CAD-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase() + "." + ext;
        Path dir = Paths.get(System.getProperty("user.dir"), UPLOAD_DIR, "cad");
        try {
            if (!Files.exists(dir)) Files.createDirectories(dir);
            file.transferTo(dir.resolve(key));
        } catch (IOException e) {
            throw new BusinessException("保存 CAD 文件失败", e);
        }
        return key;
    }

    private String extension(String filename) {
        if (filename == null || !filename.contains(".")) return "jpg";
        String ext = filename.substring(filename.lastIndexOf(".") + 1).toLowerCase();
        return List.of("jpg", "jpeg", "png", "webp", "pdf", "dwg", "dxf").contains(ext) ? ext : "jpg";
    }

    private String extractAndSavePreview(JsonNode raw, String baseUrl) {
        JsonNode preview = raw.path("preview");
        if (preview.isMissingNode() || !preview.has("pngBase64")) {
            return null;
        }
        String base64 = preview.get("pngBase64").asText();
        if (!StringUtils.hasText(base64)) return null;

        String imageId = IdGenerator.imageId();
        String filename = imageId + ".png";
        Path dir = Paths.get(System.getProperty("user.dir"), UPLOAD_DIR);
        try {
            if (!Files.exists(dir)) Files.createDirectories(dir);
            byte[] bytes = Base64.getDecoder().decode(base64);
            Files.write(dir.resolve(filename), bytes);
        } catch (Exception e) {
            log.warn("保存 CAD 预览图失败", e);
            return null;
        }

        ImageAssets asset = new ImageAssets();
        asset.setImageId(imageId);
        asset.setImageType("floor_plan_preview");
        asset.setStorageUrl(baseUrl + "/uploads/floor-plan/" + filename);
        asset.setFormat("png");
        asset.setUploadedBy(CurrentUserContext.currentUsername());
        asset.setCreatedAt(LocalDateTime.now());
        imageAssetsMapper.insert(asset);
        return imageId;
    }

    private FloorPlanDrawingBounds extractDrawingBounds(JsonNode raw) {
        JsonNode bounds = raw.path("drawingBounds");
        if (bounds.isMissingNode()) {
            bounds = raw.path("preview").path("bounds");
        }
        return parseBoundsNode(bounds);
    }

    private FloorPlanDrawingBounds extractPreviewBounds(JsonNode raw, FloorPlanDrawingBounds fallback) {
        JsonNode bounds = raw.path("preview").path("bounds");
        if (bounds.isMissingNode()) {
            return fallback;
        }
        FloorPlanDrawingBounds result = parseBoundsNode(bounds);
        return result != null ? result : fallback;
    }

    private FloorPlanDrawingBounds parseBoundsNode(JsonNode node) {
        if (node == null || node.isMissingNode() || !node.has("minX")) return null;
        FloorPlanDrawingBounds b = new FloorPlanDrawingBounds();
        b.setMinX(node.get("minX").asDouble());
        b.setMinY(node.get("minY").asDouble());
        b.setMaxX(node.get("maxX").asDouble());
        b.setMaxY(node.get("maxY").asDouble());
        return b;
    }

    private List<FloorPlanQualityIssue> extractQualityIssues(JsonNode raw) {
        List<FloorPlanQualityIssue> list = new ArrayList<>();
        JsonNode issues = raw.path("qualityIssues");
        if (issues.isMissingNode() || !issues.isArray()) return list;
        for (JsonNode item : issues) {
            FloorPlanQualityIssue issue = new FloorPlanQualityIssue();
            issue.setLevel(item.path("level").asText("warn"));
            issue.setCode(item.path("code").asText(""));
            issue.setMessage(item.path("message").asText(""));
            list.add(issue);
        }
        return list;
    }

    private String extractParseStatus(JsonNode raw) {
        if (raw.has("parseStatus")) return raw.get("parseStatus").asText("SUCCESS");
        if (raw.path("success").asBoolean(true)) return "SUCCESS";
        return "FAILED";
    }

    private List<FloorPlanRoom> buildRooms(JsonNode raw, String analysisId, Integer analysisRevision, String geometrySource) {
        List<FloorPlanRoom> result = new ArrayList<>();
        int order = 0;

        JsonNode roomsNode = raw.path("rooms");
        if (roomsNode.isArray()) {
            for (JsonNode node : roomsNode) {
                FloorPlanRoom room = buildRoom(node, analysisId, analysisRevision, geometrySource, order++, false);
                if (room != null) result.add(room);
            }
        }

        JsonNode unnamedNode = raw.path("unnamedRegions");
        if (unnamedNode.isArray()) {
            for (JsonNode node : unnamedNode) {
                FloorPlanRoom room = buildRoom(node, analysisId, analysisRevision, geometrySource, order++, true);
                if (room != null) result.add(room);
            }
        }

        return result;
    }

    private FloorPlanRoom buildRoom(JsonNode node, String analysisId, Integer analysisRevision,
                                    String geometrySource, int sortOrder, boolean unnamed) {
        if (node == null || node.isMissingNode()) return null;
        FloorPlanRoom room = new FloorPlanRoom();
        room.setRoomId("FPR-" + UUID.randomUUID().toString().substring(0, 8).toUpperCase());
        room.setAnalysisId(analysisId);
        room.setAnalysisRevision(analysisRevision);
        room.setRoomType(node.path("roomType").asText("OTHER"));
        String functionalZone = SpaceFunctionalZones.normalize(node.path("functionalZone").asText(null));
        room.setFunctionalZone(functionalZone == null ? SpaceFunctionalZones.OTHER : functionalZone);
        room.setLabel(StringUtils.hasText(node.path("label").asText(null))
            ? node.path("label").asText()
            : (unnamed ? "未命名空间" : null));
        room.setWidthMm(asInt(node.path("widthMm")));
        room.setDepthMm(asInt(node.path("depthMm")));
        room.setAreaM2(asBigDecimal(node.path("areaM2")));
        room.setDimensionSource(node.path("dimensionSource").asText(geometrySource.equals(FloorPlanAnalysis.GEOMETRY_SOURCE_CAD_GEOMETRY) ? "cad_geometry" : "ai_estimate"));
        room.setDimensionConfidence(node.path("confidence").asText("mid"));
        room.setDimensionText(node.path("dimensionText").asText(null));
        room.setGeometrySource(geometrySource);
        room.setConfirmationStatus(FloorPlanRoom.CONFIRMATION_STATUS_AUTO);
        room.setPolygon(writeJson(extractPolygon(node.path("polygon"))));
        room.setCentroid(writeJson(extractPoint(node.path("centroid"))));
        room.setLabelPoint(writeJson(extractPoint(node.path("labelPoint"))));
        room.setBbox(writeJson(extractBBox(node.path("bbox"))));
        room.setSortOrder(sortOrder);
        room.setCreatedAt(LocalDateTime.now());
        room.setUpdatedAt(LocalDateTime.now());
        return room;
    }

    private List<List<Double>> extractPolygon(JsonNode polygonNode) {
        if (polygonNode.isMissingNode() || !polygonNode.isArray()) return null;
        List<List<Double>> polygon = new ArrayList<>();
        for (JsonNode point : polygonNode) {
            if (point.isArray() && point.size() >= 2) {
                polygon.add(List.of(point.get(0).asDouble(), point.get(1).asDouble()));
            }
        }
        return polygon.isEmpty() ? null : polygon;
    }

    private FloorPlanPoint extractPoint(JsonNode node) {
        if (node.isMissingNode() || !node.has("x")) return null;
        FloorPlanPoint p = new FloorPlanPoint();
        p.setX(node.get("x").asDouble());
        p.setY(node.get("y").asDouble());
        return p;
    }

    private FloorPlanBBox extractBBox(JsonNode node) {
        if (node.isMissingNode() || !node.has("minX")) return null;
        FloorPlanBBox b = new FloorPlanBBox();
        b.setX(node.get("minX").asDouble());
        b.setY(node.get("minY").asDouble());
        b.setW(node.has("maxX") ? node.get("maxX").asDouble() - b.getX() : 0);
        b.setH(node.has("maxY") ? node.get("maxY").asDouble() - b.getY() : 0);
        return b;
    }

    private FloorPlanRoomResponse toRoomResponse(FloorPlanRoom room) {
        FloorPlanRoomResponse response = new FloorPlanRoomResponse();
        response.setRoomId(room.getRoomId());
        response.setRoomType(room.getRoomType());
        response.setFunctionalZone(room.getFunctionalZone());
        response.setLabel(room.getLabel());
        response.setPolygon(parsePolygon(room.getPolygon()));
        response.setLabelPoint(parsePoint(room.getLabelPoint()));
        response.setBbox(parseBBox(room.getBbox()));
        response.setWidthMm(room.getWidthMm());
        response.setDepthMm(room.getDepthMm());
        response.setAreaM2(room.getAreaM2());
        response.setDimensionSource(room.getDimensionSource());
        response.setDimensionConfidence(room.getDimensionConfidence());
        response.setDimensionText(room.getDimensionText());
        response.setSortOrder(room.getSortOrder());
        response.setConfirmationStatus(room.getConfirmationStatus());
        response.setGeometrySource(room.getGeometrySource());
        return response;
    }

    private String resolveImageUrl(String imageId) {
        if (!StringUtils.hasText(imageId)) return null;
        ImageAssets asset = imageAssetsMapper.selectById(imageId);
        return asset != null ? asset.getStorageUrl() : null;
    }

    private Integer asInt(JsonNode node) {
        if (node.isMissingNode() || node.isNull()) return null;
        return node.asInt();
    }

    private BigDecimal asBigDecimal(JsonNode node) {
        if (node.isMissingNode() || node.isNull()) return null;
        return BigDecimal.valueOf(node.asDouble()).setScale(4, RoundingMode.HALF_UP);
    }

    private BigDecimal calculateArea(Integer widthMm, Integer depthMm) {
        if (widthMm == null || depthMm == null) return null;
        return BigDecimal.valueOf(widthMm).multiply(BigDecimal.valueOf(depthMm))
            .divide(BigDecimal.valueOf(1_000_000), 4, RoundingMode.HALF_UP);
    }

    private BigDecimal calculateAreaFromPolygon(List<List<Double>> polygon, Integer widthMm, Integer depthMm) {
        if (polygon != null && !polygon.isEmpty() && spatialGeometryService != null) {
            try {
                double areaMm2 = Math.abs(spatialGeometryService.ringArea(polygon));
                if (areaMm2 > 0) {
                    return BigDecimal.valueOf(areaMm2 / 1_000_000.0).setScale(4, RoundingMode.HALF_UP);
                }
            } catch (Exception e) {
                log.warn("按多边形计算面积失败，回退到宽×深", e);
            }
        }
        return calculateArea(widthMm, depthMm);
    }

    private String writeJson(Object value) {
        if (value == null) return null;
        try {
            return objectMapper.writeValueAsString(value);
        } catch (Exception e) {
            log.warn("JSON 序列化失败", e);
            return null;
        }
    }

    private JsonNode parseJsonNode(String json) {
        if (!StringUtils.hasText(json)) return null;
        try {
            return objectMapper.readTree(json);
        } catch (Exception e) {
            return null;
        }
    }

    private List<List<Double>> parsePolygon(String json) {
        try {
            return objectMapper.readValue(json, objectMapper.getTypeFactory().constructCollectionType(List.class,
                objectMapper.getTypeFactory().constructCollectionType(List.class, Double.class)));
        } catch (Exception e) {
            return null;
        }
    }

    private FloorPlanPoint parsePoint(String json) {
        if (!StringUtils.hasText(json)) return null;
        try {
            return objectMapper.readValue(json, FloorPlanPoint.class);
        } catch (Exception e) {
            return null;
        }
    }

    private FloorPlanBBox parseBBox(String json) {
        if (!StringUtils.hasText(json)) return null;
        try {
            return objectMapper.readValue(json, FloorPlanBBox.class);
        } catch (Exception e) {
            return null;
        }
    }

    private FloorPlanDrawingBounds parseBounds(String json) {
        if (!StringUtils.hasText(json)) return null;
        try {
            return objectMapper.readValue(json, FloorPlanDrawingBounds.class);
        } catch (Exception e) {
            return null;
        }
    }

    private List<FloorPlanQualityIssue> parseQualityIssues(String json) {
        if (!StringUtils.hasText(json)) return List.of();
        try {
            return objectMapper.readValue(json, objectMapper.getTypeFactory().constructCollectionType(List.class, FloorPlanQualityIssue.class));
        } catch (Exception e) {
            return List.of();
        }
    }
}
