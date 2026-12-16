package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.entity.OfficeUser;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.util.Set;

@Service
@RequiredArgsConstructor
public class OfficeProjectActivityWriter {
    private final JdbcTemplate jdbc;

    public void created(String projectId, OfficeUser actor) {
        insert(projectId, "PROJECT_CREATED", actor, null, "created:" + projectId);
    }

    public void membersChanged(String projectId, OfficeUser actor, Set<String> before, Set<String> after,
                               boolean leaderChanged) {
        long added = after.stream().filter(member -> !before.contains(member)).count();
        long removed = before.stream().filter(member -> !after.contains(member)).count();
        if (added > 0) insert(projectId, "MEMBERS_ADDED", actor, Long.toString(added), null);
        if (removed > 0) insert(projectId, "MEMBERS_REMOVED", actor, Long.toString(removed), null);
        if (leaderChanged) insert(projectId, "LEADER_CHANGED", actor, null, null);
    }

    private void insert(String projectId, String type, OfficeUser actor, String detail, String sourceKey) {
        jdbc.update("""
            INSERT INTO office_project_activity(project_id, event_type, actor_name, detail, source_key)
            VALUES (?, ?, ?, ?, ?)
            """, projectId, type, actor == null ? null : actor.getDisplayName(), detail, sourceKey);
    }
}
