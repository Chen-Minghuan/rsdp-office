package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * 项目参考图落盘存储：文件保存在 uploads/project-cover 下，文件名为“项目 ID + 原图格式扩展名”（如 OPRJ-1.png）。
 * 仅支持 JPG/PNG，每个项目仅保留一张图片，读取时按项目 ID 查找对应文件。
 */
@Service
@RequiredArgsConstructor
public class OfficeProjectCoverService {

    private static final long MAX_IMAGE_BYTES = 10L * 1024 * 1024;
    private static final String FILE_ID = "[A-Za-z0-9_-]+";
    private static final List<String> SUPPORTED_EXTENSIONS = List.of("png", "jpg");

    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeProjectAccessService accessService;
    private final Map<String, Object> coverLocks = new ConcurrentHashMap<>();

    public void save(String projectId, MultipartFile file) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        OfficeDesignProject project = requireProject(projectId);
        if (file == null || file.isEmpty()) {
            throw new BusinessException("请选择要上传的图片");
        }
        if (file.getSize() > MAX_IMAGE_BYTES) {
            throw new BusinessException("图片不能超过 10MB");
        }
        byte[] content;
        try {
            content = file.getBytes();
        } catch (IOException error) {
            throw new BusinessException("图片读取失败，请重新上传", error);
        }
        if (content.length > MAX_IMAGE_BYTES) {
            throw new BusinessException("图片不能超过 10MB");
        }
        CoverFormat format = coverFormat(content);
        if (format == null) {
            throw new BusinessException("仅支持 JPG/PNG 图片");
        }
        String baseId = project.getProjectId();
        if (!StringUtils.hasText(baseId) || !baseId.matches(FILE_ID)) {
            throw new BusinessException("项目 ID 无效，无法保存参考图");
        }
        synchronized (coverLocks.computeIfAbsent(baseId, ignored -> new Object())) {
            saveFile(baseId, format, content);
        }
    }

    private static void saveFile(String baseId, CoverFormat format, byte[] content) {
        Path directory = directory();
        Path temp = null;
        try {
            Files.createDirectories(directory);
            Path root = directory.toRealPath();
            Path target = root.resolve(baseId + "." + format.extension()).normalize();
            if (!target.startsWith(root) || target.equals(root)) {
                throw new BusinessException("项目参考图保存路径无效");
            }
            temp = Files.createTempFile(root, ".cover-", ".tmp");
            Files.write(temp, content, StandardOpenOption.WRITE, StandardOpenOption.TRUNCATE_EXISTING);
            try {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (AtomicMoveNotSupportedException unsupported) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
            temp = null;
            // 更换格式后删除旧扩展名；失败时撤销新目标并明确报错，不能让旧图继续冒充替换结果。
            for (String extension : SUPPORTED_EXTENSIONS) {
                Path stale = root.resolve(baseId + "." + extension).normalize();
                if (!stale.equals(target)) {
                    try {
                        Files.deleteIfExists(stale);
                    } catch (IOException error) {
                        deleteQuietly(target);
                        throw error;
                    }
                }
            }
            deleteQuietly(root.resolve(baseId).normalize());
        } catch (IOException error) {
            throw new BusinessException("项目参考图保存失败，请稍后重试", error);
        } finally {
            if (temp != null) {
                deleteQuietly(temp);
            }
        }
    }

    /** 读取项目参考图；项目没有上传过或没有有效图片时返回 null，文件读取异常明确失败。 */
    public ProjectCover find(String projectId) {
        accessService.requireProjectRead(projectId);
        requireProject(projectId);
        if (!StringUtils.hasText(projectId) || !projectId.matches(FILE_ID)) return null;
        Path directory = directory();
        if (!Files.isDirectory(directory)) return null;
        try {
            Path root = directory.toRealPath();
            for (String extension : SUPPORTED_EXTENSIONS) {
                Path file = root.resolve(projectId + "." + extension).normalize();
                if (!file.startsWith(root) || !Files.isRegularFile(file) || Files.size(file) > MAX_IMAGE_BYTES) {
                    continue;
                }
                CoverFormat format = coverFormat(readHeader(file));
                if (format != null && format.extension().equals(extension)) {
                    return new ProjectCover(file, format.mediaType());
                }
            }
            return null;
        } catch (IOException error) {
            throw new BusinessException("项目参考图读取失败，请稍后重试", error);
        }
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) {
            throw new BusinessException("项目不存在");
        }
        return project;
    }

    private static Path directory() {
        return Path.of(System.getProperty("user.dir"), "uploads", "project-cover");
    }

    private static byte[] readHeader(Path file) throws IOException {
        try (InputStream input = Files.newInputStream(file)) {
            return input.readNBytes(12);
        }
    }

    private static void deleteQuietly(Path file) {
        try {
            Files.deleteIfExists(file);
        } catch (IOException ignored) {
            // Best-effort cleanup of stale or temporary files.
        }
    }

    private static CoverFormat coverFormat(byte[] content) {
        if (content.length < 12) return null;
        if ((content[0] & 0xFF) == 0x89 && (content[1] & 0xFF) == 0x50 && (content[2] & 0xFF) == 0x4E
            && (content[3] & 0xFF) == 0x47 && (content[4] & 0xFF) == 0x0D && (content[5] & 0xFF) == 0x0A
            && (content[6] & 0xFF) == 0x1A && (content[7] & 0xFF) == 0x0A) {
            return new CoverFormat("png", MediaType.IMAGE_PNG);
        }
        if ((content[0] & 0xFF) == 0xFF && (content[1] & 0xFF) == 0xD8 && (content[2] & 0xFF) == 0xFF) {
            return new CoverFormat("jpg", MediaType.IMAGE_JPEG);
        }
        return null;
    }

    private record CoverFormat(String extension, MediaType mediaType) {
    }

    public record ProjectCover(Path path, MediaType mediaType) {
    }
}
