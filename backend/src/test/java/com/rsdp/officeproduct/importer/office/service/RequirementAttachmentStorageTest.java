package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class RequirementAttachmentStorageTest {

    @TempDir
    Path directory;

    private RequirementsAttachmentProperties properties;
    private RequirementAttachmentStorage storage;

    @BeforeEach
    void setup() {
        properties = new RequirementsAttachmentProperties();
        properties.setStorageDirectory(directory.resolve("private-attachments").toString());
        properties.setMaxFileBytes(1024);
        storage = new RequirementAttachmentStorage(properties);
    }

    @Test
    void savesUnderTheConfiguredPrivateRootUsingOnlyServerGeneratedNames() throws Exception {
        byte[] content = "private bytes".getBytes(StandardCharsets.UTF_8);

        String key = storage.save("OPRJ-1", "ATTACHMENT-1", "PDF", content);

        assertEquals("OPRJ-1/ATTACHMENT-1.pdf", key);
        assertFalse(key.contains("customer-original-name"));
        assertFalse(key.startsWith("/"));
        Path root = directory.resolve("private-attachments").toRealPath();
        Path saved = root.resolve("OPRJ-1").resolve("ATTACHMENT-1.pdf").toRealPath();
        assertTrue(saved.startsWith(root));
        assertArrayEquals(content, Files.readAllBytes(saved));
        try (var files = Files.list(saved.getParent())) {
            assertTrue(files.noneMatch(path -> path.getFileName().toString().endsWith(".tmp")));
        }
    }

    @Test
    void deletesOnlyARegisteredPrivateStorageKey() throws Exception {
        String key = storage.save("OPRJ-1", "ATTACHMENT-1", "docx", new byte[] {1, 2, 3});
        Path saved = directory.resolve("private-attachments").resolve(key);

        storage.delete(key);

        assertFalse(Files.exists(saved));
        assertDoesNotThrow(() -> storage.delete(key));
    }

    @ParameterizedTest
    @ValueSource(strings = {"txt", "exe", "png", "../pdf", ""})
    void rejectsExtensionsOutsideTheDocumentWhitelist(String extension) {
        assertThrows(BusinessException.class,
            () -> storage.save("OPRJ-1", "ATTACHMENT-1", extension, new byte[] {1}));
    }

    @ParameterizedTest
    @ValueSource(strings = {"../outside", "project/nested", "..\\outside", "."})
    void rejectsProjectIdsThatCouldEscapeThePrivateRoot(String projectId) {
        assertThrows(BusinessException.class,
            () -> storage.save(projectId, "ATTACHMENT-1", "pdf", new byte[] {1}));
        assertFalse(Files.exists(directory.resolve("outside")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"../outside", "attachment/nested", "..\\outside", "."})
    void rejectsAttachmentIdsThatCouldEscapeThePrivateRoot(String attachmentId) {
        assertThrows(BusinessException.class,
            () -> storage.save("OPRJ-1", attachmentId, "pdf", new byte[] {1}));
        assertFalse(Files.exists(directory.resolve("outside")));
    }

    @ParameterizedTest
    @ValueSource(strings = {"../outside.pdf", "OPRJ-1/../../outside.pdf", "/absolute/outside.pdf", "OPRJ-1/ATTACHMENT-1.exe"})
    void rejectsTraversalAndUnsupportedDeleteKeys(String key) throws Exception {
        Path outside = directory.resolve("outside.pdf");
        Files.write(outside, new byte[] {9});

        assertThrows(BusinessException.class, () -> storage.delete(key));

        assertArrayEquals(new byte[] {9}, Files.readAllBytes(outside));
    }

    @Test
    void rejectsStorageConfiguredBelowThePublicUploadsDirectory() {
        properties.setStorageDirectory(directory.resolve("uploads").resolve("requirement-attachments").toString());

        IllegalStateException error = assertThrows(IllegalStateException.class,
            () -> new RequirementAttachmentStorage(properties));

        assertTrue(error.getMessage().contains("uploads"));
    }

    @Test
    void rejectsFilesAboveTheConfiguredSizeAndEmptyContent() {
        assertThrows(BusinessException.class,
            () -> storage.save("OPRJ-1", "TOO-LARGE", "pdf", new byte[1025]));
        assertThrows(BusinessException.class,
            () -> storage.save("OPRJ-1", "EMPTY", "pdf", new byte[0]));
        assertFalse(Files.exists(directory.resolve("private-attachments").resolve("OPRJ-1")));
    }

    @Test
    void refusesToFollowAnExistingProjectSymlinkOutsideTheRoot() throws Exception {
        Path root = directory.resolve("private-attachments");
        Files.createDirectories(root);
        Path outside = Files.createDirectory(directory.resolve("outside-target"));
        try {
            Files.createSymbolicLink(root.resolve("OPRJ-1"), outside);
        } catch (UnsupportedOperationException | SecurityException | java.nio.file.FileSystemException error) {
            org.junit.jupiter.api.Assumptions.assumeTrue(false, "Symbolic links are unavailable: " + error.getMessage());
        }

        assertThrows(BusinessException.class,
            () -> storage.save("OPRJ-1", "ATTACHMENT-1", "pdf", new byte[] {1}));
        assertFalse(Files.exists(outside.resolve("ATTACHMENT-1.pdf")));
    }
}
