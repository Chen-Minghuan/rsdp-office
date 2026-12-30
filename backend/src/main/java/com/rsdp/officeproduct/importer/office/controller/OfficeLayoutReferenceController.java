package com.rsdp.officeproduct.importer.office.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import com.rsdp.officeproduct.importer.service.FloorPlanService;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import java.util.ArrayList;
import java.util.List;
import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Locale;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/office/floors/{floorId}/layout-reference")
@RequiredArgsConstructor
public class OfficeLayoutReferenceController {
    private final OfficeProjectAccessService access;
    private final FloorPlanService floorPlans;
    private final QwenVisionClient vision;
    private final ObjectMapper objectMapper;

    @GetMapping("/models")
    public Result<QwenVisionClient.LayoutReferenceModelsResult> models(@PathVariable String floorId) {
        access.requireFloorAccess(floorId);
        return Result.ok(vision.listLayoutReferenceModels());
    }

    @PostMapping("/recognize")
    public Result<List<QwenVisionClient.FurnitureMark>> recognize(@PathVariable String floorId,
        @RequestParam String analysisId, @RequestParam int revision, @RequestParam MultipartFile image,
        @RequestParam(required = false) String hints, @RequestParam(required = false) String spaceContext,
        @RequestParam(required = false) String model) {
        access.requireFloorPermission(floorId, OfficeProjectPermission.EDIT);
        floorPlans.requireLayoutReferencePlan(floorId, analysisId, revision);
        var parsedHints = parseHints(hints);
        var parsedContext = parseSpaceContext(spaceContext);
        if (StringUtils.hasText(model)) {
            return Result.ok(vision.recognizeFurniture(image, parsedHints, parsedContext, model));
        }
        return Result.ok(vision.recognizeFurniture(image, parsedHints, parsedContext));
    }

    /** 客户端携带的图例描述仅作提示词语义锚点；任一项非法或解析失败则整体回落到静态清单。 */
    private List<QwenVisionClient.LegendHint> parseHints(String hints) {
        if (!StringUtils.hasText(hints)) return List.of();
        try {
            JsonNode root = objectMapper.readTree(hints);
            if (!root.isArray() || root.size() > 150) return List.of();
            List<QwenVisionClient.LegendHint> legends = new ArrayList<>();
            for (JsonNode item : root) {
                String templateId = item.path("templateId").asText("");
                String categoryId = item.path("categoryId").asText("");
                String name = item.path("name").asText("").replaceAll("\\s+", " ").trim();
                JsonNode width = item.path("widthMm"), depth = item.path("depthMm");
                if (!templateId.matches("[a-z0-9-]{1,45}") || !categoryId.matches("[a-z]{1,20}")
                    || name.isEmpty() || name.length() > 30 || !width.isInt() || !depth.isInt()
                    || width.asInt() < 100 || width.asInt() > 8000 || depth.asInt() < 100 || depth.asInt() > 8000) {
                    return List.of();
                }
                legends.add(new QwenVisionClient.LegendHint(templateId, categoryId, name, width.asInt(), depth.asInt()));
            }
            return legends;
        } catch (IOException failure) {
            return List.of();
        }
    }

    /** 客户端空间尺寸仅作提示词证据；解析或校验失败时整体降级为无比例识别。 */
    private QwenVisionClient.SpaceContext parseSpaceContext(String raw) {
        if (!StringUtils.hasText(raw) || raw.length() > 1024) return null;
        try {
            JsonNode root = objectMapper.readTree(raw);
            if (root == null || !root.isObject()) return null;
            Double cropWidth = finiteNumber(root.get("cropWidthMm"));
            Double cropDepth = finiteNumber(root.get("cropDepthMm"));
            if (!validMm(cropWidth) || !validMm(cropDepth)) return null;
            boolean roomPresent = root.has("roomWidthMm") || root.has("roomDepthMm") || root.has("roomAreaM2");
            if (!roomPresent) return new QwenVisionClient.SpaceContext(cropWidth, cropDepth, null, null, null);
            Double roomWidth = finiteNumber(root.get("roomWidthMm"));
            Double roomDepth = finiteNumber(root.get("roomDepthMm"));
            Double roomArea = finiteNumber(root.get("roomAreaM2"));
            if (!validMm(roomWidth) || !validMm(roomDepth) || roomArea == null || roomArea <= 0 || roomArea > 10_000) return null;
            return new QwenVisionClient.SpaceContext(cropWidth, cropDepth, roomWidth, roomDepth, roomArea);
        } catch (IOException failure) {
            return null;
        }
    }

    private static boolean validMm(Double value) {
        return value != null && value >= 100 && value <= 100_000;
    }

    private static Double finiteNumber(JsonNode node) {
        if (node == null || !node.isNumber()) return null;
        double value = node.asDouble();
        return Double.isFinite(value) ? value : null;
    }

    @GetMapping("/source")
    public ResponseEntity<Resource> source(@PathVariable String floorId, @RequestParam String analysisId, @RequestParam int revision) {
        access.requireFloorAccess(floorId);
        String url = floorPlans.getLayoutReferenceSourceUrl(floorId, analysisId, revision);
        if (url == null) throw new BusinessException("当前图纸没有可裁切的底图");
        try {
            String assetPath = URI.create(url).getPath();
            if (assetPath == null || !assetPath.matches(".*/uploads/floor-plan/[A-Za-z0-9_-]+\\.(png|jpe?g|webp)")) {
                throw new BusinessException("当前图纸没有可裁切的底图");
            }
            String filename = assetPath.substring(assetPath.lastIndexOf('/') + 1);
            Path root = Path.of(System.getProperty("user.dir"), "uploads", "floor-plan").toRealPath();
            Path image = root.resolve(filename).toRealPath();
            if (!image.startsWith(root) || !Files.isRegularFile(image)) throw new BusinessException("当前图纸底图不可用");
            String mime = switch (filename.substring(filename.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT)) {
                case "png" -> "image/png";
                case "webp" -> "image/webp";
                default -> "image/jpeg";
            };
            return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(mime))
                .cacheControl(CacheControl.maxAge(1, java.util.concurrent.TimeUnit.HOURS).cachePrivate().immutable())
                .body(new FileSystemResource(image));
        } catch (IOException | IllegalArgumentException failure) {
            throw new BusinessException("当前图纸底图不可用");
        }
    }
}
