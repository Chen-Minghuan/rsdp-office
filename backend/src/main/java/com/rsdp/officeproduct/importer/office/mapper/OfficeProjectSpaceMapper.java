package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpace;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;
import java.util.List;

@Mapper
public interface OfficeProjectSpaceMapper extends BaseMapper<OfficeProjectSpace> {

    /** 显式更新可空列（zone_id 允许置空），避免 updateById 忽略 null 字段导致移出分区不生效。 */
    @Update("""
        UPDATE office_project_space
        SET floor_id = #{floorId},
            zone_id = #{zoneId,jdbcType=VARCHAR},
            functional_zone = #{functionalZone,jdbcType=VARCHAR},
            name = #{name},
            sort_order = #{sortOrder},
            updated_at = #{updatedAt}
        WHERE space_id = #{spaceId}
        """)
    int updateTreeFields(@Param("spaceId") String spaceId,
                         @Param("floorId") String floorId,
                         @Param("zoneId") String zoneId,
                         @Param("functionalZone") String functionalZone,
                         @Param("name") String name,
                         @Param("sortOrder") Integer sortOrder,
                         @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_project_space
        SET functional_zone = #{functionalZone,jdbcType=VARCHAR},
            updated_at = #{updatedAt}
        WHERE space_id = #{spaceId}
        """)
    int updateFunctionalZone(@Param("spaceId") String spaceId,
                             @Param("functionalZone") String functionalZone,
                             @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_project_space
        SET sort_order = #{sortOrder}, updated_at = #{updatedAt}
        WHERE space_id = #{spaceId} AND project_id = #{projectId} AND floor_id = #{floorId}
        """)
    int updateSortOrder(@Param("spaceId") String spaceId, @Param("projectId") String projectId,
                        @Param("floorId") String floorId, @Param("sortOrder") int sortOrder,
                        @Param("updatedAt") LocalDateTime updatedAt);

    @Select("""
        SELECT zone_id FROM office_project_space_zone
        WHERE project_id = #{projectId} AND floor_id = #{floorId}
        """)
    List<String> legacyZoneIds(@Param("projectId") String projectId, @Param("floorId") String floorId);

    @Update("UPDATE office_project_space SET name = #{name} WHERE space_id = #{spaceId}")
    int updateName(@Param("spaceId") String spaceId, @Param("name") String name);

    @Update("""
        UPDATE office_project_space
        SET canvas_zone_id = NULL,
            updated_at = #{updatedAt}
        WHERE space_id = #{spaceId}
        """)
    int clearCanvasBinding(@Param("spaceId") String spaceId, @Param("updatedAt") LocalDateTime updatedAt);

    @Update("""
        UPDATE office_project_space
        SET canvas_zone_id = NULL,
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
          AND canvas_zone_id IS NOT NULL
        """)
    int clearCanvasBindingsByFloor(@Param("floorId") String floorId, @Param("updatedAt") LocalDateTime updatedAt);
}
