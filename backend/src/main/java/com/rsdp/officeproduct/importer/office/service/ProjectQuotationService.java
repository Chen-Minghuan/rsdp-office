package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.ConfirmProjectQuotationRequest;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationLatestDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationMatchDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationPreviewDto;
import com.rsdp.officeproduct.importer.office.dto.ProjectQuotationRecordDto;
import com.rsdp.officeproduct.importer.office.dto.QuotationFeeDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotation;
import com.rsdp.officeproduct.importer.office.entity.OfficeQuotationLine;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeQuotationLineMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeQuotationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** 项目报价的权限、流程和确认事务入口。 */
@Service
@RequiredArgsConstructor
public class ProjectQuotationService {

    private final OfficeProjectAccessService accessService;
    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeQuotationMapper quotationMapper;
    private final OfficeQuotationLineMapper quotationLineMapper;
    private final OfficeAuditService auditService;
    private final ProjectQuotationPreviewBuilder previewBuilder;
    private final ProjectQuotationDraftBuilder draftBuilder;
    private final QuotationRecordAssembler recordAssembler;
    private final OfficeProposalConfirmationService proposalConfirmations;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeWorkspaceLockMapper floorLocks;
    private final OfficeCatalogLinks links;

    @Transactional
    public ProjectQuotationPreviewDto preview(String projectId, String mode, BigDecimal value) {
        OfficeDesignProject project = requireProjectAccess(projectId);
        // 与画布/清单编辑使用相同的事务锁，试算明细与其确认 ID 来自同一状态。
        lockProjectFloors(projectId);
        var preview = previewBuilder.build(project, mode, value);
        Map<String, String> sources = new LinkedHashMap<>();
        for (var floor : preview.getFloors()) {
            var status = proposalConfirmations.latest(floor.getFloorId());
            if (status != null && status.current()) sources.put(floor.getFloorId(), status.confirmationId());
        }
        preview.setProposalConfirmationIds(sources);
        return preview;
    }

    /** 确认报价后保留历史版本，并在同一事务内更新当前版本和审计。 */
    @Transactional
    public ProjectQuotationRecordDto confirm(String projectId, ConfirmProjectQuotationRequest request) {
        OfficeDesignProject project = requireProjectAccess(projectId);
        lockProjectFloors(projectId);
        ProjectQuotationDraftBuilder.Draft draft = draftBuilder.buildForConfirmation(project, request);
        requireAvailablePrices(draft);
        Map<String, String> sources = requireConfirmedSchemes(draft, request);
        OfficeQuotation quotation = draft.quotation();
        quotation.setFeesJson(recordAssembler.writeFees(draft.fees()));
        quotation.setProposalConfirmationsJson(recordAssembler.writeProposalSources(sources));

        // 锁定项目后再分配版本，首次确认也能串行写入。
        if (projectMapper.selectOne(new QueryWrapper<OfficeDesignProject>().select("project_id")
                .eq("project_id", projectId).last("FOR UPDATE")) == null) {
            throw new BusinessException("项目不存在");
        }
        // 内容与最近一次确认完全一致时直接返回已有版本，避免重复生成 revision。
        Existing existing = findMatchingExisting(projectId, draft, sources);
        if (existing != null) {
            return assembleConfirmedResponse(existing.quotation(), existing.rows(), existing.fees());
        }
        OfficeQuotation previous = findLatest(projectId, false);
        int revision = previous == null || previous.getRevision() == null ? 1 : previous.getRevision() + 1;
        String quotationId = "QT-" + UUID.randomUUID().toString().replace("-", "");
        quotation.setQuotationId(quotationId);
        quotation.setRevision(revision);
        quotation.setStatus("CONFIRMED");
        quotation.setCreatedBy(accessService.currentUserId());
        quotation.setCreatedAt(LocalDateTime.now());

        OfficeQuotation superseded = new OfficeQuotation();
        superseded.setStatus("SUPERSEDED");
        superseded.setSupersededAt(LocalDateTime.now());
        quotationMapper.update(superseded, new QueryWrapper<OfficeQuotation>()
            .eq("project_id", projectId).eq("status", "CONFIRMED"));

        quotationMapper.insert(quotation);
        for (OfficeQuotationLine row : draft.rows()) {
            row.setQuotationId(quotationId);
            quotationLineMapper.insert(row);
        }
        ProjectQuotationRecordDto record = assembleConfirmedResponse(quotation, draft.rows(), draft.fees());
        auditService.record("QUOTATION_CONFIRMED", "PROJECT", projectId,
            "quotationId=" + quotationId + "; revision=" + revision + "; total=" + quotation.getTotalAmount()
                + "; lines=" + record.getLineCount() + "; missing=" + record.getMissingPriceLines());
        return record;
    }

