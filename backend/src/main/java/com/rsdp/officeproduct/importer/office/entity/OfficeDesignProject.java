package com.rsdp.officeproduct.importer.office.entity;

import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.rsdp.officeproduct.importer.config.JsonbTypeHandler;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("office_design_project")
public class OfficeDesignProject {

    @TableId
    private String projectId;
    private String name;
    @TableField(updateStrategy = FieldStrategy.NEVER)
    private String status;
    private String customerRequirements;
    private Integer requirementsRevision;
    private Integer spaceStructureRevision;

    @TableField(typeHandler = JsonbTypeHandler.class)
    private String requirementsSummary;
    private Integer requirementsSummaryRevision;
    private String requirementsSummaryModel;
    private String requirementsSummaryPromptVersion;
    private LocalDateTime requirementsSummaryGeneratedAt;

    @TableField(typeHandler = JsonbTypeHandler.class)
    private String decisionAnswers;

    /** 项目唯一归属的经销商工作区；旧项目为空，补录前保持项目成员判定。 */
    private String workspaceId;

    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
