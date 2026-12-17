package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionCardExtractDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionCardSaveDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionProjectStatsDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeCanvas;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.ConcurrentHashMap;

@Slf4j
@Service
@RequiredArgsConstructor
public class OfficeDecisionCardService {
    static final String PROMPT_VERSION = "decision-card-v1";
    private static final String STALE_REQUIREMENTS = "项目需求已更新，请关闭问答卡并刷新后重新打开";

    private final OfficeDesignProjectMapper projectMapper;
    private final OfficeRequirementAttachmentMapper attachmentMapper;
    private final OfficeDesignFloorMapper floorMapper;
    private final OfficeCanvasMapper canvasMapper;
    private final OfficeProjectAccessService accessService;
    private final RequirementsDecisionCardClient decisionClient;
    private final RequirementsSummaryProperties properties;
    private final ObjectMapper objectMapper;

    private final ConcurrentHashMap<String, Map<String, OfficeDecisionAnswerDto>> extractionCache = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, CompletableFuture<Map<String, OfficeDecisionAnswerDto>>> inFlight = new ConcurrentHashMap<>();

    /** 从当前项目需求提取预填结果，并优先使用用户已确认的答案。 */
    public OfficeDecisionCardExtractDto extractAnswers(String projectId, int requirementsRevision) {
        accessService.requireMember(projectId);
        OfficeDesignProject project = requireProject(projectId);
        if (!Integer.valueOf(requirementsRevision).equals(project.getRequirementsRevision())) {
            throw new BusinessException("项目需求已修改，请刷新后重新进入");
        }
        List<OfficeRequirementAttachment> attachments = attachmentMapper.selectList(
            new QueryWrapper<OfficeRequirementAttachment>().eq("project_id", projectId)
                .orderByAsc("created_at", "attachment_id"));
        String sourceText = RequirementSourceComposer.compose(project.getCustomerRequirements(), attachments);

        Map<String, OfficeDecisionAnswerDto> extracted = Map.of();
        boolean cacheHit = false;
        if (StringUtils.hasText(sourceText)) {
            String key = cacheKey(projectId, requirementsRevision);
            Map<String, OfficeDecisionAnswerDto> cached = extractionCache.get(key);
            if (cached != null) {
                extracted = cached;
                cacheHit = true;
            } else {
                CompletableFuture<Map<String, OfficeDecisionAnswerDto>> task = new CompletableFuture<>();
                CompletableFuture<Map<String, OfficeDecisionAnswerDto>> existing = inFlight.putIfAbsent(key, task);
                if (existing != null) {
                    extracted = await(existing);
                    cacheHit = true;
                } else {
                    try {
                        Map<String, OfficeDecisionAnswerDto> generated = decisionClient.extract(sourceText);
                        if (generated == null) generated = Map.of();
                        LinkedHashMap<String, OfficeDecisionAnswerDto> normalized = new LinkedHashMap<>();
                        for (Map.Entry<String, OfficeDecisionAnswerDto> entry : generated.entrySet()) {
                            if (!DecisionCardAnswerValidator.isCategory(entry.getKey()) || entry.getValue() == null
                                || entry.getValue().getValue() == null) continue;
                            try {
                                Map<String, Object> value = DecisionCardAnswerValidator.normalize(entry.getKey(), entry.getValue().getValue());
                                if (DecisionCardAnswerValidator.isUnresolvedExtraction(entry.getKey(), value)) continue;
                                if ("redlines".equals(entry.getKey()) && Boolean.TRUE.equals(value.get("noneExplicit"))
                                    && !DecisionCardAnswerValidator.hasExplicitNoRestrictionStatement(sourceText)) continue;
                                OfficeDecisionAnswerDto answer = new OfficeDecisionAnswerDto();
                                answer.setValue(value);
                                answer.setSource("ai");
                                normalized.put(entry.getKey(), answer);
                            } catch (BusinessException invalidCategory) {
                                log.warn("项目需求决策卡题目 {} 的识别结果无效，按未匹配处理: {}", entry.getKey(), invalidCategory.getMessage());
                            }
                        }
                        Map<String, OfficeDecisionAnswerDto> result = Map.copyOf(normalized);
                        extractionCache.entrySet().removeIf(item -> item.getKey().startsWith(projectId + ':' + requirementsRevision + ':'));
                        extractionCache.put(key, result);
                        task.complete(result);
                        extracted = result;
                    } catch (Throwable failure) {
                        task.completeExceptionally(failure);
                        throw failure;
                    } finally {
                        inFlight.remove(key, task);
                    }
                }
            }
        }

        Map<String, OfficeDecisionAnswerDto> merged = new LinkedHashMap<>();
        for (Map.Entry<String, OfficeDecisionAnswerDto> entry : extracted.entrySet()) {
            merged.put(entry.getKey(), copyAnswer(entry.getValue()));
        }
        // 用户上次明确确认/修改过的答案优先于当前项目需求的分析结果。
        Map<String, OfficeDecisionAnswerDto> savedConfirmed = readSavedConfirmed(project);
        for (Map.Entry<String, OfficeDecisionAnswerDto> entry : savedConfirmed.entrySet()) {
            merged.put(entry.getKey(), copyAnswer(entry.getValue()));
        }
        applyDefaultConflictResolution(merged);

        OfficeDecisionCardExtractDto response = new OfficeDecisionCardExtractDto();
        response.setSourceRevision(requirementsRevision);
        response.setCacheHit(cacheHit);
        response.setRequirementsEmpty(!StringUtils.hasText(sourceText));
        response.setAnswers(merged);
        response.setStats(computeStats(projectId));
        return response;
    }

