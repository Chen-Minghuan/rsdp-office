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
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;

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
    private OfficeProjectAccessService accessService;
    private OfficeProjectCoverService service;

    @BeforeEach
    void setUp() {
        originalUserDir = System.getProperty("user.dir");
        System.setProperty("user.dir", tempDir.toString());
        projectMapper = mock(OfficeDesignProjectMapper.class);
        accessService = mock(OfficeProjectAccessService.class);
        var project = new OfficeDesignProject();
        project.setProjectId("OPRJ-1");
        when(projectMapper.selectById("OPRJ-1")).thenReturn(project);
        service = new OfficeProjectCoverService(projectMapper, accessService);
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

    @Test
    void checksReadAndEditPermissionsAndRejectsUnknownProject() {
        service.save("OPRJ-1", new MockMultipartFile("file", "cover.png", "image/png", PNG));
        assertNotNull(service.find("OPRJ-1"));
        verify(accessService).requirePermission("OPRJ-1", OfficeProjectPermission.EDIT);
        verify(accessService).requireProjectRead("OPRJ-1");

        assertThrows(BusinessException.class, () -> service.find("OPRJ-MISSING"));
        verify(accessService).requireProjectRead("OPRJ-MISSING");
    }

    @Test
    void rejectsEmptyAndOversizedUploadsBeforeWriting() {
        var empty = new MockMultipartFile("file", "cover.png", "image/png", new byte[0]);
        assertThrows(BusinessException.class, () -> service.save("OPRJ-1", empty));
        var oversized = new MockMultipartFile("file", "cover.png", "image/png", new byte[10 * 1024 * 1024 + 1]);
        assertThrows(BusinessException.class, () -> service.save("OPRJ-1", oversized));
        assertFalse(Files.exists(tempDir.resolve("uploads/project-cover/OPRJ-1.png")));
    }

    @Test
    void reportsStaleFormatCleanupFailureAndDoesNotLeaveTheNewTarget() throws Exception {
        service.save("OPRJ-1", new MockMultipartFile("file", "cover.png", "image/png", PNG));
        Path oldPng = tempDir.resolve("uploads/project-cover/OPRJ-1.png");
        Files.delete(oldPng);
        Files.createDirectory(oldPng);
        Files.writeString(oldPng.resolve("blocker"), "non-empty directory prevents replacement cleanup");

        assertThrows(BusinessException.class,
            () -> service.save("OPRJ-1", new MockMultipartFile("file", "cover.jpg", "image/jpeg", JPG)));
        assertFalse(Files.exists(tempDir.resolve("uploads/project-cover/OPRJ-1.jpg")));
    }

    @Test
    void serializesConcurrentFormatReplacement() throws Exception {
        var executor = Executors.newFixedThreadPool(2);
        try {
            for (int round = 0; round < 30; round++) {
                CountDownLatch start = new CountDownLatch(1);
                Future<?> png = executor.submit(() -> {
                    start.await();
                    service.save("OPRJ-1", new MockMultipartFile("file", "cover.png", "image/png", PNG));
                    return null;
                });
                Future<?> jpg = executor.submit(() -> {
                    start.await();
                    service.save("OPRJ-1", new MockMultipartFile("file", "cover.jpg", "image/jpeg", JPG));
                    return null;
                });
                start.countDown();
                png.get(5, TimeUnit.SECONDS);
                jpg.get(5, TimeUnit.SECONDS);

                Path directory = tempDir.resolve("uploads/project-cover");
                try (var paths = Files.list(directory)) {
                    List<String> covers = paths.map(path -> path.getFileName().toString())
                        .filter(name -> name.equals("OPRJ-1.png") || name.equals("OPRJ-1.jpg"))
                        .sorted()
                        .toList();
                    assertEquals(1, covers.size(), "并发替换后必须恰好保留一种格式: " + covers);
                }
                var cover = service.find("OPRJ-1");
                assertNotNull(cover);
                assertTrue(Files.isRegularFile(cover.path()));
            }
        } finally {
            executor.shutdownNow();
            assertTrue(executor.awaitTermination(5, TimeUnit.SECONDS));
        }
    }
}
