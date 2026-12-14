package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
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
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 效果图及其生成参考图按楼层读取权限提供，文件名为 "预览ID[-用途].png"。 */
@RestController
@RequiredArgsConstructor
public class RenderPreviewAssetController {

    private static final Pattern FILE_NAME = Pattern.compile("(RPRE-[0-9a-fA-F-]{36})(?:-[A-Za-z0-9-]+)?\\.png");
    private static final long MAX_ASSET_SIZE = 20_000_000;

    private final RenderPreviewMapper previewMapper;
    private final OfficeProjectAccessService access;
    private final RenderProperties properties;

    @GetMapping("/uploads/render-previews/{filename:.+}")
    public ResponseEntity<Resource> image(@PathVariable String filename) {
        Matcher matcher = FILE_NAME.matcher(filename);
        if (!matcher.matches()) {
            return ResponseEntity.notFound().build();
        }
        RenderPreview preview = previewMapper.byId(matcher.group(1));
        if (preview == null || !readable(preview.getProjectId())) {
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

    private boolean readable(String floorId) {
        try {
            access.requireFloorAccess(floorId);
            return true;
        } catch (RuntimeException denied) {
            return false;
        }
    }

    private Path resolve(String filename) {
        try {
            Path root = Path.of(properties.getStorageDirectory()).toAbsolutePath().toRealPath();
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