    /** 保存本次答题卡最终答案；只更新用户选过/已预填的题，并同步更新项目需求文本。 */
    @Transactional
    public OfficeDecisionCardSaveDto saveAnswers(String projectId, int requirementsRevision,
                                                Map<String, OfficeDecisionAnswerDto> incoming) {
        accessService.requirePermission(projectId, OfficeProjectPermission.EDIT);
        LinkedHashMap<String, OfficeDecisionAnswerDto> normalized = new LinkedHashMap<>();
        if (incoming != null) {
            for (Map.Entry<String, OfficeDecisionAnswerDto> entry : incoming.entrySet()) {
                String category = entry.getKey();
                if (!DecisionCardAnswerValidator.isCategory(category)) {
                    throw new BusinessException("未知的决策卡题目：" + category);
                }
                OfficeDecisionAnswerDto input = entry.getValue();
                if (input == null || input.getValue() == null) {
                    throw new BusinessException("决策卡答案内容不能为空");
                }
                if (!DecisionCardAnswerValidator.isValidSource(input.getSource())) {
                    throw new BusinessException("决策卡答案来源无效");
                }
                OfficeDecisionAnswerDto answer = new OfficeDecisionAnswerDto();
                answer.setValue(DecisionCardAnswerValidator.normalize(category, input.getValue()));
                answer.setSource(input.getSource());
                normalized.put(category, answer);
            }
        }
        OfficeDesignProject project = projectMapper.selectByIdForUpdate(projectId);
        if (project == null) throw new BusinessException("项目不存在");
        if (!Integer.valueOf(requirementsRevision).equals(project.getRequirementsRevision())) {
            throw new BusinessException(409, STALE_REQUIREMENTS);
        }
        var previous = readSavedAnswers(project);
        var finalAnswers = new LinkedHashMap<>(previous);
        var confirmedChanges = new LinkedHashMap<String, OfficeDecisionAnswerDto>();
        for (Map.Entry<String, OfficeDecisionAnswerDto> entry : normalized.entrySet()) {
            String category = entry.getKey();
            OfficeDecisionAnswerDto before = previous.get(category);
            OfficeDecisionAnswerDto answer = entry.getValue();
            if ("confirmed".equals(answer.getSource())) {
                finalAnswers.put(category, answer);
                if (!answer.equals(before)) confirmedChanges.put(category, answer);
            } else if (before == null || !"confirmed".equals(before.getSource())) {
                finalAnswers.put(category, answer);
            }
        }
        if (!normalized.isEmpty()) applyDefaultConflictResolution(finalAnswers);
        String existingRequirements = project.getCustomerRequirements() == null ? "" : project.getCustomerRequirements();
        String mergedRequirements = DecisionRequirementTextComposer.merge(existingRequirements, previous, confirmedChanges);
        int revision = requirementsRevision;
        if (!finalAnswers.equals(previous) || !mergedRequirements.equals(existingRequirements)) {
            try {
                int updated = projectMapper.saveDecisionAnswers(projectId, requirementsRevision,
                    objectMapper.writeValueAsString(finalAnswers), mergedRequirements, LocalDateTime.now());
                if (updated != 1) throw new BusinessException(409, STALE_REQUIREMENTS);
            } catch (JsonProcessingException e) {
                throw new BusinessException("决策卡答案保存失败", e);
            }
            revision++;
        }
        OfficeDecisionCardSaveDto response = new OfficeDecisionCardSaveDto();
        response.setAnswers(finalAnswers);
        response.setCustomerRequirements(mergedRequirements);
        response.setRequirementsRevision(revision);
        return response;
    }

