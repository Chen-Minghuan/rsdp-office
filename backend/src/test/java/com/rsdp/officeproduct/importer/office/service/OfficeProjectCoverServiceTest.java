package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficeProjectCoverServiceTest {

    private static final byte[] PNG = new byte[]{
        (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
    };
    private static final byte[] JPG = new byte[]{
        (byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00, 0x10, 0x4A, 0x46, 0x49, 0x46, 0x00, 0x01
    };
    private static final byte[] WEBP = new byte[]{
        'R', 'I', 'F', 'F', 0x00, 0x00, 0x00, 0x00, 'W', 'E', 'B', 'P'
    };

    @TempDir
    Path tempDir;

    private String originalUserDir;
    private OfficeDesignProjectMapper projectMapper;
    private OfficeProjectCoverService service;

    @BeforeEach
    void setUp() {
        originalUserDir = System.getProperty("user.dir");
        System.setProperty("user.dir", tempDir.toString());
        projectMapper = mock(OfficeDesignProjectMapper.class);
        var project = new OfficeDesignProject();
        project.setProjectId("OPRJ-1");
        when(projectMapper.selectById("OPRJ-1")).thenReturn(project);
        service = new OfficeProjectCoverService(projectMapper, mock(OfficeProjectAccessService.class));
    }

    @AfterEach
    void tearDown() {
        System.setProperty("user.dir", originalUserDir);
    }

    @Test
    void savesAndFindsCoverByProjectId() throws Exception {
        service.save("OPRJ-1", new MockMultipartFile("file", "cover.png", "image/png", PNG));

        Path file = tempDir.resolve("uploads/project-cover/OPRJ-1.png");
        assertArrayEquals(PNG, Files.readAllBytes(file));
        var cover = service.find("OPRJ-1");
        assertNotNull(cover);
        assertEquals(MediaType.IMAGE_PNG, cover.mediaType());
        assertEquals(file.toRealPath(), cover.path().toRealPath());
    }

    @Test
    void keepsUploadedFormatAndRemovesPreviousFormat() throws Exception {
        service.save("OPRJ-1", new MockMultipartFile("file", "cover.png", "image/png", PNG));
        service.save("OPRJ-1", new MockMultipartFile("file", "cover.jpg", "image/jpeg", JPG));

        Path jpg = tempDir.resolve("uploads/project-cover/OPRJ-1.jpg");
        assertArrayEquals(JPG, Files.readAllBytes(jpg));
        assertFalse(Files.exists(tempDir.resolve("uploads/project-cover/OPRJ-1.png")));
        var cover = service.find("OPRJ-1");
        assertNotNull(cover);
        assertEquals(MediaType.IMAGE_JPEG, cover.mediaType());
        assertEquals(jpg.toRealPath(), cover.path().toRealPath());
    }

    @Test
    void returnsNullWhenProjectHasNoCover() {
        assertNull(service.find("OPRJ-1"));
    }

    @Test
    void rejectsNonImageAndUnsupportedImageUpload() {
        var text = new MockMultipartFile("file", "cover.png", "image/png", "not an image".getBytes());
        assertThrows(BusinessException.class, () -> service.save("OPRJ-1", text));
        var webp = new MockMultipartFile("file", "cover.webp", "image/webp", WEBP);
        assertThrows(BusinessException.class, () -> service.save("OPRJ-1", webp));
    }
}
