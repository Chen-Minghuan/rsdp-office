package com.rsdp.officeproduct.importer.controller;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import lombok.RequiredArgsConstructor;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaTypeFactory;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.regex.Pattern;

/** 图纸原图与识别预览按楼层读取权限提供，替代 /uploads 静态目录的公开访问。 */
@RestController
@RequiredArgsConstructor
public class FloorPlanAssetController {

    private static final Pattern FILE_NAME = Pattern.compile("[A-Za-z0-9_-]+\\.(?i:png|jpe?g|webp|pdf)");
    private static final long MAX_ASSET_SIZE = 50L * 1024 * 1024;

    private final FloorPlanAnalysisMapper analysisMapper;
    private final OfficeProjectAccessService access;

    @GetMapping("/uploads/floor-plan/{filename:.+}")
    public ResponseEntity<Resource> image(@PathVariable String filename) {
        if (!FILE_NAME.matcher(filename).matches()) {
            return ResponseEntity.notFound().build();
        }
        String imageId = filename.substring(0, filename.lastIndexOf('.'));
        List<FloorPlanAnalysis> analyses = analysisMapper.selectList(new QueryWrapper<FloorPlanAnalysis>()
            .and(query -> query.eq("image_id", imageId).or().eq("preview_image_id", imageId)));
        if (analyses.isEmpty() || analyses.stream().noneMatch(this::readable)) {
            return ResponseEntity.notFound().build();
        }
        Path file = resolve(filename);
        if (file == null) {
            return ResponseEntity.notFound().build();
        }
        var response = ResponseEntity.ok().cacheControl(CacheControl.noStore());
        MediaTypeFactory.getMediaType(file.getFileName().toString()).ifPresent(response::contentType);
        return response.body(new FileSystemResource(file));
    }

    private boolean readable(FloorPlanAnalysis analysis) {
        try {
            access.requireFloorAccess(analysis.getProjectId());
            return true;
        } catch (RuntimeException denied) {
            return false;
        }
    }

    private Path resolve(String filename) {
        try {
            Path root = Path.of(System.getProperty("user.dir"), "uploads", "floor-plan").toRealPath();
            Path file = root.resolve(filename).toRealPath();
            if (!file.startsWith(root) || !Files.isRegularFile(file) || Files.size(file) > MAX_ASSET_SIZE) {
                return null;
            }
            return file;
        } catch (IOException missing) {
            return null;
        }
    }
}