    private LinkedHashMap<String, OfficeDecisionAnswerDto> readSavedConfirmed(OfficeDesignProject project) {
        var result = readSavedAnswers(project);
        result.values().removeIf(answer -> !"confirmed".equals(answer.getSource()));
        return result;
    }

    private LinkedHashMap<String, OfficeDecisionAnswerDto> readSavedAnswers(OfficeDesignProject project) {
        LinkedHashMap<String, OfficeDecisionAnswerDto> result = new LinkedHashMap<>();
        if (!StringUtils.hasText(project.getDecisionAnswers())) return result;
        try {
            Map<String, OfficeDecisionAnswerDto> parsed = objectMapper.readValue(project.getDecisionAnswers(),
                new TypeReference<LinkedHashMap<String, OfficeDecisionAnswerDto>>() {});
            if (parsed != null) {
                for (Map.Entry<String, OfficeDecisionAnswerDto> entry : parsed.entrySet()) {
                    if (!DecisionCardAnswerValidator.isCategory(entry.getKey())) continue;
                    OfficeDecisionAnswerDto answer = entry.getValue();
                    if (answer == null || answer.getValue() == null || !DecisionCardAnswerValidator.isValidSource(answer.getSource())) continue;
                    result.put(entry.getKey(), answer);
                }
            }
        } catch (Exception e) {
            log.warn("项目决策卡答案解析失败，按空处理: {}", e.getMessage());
        }
        return result;
    }

    private void applyDefaultConflictResolution(Map<String, OfficeDecisionAnswerDto> answers) {
        OfficeDecisionAnswerDto quality = answers.get("quality");
        OfficeDecisionAnswerDto budget = answers.get("budget");
        if (quality == null || budget == null || quality.getValue() == null || budget.getValue() == null) return;
        if (!"ALL_HIGH".equals(quality.getValue().get("mode"))) return;
        if (!"LE_500".equals(String.valueOf(budget.getValue().get("tier")))) return;
        if (budget.getValue().get("conflictResolution") == null) {
            LinkedHashMap<String, Object> value = new LinkedHashMap<>(budget.getValue());
            value.put("conflictResolution", "CAP_BUDGET");
            OfficeDecisionAnswerDto adjusted = new OfficeDecisionAnswerDto();
            adjusted.setValue(value);
            adjusted.setSource(budget.getSource());
            answers.put("budget", adjusted);
        }
    }

    private OfficeDecisionAnswerDto copyAnswer(OfficeDecisionAnswerDto source) {
        OfficeDecisionAnswerDto copy = new OfficeDecisionAnswerDto();
        copy.setValue(source.getValue() == null ? null : new LinkedHashMap<>(source.getValue()));
        copy.setSource(source.getSource());
        return copy;
    }

