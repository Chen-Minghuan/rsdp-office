package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

/** Shared transaction lock for canvas, product selection and preview writes; no project row is required. */
@Mapper
public interface OfficeWorkspaceLockMapper {
    @Select("SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(#{projectId}, 0))")
    Integer lockWorkspace(@Param("projectId") String projectId);

    /**
     * 项目级事务锁：串行化同项目的楼层删除等影响楼层集合的操作，末层计数等核验必须在锁内完成。
     * seed 与楼层锁(0)、成员锁(391706) 区分，互不影响。
     */
    @Select("SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(#{projectId}, 73001))")
    Integer lockProject(@Param("projectId") String projectId);
}
