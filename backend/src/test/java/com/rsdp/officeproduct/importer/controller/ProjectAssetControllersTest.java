package com.rsdp.officeproduct.importer.controller;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.entity.FloorPlanAnalysis;
import com.rsdp.officeproduct.importer.mapper.FloorPlanAnalysisMapper;
import com.rsdp.officeproduct.importer.office.controller.RenderPreviewAssetController;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.office.service.OfficeProjectAccessService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.MediaType;

import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class ProjectAssetControllersTest {

    @Test
    void floorPlanAssetIsHiddenWhenProjectReadIsDenied() {
        var analysis = new FloorPlanAnalysis();
        analysis.setProjectId("FLOOR-1");
        var analysisMapper = mock(FloorPlanAnalysisMapper.class);
        when(analysisMapper.selectList(any())).thenReturn(List.of(analysis));
        var access = mock(OfficeProjectAccessService.class);
        doThrow(new AccessDeniedException("无权访问该项目")).when(access).requireFloorAccess("FLOOR-1");

        var controller = new FloorPlanAssetController(analysisMapper, access);

        assertEquals(404, controller.image("IMG-1.png").getStatusCode().value());
    }

    @Test
    void floorPlanAssetRejectsUnknownImageReference() {
        var analysisMapper = mock(FloorPlanAnalysisMapper.class);
        when(analysisMapper.selectList(any())).thenReturn(List.of());
        var controller = new FloorPlanAssetController(analysisMapper, mock(OfficeProjectAccessService.class));

        assertEquals(404, controller.image("IMG-404.png").getStatusCode().value());
    }

    @Test
    void renderPreviewAssetIsHiddenWhenPreviewIsMissing() {
        var previewMapper = mock(RenderPreviewMapper.class);
        when(previewMapper.byId(any())).thenReturn(null);
        var controller = new RenderPreviewAssetController(previewMapper,
            mock(OfficeProjectAccessService.class), new RenderProperties());

        assertEquals(404, controller.image("RPRE-11111111-1111-1111-1111-111111111111.png")
            .getStatusCode().value());
    }

    @Test
    void renderPreviewAssetIsHiddenWhenFloorReadIsDenied() {
        var preview = new RenderPreview();
        preview.setPreviewId("RPRE-11111111-1111-1111-1111-111111111111");
        preview.setProjectId("FLOOR-2");
        var previewMapper = mock(RenderPreviewMapper.class);
        when(previewMapper.byId(preview.getPreviewId())).thenReturn(preview);
        var access = mock(OfficeProjectAccessService.class);
        doThrow(new AccessDeniedException("无权访问该项目")).when(access).requireFloorAccess("FLOOR-2");

        var controller = new RenderPreviewAssetController(previewMapper, access, new RenderProperties());

        assertEquals(404, controller.image(preview.getPreviewId() + "-space-guide-reference.png")
            .getStatusCode().value());
    }

    @Test
    void authorizedRenderAssetCanExceedTheProviderDownloadLimit(@TempDir Path storage) throws IOException {
        var preview = new RenderPreview();
        preview.setPreviewId("RPRE-11111111-1111-1111-1111-111111111111");
        preview.setProjectId("FLOOR-2");
        var previewMapper = mock(RenderPreviewMapper.class);
        when(previewMapper.byId(preview.getPreviewId())).thenReturn(preview);
        var access = mock(OfficeProjectAccessService.class);
        var properties = new RenderProperties();
        properties.setStorageDirectory(storage.toString());
        String filename = preview.getPreviewId() + ".png";
        long storedSize = 20_000_001;
        try (var file = new RandomAccessFile(storage.resolve(filename).toFile(), "rw")) {
            file.setLength(storedSize);
        }

        var response = new RenderPreviewAssetController(previewMapper, access, properties).image(filename);

        verify(access).requireFloorAccess("FLOOR-2");
        assertEquals(200, response.getStatusCode().value());
        assertEquals(MediaType.IMAGE_PNG, response.getHeaders().getContentType());
        assertEquals("no-store", response.getHeaders().getCacheControl());
        var resource = assertInstanceOf(FileSystemResource.class, response.getBody());
        assertEquals(storedSize, resource.contentLength());
    }
}
