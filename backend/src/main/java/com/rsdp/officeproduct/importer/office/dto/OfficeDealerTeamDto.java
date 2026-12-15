package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

public record OfficeDealerTeamDto(String teamId, String name, String leaderUserId, int version, List<Member> members) {
    public record Member(String userId, String username, String displayName, String status) {}
}
