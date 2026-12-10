package com.rsdp.officeproduct.importer.office.dto;

import lombok.Data;

/** 经销商主号在本工作区内开户；角色固定为 USER，不接受请求指定。 */
@Data
public class CreateWorkspaceUserRequest {
    private String username;
    private String displayName;
    private String password;
    /** 兼容旧客户端。仅接受 DEALER_STAFF 或缺省，业务员由管理员单独开户。 */
    private String source;
}
