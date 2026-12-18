package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsAttachmentProperties;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentChangeDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentSnapshotDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import com.rsdp.officeproduct.importer.office.service.RequirementDocumentParser.ParsedRequirementDocument;
import com.rsdp.officeproduct.importer.util.ContentHashes;
import com.rsdp.officeproduct.importer.util.IdGenerator;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Locale;
import java.util.Set;

@Service
@Slf4j
@RequiredArgsConstructor
public class OfficeRequirementAttachmentService {
    private static final Set<String> SUPPORTED_EXTENSIONS = Set.of("pdf", "doc", "docx");
    private static final byte[] DOC_SIGNATURE = {
        (byte) 0xD0, (byte) 0xCF, 0x11, (byte) 0xE0, (byte) 0xA1, (byte) 0xB1, 0x1A, (byte) 0xE1
    };

    private final OfficeRequirementAttachmentMapper attachmentMapper;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeProjectAccessService accessService;
    private final CurrentUserService currentUserService;
    private final PdfRequirementDocumentParser pdfParser;
    private final WordRequirementDocumentParser wordParser;
    private final RequirementAttachmentStorage storage;
    private final RequirementsAttachmentProperties properties;

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public OfficeRequirementAttachmentSnapshotDto list(String projectId) {
        accessService.requireProjectRead(projectId);
        OfficeDesignProject project = requireProject(projectId);
        List<OfficeRequirementAttachmentDto> attachments = attachmentMapper
            .selectList(new QueryWrapper<OfficeRequirementAttachment>()
                .eq("project_id", projectId).orderByAsc("created_at", "attachment_id"))
            .stream().map(OfficeRequirementAttachmentService::toDto).toList();
        return new OfficeRequirementAttachmentSnapshotDto(
            attachments, project.getRequirementsRevision(),
            DecisionRequirementTextComposer.normalizeNumbering(project.getCustomerRequirements()));
    }

    @Transactional
    public OfficeRequirementAttachmentChangeDto upload(String projectId, MultipartFile file) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        requireProjectForUpdate(projectId);
        UploadMetadata metadata = metadata(file);
        long existing = attachmentMapper.selectCount(new QueryWrapper<OfficeRequirementAttachment>()
            .eq("project_id", projectId));
        if (existing >= properties.getMaxFilesPerProject()) {
            throw new BusinessException("每个项目最多上传 " + properties.getMaxFilesPerProject() + " 个需求附件");
        }

        byte[] content = readLimited(file);
        validateSignature(metadata.extension(), content);
        String sha256 = ContentHashes.sha256Hex(content);
        ParsedRequirementDocument parsed = null;
        String parseError = null;
        try {
            parsed = parser(metadata.extension()).parse(metadata.extension(), content);
        } catch (RuntimeException error) {
            parseError = error instanceof BusinessException
                ? error.getMessage() : "无法读取需求文档，请确认文件完整且扩展名与内容一致";
        }

