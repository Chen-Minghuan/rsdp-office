package com.rsdp.officeproduct.importer.office.dto;

import java.util.List;

/** 组员名单包含组长。编辑已有小组时须携带读取到的版本。 */
public record SaveDealerTeamRequest(String name, String leaderUserId, List<String> memberUserIds, Integer version) {}
