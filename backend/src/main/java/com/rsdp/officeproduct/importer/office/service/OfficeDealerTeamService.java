package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerTeamDto;
import com.rsdp.officeproduct.importer.office.dto.SaveDealerTeamRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerTeamMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerTeamMapper.TeamRow;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.util.StringUtils;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.UUID;
import java.util.stream.Collectors;

/** 组织小组只维护经销区花名册。组长由主号指定，不授予项目权限。 */
@Service
@RequiredArgsConstructor
public class OfficeDealerTeamService {
    private final CurrentUserService currentUser;
    private final OfficeWorkspaceMapper workspaces;
    private final OfficeDealerTeamMapper teams;
    private final OfficeAuditService audit;

    @Transactional(readOnly = true)
    public List<OfficeDealerTeamDto> list() {
        OfficeUser actor = requireActor(false);
        String viewer = "USER".equals(actor.getRole()) ? actor.getUserId() : null;
        return teams.listRows(actor.getWorkspaceId(), null, viewer).stream()
            .collect(Collectors.groupingBy(TeamRow::teamId, LinkedHashMap::new, Collectors.toList()))
            .values().stream().map(this::toDto).toList();
    }

    @Transactional
    public OfficeDealerTeamDto create(SaveDealerTeamRequest request) {
        String workspaceId = requireActor(true).getWorkspaceId();
        SaveDealerTeamRequest input = validate(workspaceId, request);
        String teamId = "TEAM-" + UUID.randomUUID().toString().replace("-", "");
        try {
            teams.insertTeam(workspaceId, teamId, input.name(), input.leaderUserId());
        } catch (DuplicateKeyException duplicate) {
            throw new BusinessException(409, "本经销区已有同名小组");
        }
        teams.addMembers(workspaceId, teamId, input.memberUserIds());
        OfficeDealerTeamDto created = team(workspaceId, teamId);
        audit.record("TEAM_CREATED", "TEAM", teamId, "workspace=" + workspaceId + "; " + describe(created));
        return created;
    }

    @Transactional
    public OfficeDealerTeamDto update(String teamId, SaveDealerTeamRequest request) {
        String workspaceId = requireActor(true).getWorkspaceId();
        OfficeDealerTeamDto previous = lockTeam(workspaceId, teamId, request == null ? null : request.version());
        SaveDealerTeamRequest input = validate(workspaceId, request);
        try {
            if (teams.updateTeam(workspaceId, teamId, input.name(), input.leaderUserId(), previous.version()) != 1) {
                throw staleTeam();
            }
        } catch (DuplicateKeyException duplicate) {
            throw new BusinessException(409, "本经销区已有同名小组");
        }
        // 先补入新组员再移出旧组员，保留未变成员原有的加入时间。
        teams.addMembers(workspaceId, teamId, input.memberUserIds());
        teams.removeOthers(workspaceId, teamId, input.memberUserIds());
        OfficeDealerTeamDto updated = team(workspaceId, teamId);
        audit.record("TEAM_UPDATED", "TEAM", teamId,
            "workspace=" + workspaceId + "; before=" + describe(previous) + "; after=" + describe(updated));
        return updated;
    }

    @Transactional
    public void delete(String teamId, Integer version) {
        String workspaceId = requireActor(true).getWorkspaceId();
        OfficeDealerTeamDto previous = lockTeam(workspaceId, teamId, version);
        if (teams.deleteTeam(workspaceId, teamId, version) != 1) throw staleTeam();
        audit.record("TEAM_DELETED", "TEAM", teamId, "workspace=" + workspaceId + "; " + describe(previous));
    }

    private OfficeUser requireActor(boolean write) {
        OfficeUser actor = currentUser.currentUser();
        if (actor == null || Boolean.TRUE.equals(actor.getIsSystemAdmin()) || !"active".equals(actor.getStatus())
                || !StringUtils.hasText(actor.getWorkspaceId())) {
            throw new AccessDeniedException("请使用经销商主号或员工账号登录");
        }
        boolean dealer = "DEALER".equals(actor.getRole());
        boolean employee = "USER".equals(actor.getRole()) && (actor.getSource() == null
            || OfficeWorkspaceService.SOURCE_DEALER_STAFF.equals(actor.getSource()));
        if (!dealer && (write || !employee)) throw new AccessDeniedException("只有经销商主号可以管理小组");

        String workspaceId = actor.getWorkspaceId();
        // 锁顺序为工作区、小组、按 ID 排序的员工。工作区类型变更与本次写入互斥。
        if (write) workspaces.lockWorkspaceType(workspaceId);
        OfficeWorkspace workspace = workspaces.selectById(workspaceId);
        if (workspace == null || !"DEALER".equals(workspace.getWorkspaceType())
                || (dealer && !actor.getUserId().equals(workspace.getOwnerUserId()))) {
            throw new AccessDeniedException("无权访问该经销区的小组");
        }
        return actor;
    }

    private OfficeDealerTeamDto lockTeam(String workspaceId, String teamId, Integer version) {
        if (!StringUtils.hasText(teamId)) throw new BusinessException("请选择小组");
        if (version == null || version < 1) throw new BusinessException("请提供小组版本");
        Integer current = teams.lockVersion(workspaceId, teamId);
        if (current == null) throw new BusinessException(404, "小组不存在或已解散");
        if (!current.equals(version)) throw staleTeam();
        return team(workspaceId, teamId);
    }

    private BusinessException staleTeam() {
        return new BusinessException(409, "小组已变更，请刷新后重试");
    }

    private SaveDealerTeamRequest validate(String workspaceId, SaveDealerTeamRequest request) {
        if (request == null || !StringUtils.hasText(request.name())) throw new BusinessException("小组名称不能为空");
        String name = request.name().strip();
        if (name.codePointCount(0, name.length()) > 100) throw new BusinessException("小组名称不能超过 100 个字符");
        if (!StringUtils.hasText(request.leaderUserId())) throw new BusinessException("请选择小组组长");
        String leaderId = request.leaderUserId().strip();
        if (request.memberUserIds() == null || request.memberUserIds().isEmpty()
                || request.memberUserIds().stream().anyMatch(id -> !StringUtils.hasText(id))) {
            throw new BusinessException("请选择有效的小组成员");
        }
        List<String> ids = request.memberUserIds().stream().map(String::strip).toList();
        if (new HashSet<>(ids).size() != ids.size()) throw new BusinessException("小组成员不能重复");
        if (!ids.contains(leaderId)) throw new BusinessException("小组组长必须是本组成员");
        if (teams.lockActiveEmployees(workspaceId, ids).size() != ids.size()) {
            throw new BusinessException("小组成员只能是本经销区在用的经销商员工");
        }
        return new SaveDealerTeamRequest(name, leaderId, ids, request.version());
    }

    private OfficeDealerTeamDto team(String workspaceId, String teamId) {
        return toDto(teams.listRows(workspaceId, teamId, null));
    }

    private OfficeDealerTeamDto toDto(List<TeamRow> rows) {
        TeamRow first = rows.getFirst();
        return new OfficeDealerTeamDto(first.teamId(), first.name(), first.leaderUserId(), first.version(),
            rows.stream().map(row -> new OfficeDealerTeamDto.Member(row.userId(), row.username(),
                row.displayName(), row.status())).toList());
    }

    private String describe(OfficeDealerTeamDto team) {
        return "name=" + team.name() + ", version=" + team.version() + ", leader=" + team.leaderUserId()
            + ", members=" + team.members().stream().map(OfficeDealerTeamDto.Member::userId).toList();
    }
}
