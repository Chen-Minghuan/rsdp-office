package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.GenerateOfficeDecisionCardExtractRequest;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionCardExtractDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionCardSaveDto;
import com.rsdp.officeproduct.importer.office.dto.SaveOfficeDecisionCardAnswersRequest;
import com.rsdp.officeproduct.importer.office.service.OfficeDecisionCardService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;


@RestController
@RequestMapping("/api/v1/office/projects/{projectId}/requirements/decision-card")
@RequiredArgsConstructor
public class OfficeDecisionCardController {
    private final OfficeDecisionCardService decisionCardService;

    @PostMapping("/extract")
    public Result<OfficeDecisionCardExtractDto> extract(@PathVariable String projectId,
                                                        @RequestBody GenerateOfficeDecisionCardExtractRequest request) {
        if (request == null || request.getRequirementsRevision() == null) {
            throw new BusinessException("项目需求版本不能为空");
        }
        return Result.ok(decisionCardService.extractAnswers(projectId, request.getRequirementsRevision()));
    }

    @PutMapping("/answers")
    public Result<OfficeDecisionCardSaveDto> save(@PathVariable String projectId,
                                                   @RequestBody SaveOfficeDecisionCardAnswersRequest request) {
        if (request == null || request.getAnswers() == null) {
            throw new BusinessException("决策卡答案不能为空");
        }
        if (request.getRequirementsRevision() == null) {
            throw new BusinessException("项目需求版本不能为空");
        }
        return Result.ok(decisionCardService.saveAnswers(projectId, request.getRequirementsRevision(), request.getAnswers()));
    }
}
