package com.rsdp.officeproduct.importer.office.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.rsdp.officeproduct.importer.office.entity.OfficeProjectSpaceZone;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Update;

@Mapper
public interface OfficeProjectSpaceZoneMapper extends BaseMapper<OfficeProjectSpaceZone> {
    @Update("UPDATE office_project_space_zone SET name = #{name} WHERE zone_id = #{zoneId}")
    int updateName(@Param("zoneId") String zoneId, @Param("name") String name);
}