    /** 导出前的试算，与确认共用重算逻辑。 */
    public ProjectQuotationRecordDto previewConfirmation(String projectId, ConfirmProjectQuotationRequest request) {
        ProjectQuotationDraftBuilder.Draft draft = draftBuilder.build(requireProjectAccess(projectId), request);
        return recordAssembler.assemble(draft.quotation(), draft.rows(), draft.fees());
    }

    /** 核对当前草稿是否已与最近一次 CONFIRMED 报价完全一致（含方案来源）；只读，不落库。 */
    @Transactional(readOnly = true)
    public ProjectQuotationMatchDto confirmedMatch(String projectId, ConfirmProjectQuotationRequest request) {
        OfficeDesignProject project = requireProjectAccess(projectId);
        ProjectQuotationDraftBuilder.Draft draft = draftBuilder.build(project, request);
        ProjectQuotationMatchDto match = new ProjectQuotationMatchDto();
        Map<String, String> sources;
        try {
            sources = requireConfirmedSchemes(draft, request);
        } catch (BusinessException invalidProposal) {
            match.setProposalError(invalidProposal.getMessage());
            return match;
        }
        Existing existing;
        try {
            existing = findMatchingExisting(projectId, draft, sources);
        } catch (RuntimeException unreadableRecord) {
            // 弹窗只读核对失败按未匹配处理；正式确认仍保留数据库异常并回滚。
            existing = null;
        }
        if (existing != null) {
            match.setMatched(true);
            match.setQuotationId(existing.quotation().getQuotationId());
            match.setRevision(existing.quotation().getRevision());
            match.setCreatedAt(existing.quotation().getCreatedAt());
        }
        return match;
    }

    /** 查找与草稿完全一致的最近 CONFIRMED 报价；可见快照和方案确认来源都必须匹配。 */
    private Existing findMatchingExisting(String projectId,
                                          ProjectQuotationDraftBuilder.Draft draft,
                                          Map<String, String> sources) {
        try {
            OfficeQuotation confirmed = findLatest(projectId, true);
            if (confirmed == null) {
                return null;
            }
            List<OfficeQuotationLine> rows = quotationLineMapper.findByQuotationId(confirmed.getQuotationId());
            List<QuotationFeeDto> fees = StringUtils.hasText(confirmed.getFeesJson())
                ? recordAssembler.readFees(confirmed.getFeesJson())
                : List.of();
            if (!ProjectQuotationMatcher.matches(draft, confirmed, rows, fees)) {
                return null;
            }
            if (!ProjectQuotationMatcher.sameSources(
                    sources, recordAssembler.readProposalSources(confirmed.getProposalConfirmationsJson()))) {
                return null;
            }
            return new Existing(confirmed, rows, fees);
        } catch (BusinessException unreadableSnapshot) {
            // 历史 JSON 损坏时按未匹配处理，不阻塞下一次正常确认。
            return null;
        }
    }

    private record Existing(OfficeQuotation quotation,
                            List<OfficeQuotationLine> rows,
                            List<QuotationFeeDto> fees) {
    }