    private OfficeDesignProject requireProject(String projectId) {
        OfficeDesignProject project = StringUtils.hasText(projectId) ? projectMapper.selectById(projectId) : null;
        if (project == null) throw new BusinessException("项目不存在");
        return project;
    }

    private String cacheKey(String projectId, int requirementsRevision) {
        return projectId + ':' + requirementsRevision + ':' + PROMPT_VERSION + ':' + properties.getModel();
    }

    private Map<String, OfficeDecisionAnswerDto> await(CompletableFuture<Map<String, OfficeDecisionAnswerDto>> task) {
        try {
            return task.join();
        } catch (CompletionException e) {
            if (e.getCause() instanceof BusinessException businessException) throw businessException;
            throw e;
        }
    }

    private OfficeDecisionProjectStatsDto computeStats(String projectId) {
        OfficeDecisionProjectStatsDto stats = new OfficeDecisionProjectStatsDto();
        List<OfficeDesignFloor> floors = floorMapper.selectList(
            new QueryWrapper<OfficeDesignFloor>().eq("project_id", projectId).orderByAsc("sort_order"));
        stats.setFloorCount(floors == null ? 0 : floors.size());
        if (floors == null || floors.isEmpty()) {
            stats.setSpaceCount(0);
            stats.setAreaSqm(null);
            return stats;
        }
        List<String> floorIds = floors.stream().map(OfficeDesignFloor::getFloorId).toList();
        List<OfficeCanvas> canvases = canvasMapper.selectLatestByFloorIds(floorIds);
        Map<String, String> objectsByFloor = new LinkedHashMap<>();
        if (canvases != null) {
            for (OfficeCanvas canvas : canvases) {
                if (canvas != null && canvas.getProjectId() != null) {
                    objectsByFloor.put(canvas.getProjectId(), canvas.getObjectsJson());
                }
            }
        }
        int spaceCount = 0;
        boolean anyZone = false;
        boolean areaInvalid = false;
        double areaMm2 = 0;
        for (String objectsJson : objectsByFloor.values()) {
            if (!StringUtils.hasText(objectsJson)) continue;
            try {
                JsonNode objects = objectMapper.readTree(objectsJson);
                if (objects == null || !objects.isArray()) continue;
                for (JsonNode item : objects) {
                    if (!"zone".equals(item.path("kind").asText())) continue;
                    spaceCount++;
                    anyZone = true;
                    if (!"mm".equals(item.path("reviewUnit").asText())) {
                        areaInvalid = true;
                        continue;
                    }
                    Double zoneArea = polygonAreaMm2(item.path("polygon"));
                    if (zoneArea == null) areaInvalid = true;
                    else areaMm2 += zoneArea;
                }
            } catch (Exception e) {
                log.warn("决策卡统计画布解析失败，按 0 计: {}", e.getMessage());
            }
        }
        stats.setSpaceCount(spaceCount);
        if (!anyZone || areaInvalid || areaMm2 <= 0) {
            stats.setAreaSqm(null);
        } else {
            stats.setAreaSqm(Math.round(areaMm2 / 10_000d) / 100d);
        }
        return stats;
    }

    private Double polygonAreaMm2(JsonNode polygon) {
        if (polygon == null || !polygon.isArray() || polygon.size() < 3) return null;
        List<double[]> points = new ArrayList<>();
        for (JsonNode point : polygon) {
            if (!point.isArray() || point.size() < 2) return null;
            double x = point.path(0).asDouble(Double.NaN);
            double y = point.path(1).asDouble(Double.NaN);
            if (!Double.isFinite(x) || !Double.isFinite(y)) return null;
            points.add(new double[]{x, y});
        }
        double sum = 0;
        for (int i = 0; i < points.size(); i++) {
            double[] a = points.get(i);
            double[] b = points.get((i + 1) % points.size());
            sum += a[0] * b[1] - b[0] * a[1];
        }
        double area = Math.abs(sum) / 2;
        return area > 0 ? area : null;
    }
}
