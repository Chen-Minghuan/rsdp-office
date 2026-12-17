package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Options;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

import java.time.LocalDateTime;

@Mapper
public interface OfficeDesignFloorMapper extends BaseMapper<OfficeDesignFloor> {

    @Select("SELECT COALESCE(MAX(sort_order), -1) + 1 FROM office_design_floor WHERE project_id = #{projectId}")
    int nextSortOrder(@Param("projectId") String projectId);

    @Select("SELECT floor_id FROM office_design_floor WHERE floor_id = #{floorId} FOR KEY SHARE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    String lockForUse(@Param("floorId") String floorId);

    @Select("SELECT floor_id FROM office_design_floor WHERE floor_id = #{floorId} FOR UPDATE")
    @Options(useCache = false, flushCache = Options.FlushCachePolicy.TRUE)
    String lockForDeletion(@Param("floorId") String floorId);

    /** 只写名称列：与参考图等其它列的并发保存互不覆盖。 */
    @Update("""
        UPDATE office_design_floor
        SET name = #{name},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateName(@Param("floorId") String floorId,
                   @Param("name") String name,
                   @Param("updatedAt") LocalDateTime updatedAt);

    /** 只写参考图列：与改名等其它列的并发保存互不覆盖。 */
    @Update("""
        UPDATE office_design_floor
        SET reference_images = #{referenceImages},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateReferenceImages(@Param("floorId") String floorId,
                              @Param("referenceImages") String referenceImages,
                              @Param("updatedAt") LocalDateTime updatedAt);

    /** 只写楼层空间模式列，避免整行更新覆盖并发保存的其它列。 */
    @Update("""
        UPDATE office_design_floor
        SET space_mode = #{spaceMode},
            updated_at = #{updatedAt}
        WHERE floor_id = #{floorId}
        """)
    int updateSpaceMode(@Param("floorId") String floorId,
                        @Param("spaceMode") String spaceMode,
                        @Param("updatedAt") LocalDateTime updatedAt);
}
