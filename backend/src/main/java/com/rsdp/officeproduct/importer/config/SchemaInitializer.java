package com.rsdp.officeproduct.importer.config;

import jakarta.annotation.PostConstruct;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;

/**
 * 启动期执行 db/schema.sql，确保表结构最新（脚本本身幂等）。
 */
@Slf4j
@Component
@RequiredArgsConstructor
public class SchemaInitializer {

    private final DataSource dataSource;

    @PostConstruct
    public void init() {
        try (var connection = dataSource.getConnection()) {
            connection.setAutoCommit(false);
            Resource resource = new ClassPathResource("db/schema.sql");
            if (resource.exists()) {
                ScriptUtils.executeSqlScript(connection, resource);
                log.info("schema.sql 执行完成");
            }
            ScriptUtils.executeSqlScript(connection,
                new ClassPathResource("db/migrations/V20261014__spatial_scene_initial.sql"));
            ScriptUtils.executeSqlScript(connection,
                new ClassPathResource("db/migrations/V20261015__space_template.sql"));
            log.info("Spatial 场景与空间模板表结构初始化完成");
            Resource migration = new ClassPathResource("db/migrations/20261014_variant_packaging.sql");
            ScriptUtils.executeSqlScript(connection, migration);
            log.info("变体包装数据迁移执行完成");
            Resource metadataCleanup = new ClassPathResource("db/migrations/20261014_remove_legacy_product_metadata.sql");
            ScriptUtils.executeSqlScript(connection, metadataCleanup);
            log.info("旧商品标签字段清理完成");
            Resource productCategoryCleanup = new ClassPathResource("db/migrations/20261014_remove_product_category.sql");
            ScriptUtils.executeSqlScript(connection, productCategoryCleanup);
            log.info("商品品类码字段清理完成");
            Resource projectInfoCleanup = new ClassPathResource("db/migrations/20261017_remove_office_project.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(projectInfoCleanup), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource userAuth = new ClassPathResource("db/migrations/20261019_user_auth.sql");
            ScriptUtils.executeSqlScript(connection, userAuth);
            Resource projectFloorMigration = new ClassPathResource("db/migrations/20261026_office_project_floor.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(projectFloorMigration), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource projectMemberMigration = new ClassPathResource("db/migrations/20261029_project_members.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(projectMemberMigration), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource workspaceRolesMigration = new ClassPathResource("db/migrations/20261106_workspace_roles.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(workspaceRolesMigration), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource sharedCatalogMigration = new ClassPathResource("db/migrations/20261107_shared_catalog_toggles.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(sharedCatalogMigration), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource dropLocalProductCopies = new ClassPathResource("db/migrations/20261112_drop_local_product_copies.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(dropLocalProductCopies), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource dropUserSharedCatalogToggle = new ClassPathResource("db/migrations/20261114_drop_user_shared_catalog_toggle.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(dropUserSharedCatalogToggle), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261119_workspace_type.sql"));
            Resource projectQuotation = new ClassPathResource("db/migrations/20261119_simplify_project_quotation.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(projectQuotation), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261120_office_requirements_summary.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261122_office_personal_favorites.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261123_office_project_favorites.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261124_office_product_scheme.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261124_office_local_products.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261201_office_local_product_trgm.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261125_office_local_product_images.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261127_office_local_variant_reference_price.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261125_office_product_import_history.sql"));
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261201_office_product_sync.sql")), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261124_simple_office_permissions.sql"));
            Resource legacyFloorPlanStorage = new ClassPathResource("db/migrations/20261124_remove_unused_floor_plan_storage.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(legacyFloorPlanStorage), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            Resource legacyAgentMessages = new ClassPathResource("db/migrations/20261124_remove_unused_agent_messages.sql");
            ScriptUtils.executeSqlScript(connection, new EncodedResource(legacyAgentMessages), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261124_project_status.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261124_office_floor_reference_images.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261126_project_status_backfill.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261126_office_room_scheme_confirmed_slot.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261127_quotation_proposal_sources.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261204_office_product_shelf.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261207_office_product_sync_tombstone.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261204_office_homepage.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261204_office_homepage_case_order.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261210_project_member_additions.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261210_sales_visibility.sql"));
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261211_dealer_teams.sql")), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261211_dealer_oversight.sql"));
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261211_dealer_pricing.sql")), false, false, "--",
                ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261211_revoke_dealer_staff_product_entry.sql"));
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261212_project_activity.sql")),
                false, false, "--", ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261212_dealer_pricing_mode.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261212_office_project_requirement_attachment.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261215_office_project_space_structure.sql"));
            ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261215_floor_space_mode.sql")),
                false, false, "--", ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261216_space_structure_revision.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261216_office_project_decision_card.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261217_office_room_scheme_plan_c.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261218_office_space_category_rules.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261221_office_space_category_generation.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261215_office_floor_space_plan.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261221_office_project_space_functional_zone.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261221_floor_plan_room_functional_zone.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261222_space_structure_dedupe.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261227_render_preview_download.sql"));
            ScriptUtils.executeSqlScript(connection, new ClassPathResource("db/migrations/20261231_office_product_level.sql"));
            connection.commit();
            log.info("项目信息表清理完成；设计工作区数据保留");
            log.info("用户认证表迁移完成");
            log.info("项目楼层结构初始化完成");
        } catch (Exception e) {
            throw new IllegalStateException("数据库结构更新失败", e);
        }
    }
}
