package com.rsdp.officeproduct.importer.office.entity;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

import java.time.LocalDateTime;

@Data
@TableName("office_project_space")
public class OfficeProjectSpace {

    @TableId
    private String spaceId;
    private String projectId;
    private String floorId;
    private String zoneId;
    private String functionalZone;
    private String name;
    private Integer sortOrder;
    private String canvasZoneId;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
