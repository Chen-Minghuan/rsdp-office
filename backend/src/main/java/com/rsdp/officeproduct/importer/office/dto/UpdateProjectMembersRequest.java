package com.rsdp.officeproduct.importer.office.dto;

import com.rsdp.officeproduct.importer.office.service.OfficeProjectPermission;
import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class UpdateProjectMembersRequest {
    private String leaderUserId;
    private List<String> collaboratorUserIds;
    /** 打开成员面板时的完整名单，包含负责人，用于防止覆盖他人刚提交的变更。 */
    private List<String> expectedMemberIds;
    private Map<String, List<OfficeProjectPermission>> permissions;
}
