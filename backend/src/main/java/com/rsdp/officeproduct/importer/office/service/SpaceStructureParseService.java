package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import com.rsdp.officeproduct.importer.office.dto.SpaceDocumentInspectDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import com.rsdp.officeproduct.importer.service.SpaceStructureClient;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Slf4j
@Service
public class SpaceStructureParseService {

    static final List<String> ZONE_PALETTE = List.of(
        "#FACC15", "#22C55E", "#3B82F6", "#EC4899", "#F97316", "#8B5CF6",
        "#14B8A6", "#EF4444", "#6366F1", "#84CC16", "#06B6D4", "#D946EF");
    private static final Set<String> SUPPORTED_EXTENSIONS = Set.of("pdf", "doc", "docx");

    private final OfficeProjectAccessService accessService;
    private final SpaceStructureProperties properties;
    private final SpaceStructureDocumentTextExtractor extractor;
    private final SpaceStructureClient client;
    private final SpaceStructureService structureService;

    public SpaceStructureParseService(OfficeProjectAccessService accessService,
                                      SpaceStructureProperties properties,
                                      SpaceStructureDocumentTextExtractor extractor,
                                      SpaceStructureClient client,
                                      SpaceStructureService structureService) {
        this.accessService = accessService;
        this.properties = properties;
        this.extractor = extractor;
        this.client = client;
        this.structureService = structureService;
    }

    public SpaceDocumentInspectDto inspect(String projectId, MultipartFile file) {
        accessService.requireProjectRead(projectId);
        UploadMetadata metadata = metadata(file);
        byte[] content = readLimited(file);
        int pageCount = extractor.inspectPageCount(metadata.extension(), content);
        return new SpaceDocumentInspectDto(pageCount);
    }

    public SpaceStructureDraftDto parse(String projectId, MultipartFile file, String pages) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        UploadMetadata metadata = metadata(file);
        byte[] content = readLimited(file);
        var extracted = extractor.extract(metadata.extension(), content, pages);
        StringBuilder sourceText = new StringBuilder();
        for (var page : extracted.pages()) {
            String text;
            if (StringUtils.hasText(page.text())) {
                text = page.text();
            } else if (page.imagePng() != null) {
                text = client.transcribePage(page.imagePng());
            } else {
                continue;
            }
            if (!StringUtils.hasText(text)) continue;
            if (!sourceText.isEmpty()) sourceText.append("\n\n");
            sourceText.append(text);
        }
        if (!StringUtils.hasText(sourceText)) {
            throw new BusinessException("未读取到可解析的文字，请确认文档内容后重试");
        }
        if (sourceText.length() > properties.getMaxExtractedTextChars()) {
            throw new BusinessException("文档提取文字不能超过 " + properties.getMaxExtractedTextChars()
                + " 字，请缩小页码范围后重试");
        }
        return assignColors(client.parseStructure(sourceText.toString(), loadExistingStructure(projectId)));
    }

    private SpaceStructureClient.ExistingStructure loadExistingStructure(String projectId) {
        try {
            SpaceStructureDto structure = structureService.get(projectId);
            if (structure == null || structure.floors() == null) {
                return new SpaceStructureClient.ExistingStructure(List.of());
            }
            List<SpaceStructureClient.ExistingFloor> floors = new ArrayList<>();
            for (SpaceStructureDto.Floor floor : structure.floors()) {
                if (floor == null) continue;
                List<String> zoneNames = new ArrayList<>();
                if (floor.zones() != null) {
                    for (SpaceStructureDto.Zone zone : floor.zones()) {
                        if (zone != null && StringUtils.hasText(zone.name())) zoneNames.add(zone.name().trim());
                    }
                }
                floors.add(new SpaceStructureClient.ExistingFloor(floor.floorName(), zoneNames));
            }
            return new SpaceStructureClient.ExistingStructure(floors);
        } catch (RuntimeException error) {
            log.warn("读取项目 {} 现有空间结构失败，AI 解析将不使用命名参考：{}", projectId, error.getMessage());
            return new SpaceStructureClient.ExistingStructure(List.of());
        }
    }

    private SpaceStructureDraftDto assignColors(SpaceStructureDraftDto draft) {
        List<SpaceStructureDraftDto.Floor> floors = new ArrayList<>();
        for (var floor : draft.floors()) {
            List<SpaceStructureDraftDto.Zone> zones = new ArrayList<>();
            Set<String> usedColors = new HashSet<>();
            int index = 0;
            for (var zone : floor.zones()) {
                String color = nextZoneColor(index, usedColors);
                zones.add(new SpaceStructureDraftDto.Zone(zone.name(), color, zone.spaces()));
                index++;
            }
            floors.add(new SpaceStructureDraftDto.Floor(floor.floorName(), zones, floor.ungroupedSpaces()));
        }
        return new SpaceStructureDraftDto(floors);
    }

    static String nextZoneColor(int index, Set<String> usedColors) {
        if (index < ZONE_PALETTE.size()) {
            String color = ZONE_PALETTE.get(index);
            if (usedColors.add(color)) return color;
        }
        for (int attempt = 0; attempt < 1000; attempt++) {
            float hue = (float) (((index * 137.508 + attempt * 47.0) % 360) / 360);
            float saturation = 0.62f + (attempt % 2) * 0.08f;
            float brightness = 0.78f + (attempt % 3) * 0.07f;
            int rgb = java.awt.Color.HSBtoRGB(hue, Math.min(saturation, 1f), Math.min(brightness, 1f));
            String color = String.format(Locale.ROOT, "#%06X", rgb & 0xFFFFFF);
            if (usedColors.add(color)) return color;
        }
        throw new IllegalStateException("无法分配唯一的功能分区颜色");
    }

    private UploadMetadata metadata(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new BusinessException("文档不能为空");
        String fileName = StringUtils.getFilename(file.getOriginalFilename());
        if (!StringUtils.hasText(fileName)) throw new BusinessException("文档名不能为空");
        fileName = fileName.trim();
        if (fileName.length() > 255) throw new BusinessException("文档名不能超过 255 字");
        int dot = fileName.lastIndexOf('.');
        String extension = dot > 0 && dot < fileName.length() - 1
            ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        if (!SUPPORTED_EXTENSIONS.contains(extension)) {
            throw new BusinessException("仅支持 PDF、DOC、DOCX 文档");
        }
        String mediaType = StringUtils.hasText(file.getContentType()) ? file.getContentType() : "application/octet-stream";
        return new UploadMetadata(fileName, extension, mediaType);
    }

    private byte[] readLimited(MultipartFile file) {
        long maximum = properties.getMaxFileBytes();
        if (maximum <= 0 || maximum >= Integer.MAX_VALUE) {
            throw new IllegalStateException("空间文档大小限制配置无效");
        }
        if (file.getSize() > maximum) {
            throw new BusinessException("文档不能超过 " + maximum + " 字节");
        }
        try (InputStream input = file.getInputStream()) {
            byte[] content = input.readNBytes((int) maximum + 1);
            if (content.length == 0) throw new BusinessException("文档不能为空");
            if (content.length > maximum) throw new BusinessException("文档不能超过 " + maximum + " 字节");
            return content;
        } catch (IOException error) {
            throw new BusinessException("文档读取失败，请重新上传", error);
        }
    }

    private record UploadMetadata(String fileName, String extension, String mediaType) {
    }
}
