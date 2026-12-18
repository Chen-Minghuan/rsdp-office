package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAnalysisDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import com.rsdp.officeproduct.importer.service.RequirementsSummaryClient;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.List;
import java.util.stream.Collectors;

@Service
public class OfficeRequirementPreviewService {
    private final OfficeProjectAccessService accessService;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeRequirementAttachmentMapper attachmentMapper;
    private final OfficeRequirementAttachmentService attachmentService;
    private final RequirementsSummaryClient summaryClient;
    private final ObjectMapper objectMapper;

    public OfficeRequirementPreviewService(OfficeProjectAccessService accessService,
                                           OfficeDesignProjectMapper projectMapper,
                                           OfficeRequirementAttachmentMapper attachmentMapper,
                                           OfficeRequirementAttachmentService attachmentService,
                                           RequirementsSummaryClient summaryClient,
                                           ObjectMapper objectMapper) {
        this.accessService = accessService;
        this.projectMapper = projectMapper;
        this.attachmentMapper = attachmentMapper;
        this.attachmentService = attachmentService;
        this.summaryClient = summaryClient;
        this.objectMapper = objectMapper;
    }

    public OfficeRequirementAnalysisDto analyze(String projectId, List<MultipartFile> files, List<String> attachmentIds) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) {
            throw new BusinessException("项目不存在");
        }
        List<String> sources = new ArrayList<>();
        if (attachmentIds != null) {
            for (String attachmentId : attachmentIds) {
                if (!StringUtils.hasText(attachmentId)) continue;
                OfficeRequirementAttachment attachment = attachmentMapper.selectById(attachmentId.trim());
                if (attachment == null || !projectId.equals(attachment.getProjectId())) {
                    throw new BusinessException("附件不存在或已被删除，请刷新后重试");
                }
                if (!"READY".equals(attachment.getParseStatus()) || !StringUtils.hasText(attachment.getExtractedText())) {
                    throw new BusinessException("附件「" + attachment.getOriginalFilename() + "」尚未成功解析，请删除后重新上传");
                }
                sources.add(attachment.getExtractedText());
            }
        }
        if (files != null) {
            for (MultipartFile file : files) {
                String text = attachmentService.extractForPreview(file);
                if (StringUtils.hasText(text)) sources.add(text);
            }
        }
        if (sources.isEmpty()) {
            throw new BusinessException("请先上传文件后再进行AI解析");
        }
        List<String> keyPoints = summaryClient.summarize(String.join("\n\n", sources));
        String conclusion = "";
        for (int index = 0; index < keyPoints.size(); index++) {
            if (index > 0) conclusion += "\n";
            conclusion += (index + 1) + ". " + keyPoints.get(index);
        }
        var decisionAnswers = DecisionRequirementTextComposer.parseAnswers(objectMapper, project.getDecisionAnswers());
        OfficeRequirementAnalysisDto response = new OfficeRequirementAnalysisDto();
        response.setConclusion(DecisionRequirementTextComposer.combineWithDecisionAnswers(
            project.getCustomerRequirements(), conclusion, decisionAnswers));
        return response;
    }
}