    @Transactional(readOnly = true)
    public ProjectQuotationRecordDto draftForExport(String projectId, ConfirmProjectQuotationRequest request) {
        ProjectQuotationDraftBuilder.Draft draft = draftBuilder.build(requireProjectAccess(projectId), request);
        requireAvailablePrices(draft);
        var record = recordAssembler.assemble(draft.quotation(), draft.rows(), draft.fees());
        if (links.usesOfficePrices()) hideCostBasis(record);
        return record;
    }

    private void requireAvailablePrices(ProjectQuotationDraftBuilder.Draft draft) {
        for (OfficeQuotationLine row : draft.rows()) {
            if (row.getIssue() != null) {
                throw new BusinessException(row.getProductName() + "：" + row.getIssue());
            }
        }
    }

    public ProjectQuotationRecordDto latest(String projectId) {
        return latest(projectId, true);
    }

    private ProjectQuotationRecordDto latest(String projectId, boolean includeProfit) {
        accessService.requirePermission(projectId, OfficeProjectPermission.QUOTE_READ);
        OfficeQuotation quotation = findLatest(projectId, true);
        if (quotation == null) {
            return null;
        }
        List<OfficeQuotationLine> rows = quotationLineMapper.findByQuotationId(quotation.getQuotationId());
        ProjectQuotationRecordDto record = visibleRecord(projectId, quotation, rows);
        if (includeProfit && accessService.canViewQuotationProfit(projectId)) {
            record.setGoodsGrossProfit(goodsGrossProfit(rows));
        }
        return record;
    }

    private BigDecimal goodsGrossProfit(List<OfficeQuotationLine> rows) {
        if (rows.isEmpty()) return null;
        BigDecimal profit = BigDecimal.ZERO;
        for (OfficeQuotationLine row : rows) {
            if (row.getFactoryPrice() == null || row.getUnitPrice() == null) return null;
            profit = profit.add(row.getUnitPrice().subtract(row.getFactoryPrice())
                .multiply(BigDecimal.valueOf(row.getQty())));
        }
        return QuotationPricing.money(profit);
    }

    /** 最新报价和按历史 ID 导出的报价采用相同的成本与系数可见规则。 */
    private ProjectQuotationRecordDto visibleRecord(String projectId, OfficeQuotation quotation, List<OfficeQuotationLine> rows) {
        ProjectQuotationRecordDto record = recordAssembler.assemble(quotation, rows, recordAssembler.readFees(quotation.getFeesJson()));
        if (links.usesOfficePrices()) {
            hideCostBasis(record);
        } else if (!accessService.can(projectId, OfficeProjectPermission.MARGIN_READ)) {
            hideCostBasis(record);
            record.getLines().forEach(line -> {
                line.setIssue(null);
            });
            record.setMissingPriceLines(null);
        } else if (record.getLines().stream().anyMatch(line -> line.getFactoryPrice() != null)) {
            try {
                var hidden = links.hiddenRspuIds();
                record.getLines().stream().filter(line -> line.getRspuId() != null && hidden.contains(line.getRspuId()))
                    .forEach(line -> line.setFactoryPrice(null));
            } catch (BusinessException unavailable) {
                record.getLines().forEach(line -> line.setFactoryPrice(null));
            }
        }
        return record;
    }

    private ProjectQuotationRecordDto assembleConfirmedResponse(OfficeQuotation quotation,
                                                                 List<OfficeQuotationLine> rows,
                                                                 List<QuotationFeeDto> fees) {
        ProjectQuotationRecordDto record = recordAssembler.assemble(quotation, rows, fees);
        if (links.usesOfficePrices()) hideCostBasis(record);
        return record;
    }

    private void hideCostBasis(ProjectQuotationRecordDto record) {
        record.setPricingMode(null);
        record.setPricingValue(null);
        record.getLines().forEach(line -> line.setFactoryPrice(null));
    }

