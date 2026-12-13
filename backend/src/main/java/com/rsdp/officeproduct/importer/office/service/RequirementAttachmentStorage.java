package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

@Service
public class RequirementAttachmentStorage {
    private static final Set<String> EXTENSIONS = Set.of("pdf", "doc", "docx");
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9][A-Za-z0-9_-]{0,63}");
    private static final Pattern STORAGE_KEY = Pattern.compile(
        "([A-Za-z0-9][A-Za-z0-9_-]{0,63})/([A-Za-z0-9][A-Za-z0-9_-]{0,63})\\.(pdf|doc|docx)");

    private final Path root;
    private final long maxFileBytes;

    public RequirementAttachmentStorage(RequirementsAttachmentProperties properties) {
        String directory = properties.getStorageDirectory();
        if (directory == null || directory.isBlank()) {
            throw new IllegalStateException("需求附件私有目录不能为空");
        }
        root = Path.of(directory).toAbsolutePath().normalize();
        for (Path segment : root) {
            if (segment.toString().equalsIgnoreCase("uploads")) {
                throw new IllegalStateException("需求附件不能保存在 uploads 公共目录");
            }
        }
        maxFileBytes = properties.getMaxFileBytes();
    }

    public String save(String projectId, String attachmentId, String extension, byte[] content) {
        String project = validId(projectId, "项目标识无效");
        String attachment = validId(attachmentId, "附件标识无效");
        String normalizedExtension = validExtension(extension);
        if (content == null || content.length == 0) throw new BusinessException("需求文档不能为空");
        if (maxFileBytes <= 0 || content.length > maxFileBytes) {
            throw new BusinessException("需求文档不能超过 " + maxFileBytes + " 字节");
        }

        Path temporary = null;
        try {
            Files.createDirectories(root);
            Path realRoot = root.toRealPath();
            Path projectDirectory = root.resolve(project).normalize();
            requireWithin(realRoot, projectDirectory);
            Files.createDirectories(projectDirectory);
            Path realProjectDirectory = projectDirectory.toRealPath();
            requireWithin(realRoot, realProjectDirectory);

            Path target = realProjectDirectory.resolve(attachment + "." + normalizedExtension).normalize();
            requireWithin(realRoot, target);
            if (Files.exists(target, LinkOption.NOFOLLOW_LINKS)) {
                Path existing = target.toRealPath();
                requireWithin(realRoot, existing);
                if (!realProjectDirectory.equals(existing.getParent())) {
                    throw new BusinessException("需求附件存储路径无效");
                }
            }

            temporary = Files.createTempFile(realProjectDirectory, ".requirement-", ".tmp");
            Files.write(temporary, content);
            Files.move(temporary, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);

            Path actual = target.toRealPath();
            requireWithin(realRoot, actual);
            if (!realProjectDirectory.equals(actual.getParent()) || !Files.isRegularFile(actual)) {
                throw new BusinessException("需求附件存储路径无效");
            }
            return project + "/" + attachment + "." + normalizedExtension;
        } catch (BusinessException error) {
            throw error;
        } catch (IOException | RuntimeException error) {
            throw new BusinessException("需求附件保存失败，请稍后重试");
        } finally {
            if (temporary != null) {
                try {
                    Files.deleteIfExists(temporary);
                } catch (IOException ignored) {
                    // The original storage result is retained; no attachment data is logged.
                }
            }
        }
    }

    public void delete(String storageKey) {
        if (storageKey == null || !STORAGE_KEY.matcher(storageKey).matches()) {
            throw new BusinessException("需求附件存储键无效");
        }
        try {
            if (!Files.exists(root)) return;
            Path realRoot = root.toRealPath();
            Path target = root.resolve(storageKey).normalize();
            requireWithin(realRoot, target);
            if (!Files.exists(target, LinkOption.NOFOLLOW_LINKS)) return;
            Path actual = target.toRealPath();
            requireWithin(realRoot, actual);
            Files.delete(actual);
        } catch (BusinessException error) {
            throw error;
        } catch (IOException | RuntimeException error) {
            throw new BusinessException("需求附件删除失败，请稍后重试");
        }
    }

    private static String validId(String value, String message) {
        if (value == null || !ID.matcher(value).matches()) throw new BusinessException(message);
        return value;
    }

    private static String validExtension(String extension) {
        String normalized = extension == null ? "" : extension.toLowerCase(Locale.ROOT);
        if (!EXTENSIONS.contains(normalized)) throw new BusinessException("仅支持 PDF、DOC、DOCX 需求文档");
        return normalized;
    }

    private static void requireWithin(Path realRoot, Path candidate) {
        if (!candidate.toAbsolutePath().normalize().startsWith(realRoot)) {
            throw new BusinessException("需求附件存储路径无效");
        }
    }
}
