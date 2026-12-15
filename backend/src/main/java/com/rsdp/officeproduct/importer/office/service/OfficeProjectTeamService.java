package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProjectDto.Team;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectTeamMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectTeamMapper.Assignment;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectTeamMapper.Employee;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.util.Collection;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

/** 参与项目成员事务。指派时快照在用员工，后续不从小组关系推导项目权限。 */
@Service
@RequiredArgsConstructor
public class OfficeProjectTeamService {
    private final OfficeProjectTeamMapper mapper;
    private final OfficeAuditService audit;

    record Change(Set<String> added, Set<String> removed, List<String> employees) {
        static final Change NONE = new Change(Set.of(), Set.of(), List.of());

        List<String> includeEmployees(String leaderId, List<String> individuals) {
            if (employees.isEmpty()) return individuals;
            var ids = new LinkedHashSet<>(individuals);
            ids.addAll(employees);
            ids.remove(leaderId);
            return List.copyOf(ids);
        }
    }

    Map<String, List<Team>> teamsByProject(Collection<String> projectIds) {
        if (projectIds.isEmpty()) return Map.of();
        return mapper.assignments(projectIds).stream().collect(Collectors.groupingBy(Assignment::projectId,
            Collectors.mapping(row -> new Team(row.teamId(), row.name()), Collectors.toList())));
    }

    /** 已有项目在成员锁内调用。先锁定小组，再检查名单版本，避免与换组长或解散交错。 */
    Change prepare(String workspaceId, String projectId, List<String> selectedIds,
                   List<String> originalIds, Map<String, Integer> versions) {
        if (!StringUtils.hasText(workspaceId)) throw new AccessDeniedException("仅经销商项目可指派小组");
        Set<String> selected = ids(selectedIds);
        Set<String> original = projectId == null ? Set.of() : ids(originalIds);
        Set<String> involved = new LinkedHashSet<>(selected);
        involved.addAll(original);
        var teams = involved.isEmpty() ? List.<OfficeProjectTeamMapper.TeamVersion>of()
            : mapper.lockTeams(workspaceId, involved);
        if (projectId != null) {
            Set<String> stored = mapper.assignments(List.of(projectId)).stream()
                .map(Assignment::teamId).collect(Collectors.toSet());
            if (!stored.equals(original)) throw new BusinessException(409, "项目指派的小组已变更，请刷新后重试");
        }
        if (teams.size() != involved.size()) throw new BusinessException("所选小组不存在或不属于本经销区");
        Set<String> added = new LinkedHashSet<>(selected);
        added.removeAll(original);
        Set<String> removed = new LinkedHashSet<>(original);
        removed.removeAll(selected);
        for (var team : teams) {
            if (added.contains(team.teamId()) && (versions == null || !team.version().equals(versions.get(team.teamId())))) {
                throw new BusinessException(409, "小组名单已变更，请刷新后重新选择");
            }
        }
        if (added.isEmpty()) return new Change(added, removed, List.of());
        List<Employee> employees = mapper.activeEmployees(workspaceId, added);
        if (employees.stream().map(Employee::teamId).distinct().count() != added.size()) {
            throw new BusinessException("所选小组中有小组没有在用员工，请调整后再指派");
        }
        return new Change(added, removed, employees.stream().map(Employee::userId).distinct().toList());
    }

    void apply(OfficeDesignProject project, Change change, String actor) {
        if (change.added().isEmpty() && change.removed().isEmpty()) return;
        String id = project.getProjectId();
        if (!change.removed().isEmpty()) mapper.remove(id, change.removed());
        if (!change.added().isEmpty()) mapper.add(project.getWorkspaceId(), id, change.added(), actor);
        audit.record("PROJECT_TEAMS_UPDATED", "PROJECT", id, "added=" + change.added() + "; removed=" + change.removed());
    }

    private Set<String> ids(List<String> values) {
        if (values == null || values.stream().anyMatch(id -> !StringUtils.hasText(id))) {
            throw new BusinessException("请提供完整的小组名单");
        }
        var ids = new LinkedHashSet<>(values);
        if (ids.size() != values.size()) throw new BusinessException("小组不能重复选择");
        return ids;
    }
}