        String attachmentId = IdGenerator.spatialId("OPRA");
        String storageKey = null;
        try {
            storageKey = storage.save(projectId, attachmentId, metadata.extension(), content);
            removeUploadedFileAfterRollback(projectId, attachmentId, storageKey);
            OfficeRequirementAttachment attachment = new OfficeRequirementAttachment();
            attachment.setAttachmentId(attachmentId);
            attachment.setProjectId(projectId);
            attachment.setOriginalFilename(metadata.fileName());
            attachment.setFileExtension(metadata.extension());
            attachment.setMediaType(metadata.mediaType());
            attachment.setSizeBytes((long) content.length);
            attachment.setSha256(sha256);
            attachment.setStorageKey(storageKey);
            attachment.setParseStatus(parsed == null ? "FAILED" : "READY");
            attachment.setExtractedText(parsed == null ? null : parsed.text());
            attachment.setTextLength(parsed == null ? 0 : parsed.text().length());
            attachment.setParserVersion(parsed == null ? null : parsed.parserVersion());
            attachment.setParseError(parseError);
            OfficeUser user = currentUserService.currentUser();
            attachment.setUploadedBy(user == null ? null : user.getUserId());
            LocalDateTime now = LocalDateTime.now();
            attachment.setCreatedAt(now);
            attachment.setUpdatedAt(now);
            if (attachmentMapper.insert(attachment) != 1) {
                throw new BusinessException("需求附件保存失败，请稍后重试");
            }
            int revision = incrementRevision(projectId);
            return change(attachment, revision);
        } catch (RuntimeException | Error failure) {
            if (storageKey != null) deleteFileQuietly(projectId, attachmentId, storageKey);
            throw failure;
        }
    }

    /** 弹窗 AI 解析预览：只抽取文字，不落盘、不写附件表、不递增需求版本。 */
    String extractForPreview(MultipartFile file) {
        UploadMetadata metadata = metadata(file);
        byte[] content = readLimited(file);
        validateSignature(metadata.extension(), content);
        try {
            return parser(metadata.extension()).parse(metadata.extension(), content).text();
        } catch (BusinessException error) {
            throw new BusinessException("文件「" + metadata.fileName() + "」无法解析：" + error.getMessage());
        } catch (RuntimeException error) {
            throw new BusinessException("文件「" + metadata.fileName() + "」无法解析，请确认文件完整");
        }
    }

    @Transactional
    public OfficeRequirementAttachmentChangeDto delete(String projectId, String attachmentId) {        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        OfficeRequirementAttachment attachment = StringUtils.hasText(attachmentId)
            ? attachmentMapper.selectById(attachmentId) : null;
        if (attachment == null || !projectId.equals(attachment.getProjectId())) {
            throw new BusinessException("需求附件不存在");
        }
        if (attachmentMapper.deleteById(attachmentId) != 1) {
            throw new BusinessException("需求附件已被删除，请刷新后重试");
        }
        int revision = incrementRevision(projectId);
        OfficeRequirementAttachmentChangeDto result = change(attachment, revision);
        deleteFileAfterCommit(projectId, attachmentId, attachment.getStorageKey());
        return result;
    }

    private UploadMetadata metadata(MultipartFile file) {
        if (file == null || file.isEmpty()) throw new BusinessException("需求文档不能为空");
        String fileName = StringUtils.getFilename(file.getOriginalFilename());
        if (!StringUtils.hasText(fileName)) throw new BusinessException("需求文件名不能为空");
        fileName = fileName.trim();
        if (fileName.length() > 255) throw new BusinessException("需求文件名不能超过 255 字");
        int dot = fileName.lastIndexOf('.');
        String extension = dot > 0 && dot < fileName.length() - 1
            ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        if (!SUPPORTED_EXTENSIONS.contains(extension)) {
            throw new BusinessException("仅支持 PDF、DOC、DOCX 需求文档");
        }
        String mediaType = StringUtils.hasText(file.getContentType())
            ? file.getContentType() : "application/octet-stream";
        if (mediaType.length() > 128) throw new BusinessException("需求文档媒体类型无效");
        return new UploadMetadata(fileName, extension, mediaType);
    }

    private byte[] readLimited(MultipartFile file) {
        long maximum = properties.getMaxFileBytes();
        if (maximum <= 0 || maximum >= Integer.MAX_VALUE) {
            throw new IllegalStateException("需求附件大小限制配置无效");
        }
        if (file.getSize() > maximum) {
            throw new BusinessException("需求文档不能超过 " + maximum + " 字节");
        }
        byte[] content;
        try (InputStream input = file.getInputStream()) {
            content = input.readNBytes((int) maximum + 1);
        } catch (IOException error) {
            throw new BusinessException("需求文档读取失败，请重新上传", error);
        }
        if (content.length == 0) throw new BusinessException("需求文档不能为空");
        if (content.length > maximum) {
            throw new BusinessException("需求文档不能超过 " + maximum + " 字节");
        }
        return content;
    }

    private static void validateSignature(String extension, byte[] content) {
        boolean valid = switch (extension) {
            case "pdf" -> startsWith(content, new byte[] {'%', 'P', 'D', 'F', '-'});
            case "doc" -> startsWith(content, DOC_SIGNATURE);
            case "docx" -> startsWith(content, new byte[] {'P', 'K', 3, 4});
            default -> false;
        };
        if (!valid) {
            throw new BusinessException("文件扩展名与内容不一致，请上传正确的 PDF、DOC、DOCX 文档");
        }
    }

    private static boolean startsWith(byte[] content, byte[] signature) {
        if (content.length < signature.length) return false;
        for (int i = 0; i < signature.length; i++) {
            if (content[i] != signature[i]) return false;
        }
        return true;
    }

    private RequirementDocumentParser parser(String extension) {
        return "pdf".equals(extension) ? pdfParser : wordParser;
    }

    private int incrementRevision(String projectId) {
        if (projectMapper.incrementRequirementsRevision(projectId, LocalDateTime.now()) != 1) {
            throw new BusinessException("项目不存在，请刷新后重试");
        }
        Integer revision = requireProject(projectId).getRequirementsRevision();
        if (revision == null) throw new BusinessException("项目需求版本无效，请刷新后重试");
        return revision;
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) throw new BusinessException("项目不存在");
        return project;
    }

    private void requireProjectForUpdate(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId)
            ? projectMapper.selectByIdForUpdate(projectId) : null;
        if (project == null) throw new BusinessException("项目不存在");
    }

    private static OfficeRequirementAttachmentChangeDto change(OfficeRequirementAttachment attachment, int revision) {
        OfficeRequirementAttachmentChangeDto change = new OfficeRequirementAttachmentChangeDto();
        change.setAttachment(toDto(attachment));
        change.setRequirementsRevision(revision);
        return change;
    }

    private static OfficeRequirementAttachmentDto toDto(OfficeRequirementAttachment attachment) {
        OfficeRequirementAttachmentDto dto = new OfficeRequirementAttachmentDto();
        dto.setAttachmentId(attachment.getAttachmentId());
        dto.setFileName(attachment.getOriginalFilename());
        dto.setFileType(attachment.getFileExtension());
        dto.setFileSize(attachment.getSizeBytes());
        dto.setParseStatus(attachment.getParseStatus());
        dto.setParseError(attachment.getParseError());
        dto.setUploadedAt(attachment.getCreatedAt());
        return dto;
    }

    private void removeUploadedFileAfterRollback(String projectId, String attachmentId, String storageKey) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) return;
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCompletion(int status) {
                if (status != STATUS_COMMITTED) deleteFileQuietly(projectId, attachmentId, storageKey);
            }
        });
    }

    private void deleteFileAfterCommit(String projectId, String attachmentId, String storageKey) {
        if (!TransactionSynchronizationManager.isSynchronizationActive()) {
            deleteFileQuietly(projectId, attachmentId, storageKey);
            return;
        }
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override
            public void afterCommit() {
                deleteFileQuietly(projectId, attachmentId, storageKey);
            }
        });
    }

    private void deleteFileQuietly(String projectId, String attachmentId, String storageKey) {
        try {
            storage.delete(storageKey);
        } catch (RuntimeException error) {
            log.warn("需求附件物理清理失败，projectId={}, attachmentId={}: {}",
                projectId, attachmentId, error.getMessage());
        }
    }

    private record UploadMetadata(String fileName, String extension, String mediaType) {
    }
}
