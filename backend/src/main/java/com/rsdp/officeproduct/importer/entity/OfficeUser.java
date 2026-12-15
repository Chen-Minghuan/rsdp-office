package com.rsdp.officeproduct.importer.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("office_user")
public class OfficeUser {
    public static final String ROLE_DATA_ENTRY = "DATA_ENTRY";

    @TableId
    private String userId;
    private String username;
    private String passwordHash;
    private String displayName;
    private String role;
    private Boolean isSystemAdmin;
    private String status;
    /** 账号归属的经销商工作区；系统管理员与历史账号为空。 */
    private String workspaceId;
    /** DEALER_STAFF 经销商员工、FACTORY_SALES 厂家业务员或 DATA_ENTRY 专职录入员。 */
    private String source;
    private Boolean productEntryEnabled;
    private LocalDateTime lastLoginAt;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;

    /** 会话和管理员账号列表必须使用相同的业务身份，不能用商品录入权限推断专职身份。 */
    public String accountRole() {
        if (Boolean.TRUE.equals(isSystemAdmin)) return "ADMIN";
        if (ROLE_DATA_ENTRY.equals(role) || "DEALER".equals(role)) return role;
        return "USER";
    }
}
