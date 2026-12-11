package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

import java.util.List;
import java.util.Map;

@Data
public class CreateOfficeProjectRequest {
    private String name;
    private String customerRequirements = "";
    private List<CreateOfficeFloorRequest> floors;
    /** 项目负责人；认证开启时必填，必须为有效用户。 */
    private String leaderUserId;
    private List<String> collaboratorUserIds;
    /** 新指派的小组按此时的有效员工展开，项目负责人仍由 leaderUserId 单独指定。 */
    private List<String> teamIds;
    private Map<String, Integer> teamVersions;
    private List<ProjectReferenceImage> referenceImages;
}
