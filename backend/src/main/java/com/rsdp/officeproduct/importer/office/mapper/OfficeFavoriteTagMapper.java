package com.rsdp.officeproduct.importer.office.mapper;

import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface OfficeFavoriteTagMapper {
    record Row(String itemType, String itemId, String tag) {}

    @Select("""
        SELECT item_type, item_id, tag FROM office_favorite_tag
        WHERE user_id=#{userId} ORDER BY item_type, item_id, tag
        """)
    List<Row> list(@Param("userId") String userId);

    @Select("SELECT pg_advisory_xact_lock(hashtext(#{userId}), hashtext(#{itemType} || ':' || #{itemId}))::text")
    String lock(@Param("userId") String userId, @Param("itemType") String itemType, @Param("itemId") String itemId);

    @Insert("""
        INSERT INTO office_favorite_tag(user_id, item_type, item_id, tag)
        VALUES(#{userId}, #{itemType}, #{itemId}, #{tag}) ON CONFLICT DO NOTHING
        """)
    int add(@Param("userId") String userId, @Param("itemType") String itemType,
            @Param("itemId") String itemId, @Param("tag") String tag);

    @Delete("DELETE FROM office_favorite_tag WHERE user_id=#{userId} AND item_type=#{itemType} AND item_id=#{itemId}")
    int delete(@Param("userId") String userId, @Param("itemType") String itemType, @Param("itemId") String itemId);

    @Delete("""
        DELETE FROM office_favorite_tag t WHERE t.user_id=#{userId} AND t.item_type='PRODUCT'
        AND NOT EXISTS (
            SELECT 1 FROM office_favorite_item i
            JOIN office_favorite_folder f ON f.folder_id=i.folder_id
            WHERE f.user_id=t.user_id AND i.rspu_id=t.item_id
        )
        """)
    int deleteOrphanedProducts(@Param("userId") String userId);
}