    /** 最近一条报价记录（任意状态）的时间信息；没有报价记录时返回 null。 */
    public ProjectQuotationLatestDto latestAny(String projectId) {
        accessService.requirePermission(projectId, OfficeProjectPermission.QUOTE_READ);
        OfficeQuotation quotation = findLatest(projectId, false);
        if (quotation == null) {
            return null;
        }
        ProjectQuotationLatestDto latest = new ProjectQuotationLatestDto();
        latest.setQuotationId(quotation.getQuotationId());
        latest.setStatus(quotation.getStatus());
        latest.setRevision(quotation.getRevision());
        latest.setCreatedAt(quotation.getCreatedAt());
        return latest;
    }

    public ProjectQuotationRecordDto latestForExport(String projectId) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EXPORT_QUOTE);
        ProjectQuotationRecordDto record = latest(projectId, false);
        if (record == null) throw new BusinessException("项目暂无已确认报价");
        return record;
    }

    /**
     * 按报价 ID 导出已保存的快照：只读落库数据，不实时重算、不做价格核对，
     * 确认成功后商品调价或下架也能导出当时的报价内容；SUPERSEDED 历史版本同样可导出。
     */
    @Transactional(readOnly = true)
    public ProjectQuotationRecordDto forExportById(String projectId, String quotationId) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EXPORT_QUOTE);
        OfficeQuotation quotation = quotationMapper.selectById(quotationId);
        if (quotation == null || !projectId.equals(quotation.getProjectId())) {
            throw new BusinessException("报价记录不存在");
        }
        List<OfficeQuotationLine> rows = quotationLineMapper.findByQuotationId(quotationId);
        return visibleRecord(projectId, quotation, rows);
    }

    /** 报价行涉及的每个楼层都必须持有当前有效的方案确认快照；缺失或已失效即拒绝确认报价。预览/试算不调用此门禁。 */
    private Map<String, String> requireConfirmedSchemes(ProjectQuotationDraftBuilder.Draft draft, ConfirmProjectQuotationRequest request) {
        Map<String, String> floors = new LinkedHashMap<>();
        for (OfficeQuotationLine row : draft.rows()) {
            floors.putIfAbsent(row.getFloorId(), row.getFloorName());
        }
        List<String> unconfirmed = new ArrayList<>();
        Map<String, String> sources = new LinkedHashMap<>();
        for (Map.Entry<String, String> floor : floors.entrySet()) {
            OfficeProposalConfirmationService.Status status = proposalConfirmations.latest(floor.getKey());
            if (status == null || !status.current()) {
                unconfirmed.add(floor.getValue());
            } else if (request.getProposalConfirmationIds() == null
                    || !status.confirmationId().equals(request.getProposalConfirmationIds().get(floor.getKey()))) {
                throw new BusinessException("楼层「" + floor.getValue() + "」的方案已变化，请重新试算后确认报价");
            } else {
                sources.put(floor.getKey(), status.confirmationId());
            }
        }
        if (!unconfirmed.isEmpty()) {
            throw new BusinessException("楼层「" + String.join("、", unconfirmed)
                + "」的方案尚未确认或已失效，请先在全案清单页确认当前方案后再确认报价");
        }
        return sources;
    }

    private void lockProjectFloors(String projectId) {
        floorMapper.selectList(new QueryWrapper<OfficeDesignFloor>().eq("project_id", projectId)).stream()
            .map(OfficeDesignFloor::getFloorId).distinct().sorted().forEach(floorLocks::lockWorkspace);
    }

    private OfficeQuotation findLatest(String projectId, boolean confirmedOnly) {
        return quotationMapper.selectOne(new QueryWrapper<OfficeQuotation>()
            .eq("project_id", projectId).eq(confirmedOnly, "status", "CONFIRMED").orderByDesc("revision").last("limit 1"));
    }

    private OfficeDesignProject requireProjectAccess(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) {
            throw new BusinessException("项目不存在");
        }
        accessService.requireWorkspaceOwner(projectId);
        return project;
    }
}
