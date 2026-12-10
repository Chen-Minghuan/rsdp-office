package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 显式提供临时 PostgreSQL 时运行；每次使用独立 schema 并在结束时删除。
 * 覆盖 CAT-017 本地商品普通关键词搜索：规范化、分层召回、稳定排序和分页一致性。
 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class LocalCatalogReaderPostgresTest {
    private static String schema;
    private static DriverManagerDataSource admin;
    private static DriverManagerDataSource scoped;
    private static JdbcTemplate jdbc;
    private static LocalCatalogReader reader;

    @BeforeAll
    static void createSchemaAndReader() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String username = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        admin = new DriverManagerDataSource(url, username, password);
        schema = "local_search_test_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = admin.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema,
            username, password);
        new SchemaInitializer(scoped).init();
        jdbc = new JdbcTemplate(scoped);
        reader = new LocalCatalogReader(new NamedParameterJdbcTemplate(scoped));
        jdbc.update("""
            insert into office_user(user_id, username, password_hash, display_name, role)
            values ('OWNER-A', 'owner-a', 'unused', '工作区 A', 'DEALER'),
                   ('OWNER-B', 'owner-b', 'unused', '工作区 B', 'DEALER')
            """);
        jdbc.update("""
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no)
            values ('WS-A', '工作区 A', 'OWNER-A', 1), ('WS-B', '工作区 B', 'OWNER-B', 2)
            """);
    }

    @AfterAll
    static void dropSchema() throws Exception {
        if (schema == null) return;
        try (var connection = admin.getConnection(); var statement = connection.createStatement()) {
            statement.execute("drop schema " + schema + " cascade");
        }
    }

    @BeforeEach
    void clearProducts() {
        jdbc.execute("truncate table office_product_variant, office_product cascade");
    }

    @Test
    void createsTrigramExtensionAndExpressionIndexesAndRepeatsInitialization() throws Exception {
        assertEquals(1L, jdbc.queryForObject("""
            select count(*) from pg_extension
            where extname = 'pg_trgm' and extnamespace = 'public'::regnamespace
            """, Long.class));
        assertExpressionIndexes();

        product("P-KEEP", "WS-A", "保留商品", "TB", "K-1", "K-1", "2026-01-01T10:00:00+08:00");
        jdbc.execute("drop index if exists idx_office_product_name_search_trgm");
        jdbc.execute("drop index if exists idx_office_product_model_search_trgm");
        jdbc.execute("drop extension if exists pg_trgm");
        assertEquals(0L, jdbc.queryForObject("select count(*) from pg_extension where extname = 'pg_trgm'", Long.class));

        new SchemaInitializer(scoped).init();

        assertEquals(1L, jdbc.queryForObject("""
            select count(*) from pg_extension
            where extname = 'pg_trgm' and extnamespace = 'public'::regnamespace
            """, Long.class));
        assertExpressionIndexes();
        assertEquals(1, reader.browseRows("WS-A", "保留", "", "", 0, 10).size());
    }

    @Test
    void findsStaffDeskAliasesUnderBroadOfficeCategoryWithoutStaffChairs() {
        String updated = "2026-01-01T10:00:00+08:00";
        product("P1", "WS-A", "职员桌", "OF", "01", "D01", updated);
        product("P2", "WS-A", "1.2米单人位职员台左", "OF", "02", "D02", updated);
        product("P3", "WS-A", "职员椅", "OF", "03", "C03", updated);
        product("P4", "WS-A", "1.2米双人位职员台", "OF", "04", "D04", updated);
        product("P5", "WS-A", "岩石沙发", "OF", "05", "S05", updated);
        product("P6", "WS-B", "员工桌", "OF", "06", "D06", updated);
        product("P7", "WS-A", "员工台", "OF", "07", "D07", updated);
        jdbc.update("update office_product set shelf_status='off' where product_id='P7'");
        variant("WS-A", "P2", "V2", "白色", true);

        assertEquals(3, reader.browseCounts("WS-A", "职员桌", "", "").matching());
        assertEquals(List.of("P1"), ids(reader.browseRows("WS-A", "职员桌", "", "", 0, 1)));
        assertEquals(Set.of("P2", "P4"), Set.copyOf(ids(reader.browseRows("WS-A", "职员桌", "", "", 1, 5))));
        assertEquals(List.of("P2"), ids(reader.browseRows("WS-A", "职员直线桌", "OF", "白色", 0, 5)));
        assertEquals(List.of("P2"), ids(reader.rows("WS-A", "员工桌", "OF", "白色", 0, 5)));
        assertEquals(List.of("1.2米单人位职员台左"), reader.suggestions("WS-A", "员工桌", "OF", "白色", 8));
    }

    @Test
    void executiveDeskAliasesKeepManagerAndPresidentProductsSeparate() {
        String updated = "2026-01-01T10:00:00+08:00";
        product("E", "WS-A", "2.6米高管台右", "OF", "01", "D01", updated);
        product("M", "WS-A", "2米主管台", "OF", "02", "D02", updated);
        product("P", "WS-A", "3.2米总裁台", "OF", "03", "D03", updated);
        product("C", "WS-A", "高管椅", "OF", "04", "C04", updated);
        product("S", "WS-A", "双人位职员台", "OF", "05", "S05", updated);

        for (String term : List.of("高管桌", "大班台", "高管直线桌")) {
            assertEquals(1, reader.browseCounts("WS-A", term, "", "").matching());
            assertEquals(List.of("E"), ids(reader.browseRows("WS-A", term, "", "", 0, 10)));
            assertEquals(List.of("2.6米高管台右"), reader.suggestions("WS-A", term, "", "", 8));
        }
        assertEquals(List.of("M"), ids(reader.browseRows("WS-A", "主管桌", "", "", 0, 10)));
        assertEquals(List.of("P"), ids(reader.browseRows("WS-A", "总裁桌", "", "", 0, 10)));
    }

    @Test
    void ranksExactBeforePrefixBeforeContainmentBeforeTrigram() {
        product("P-NAME-EXACT", "WS-A", "会议桌", "TB", "C-1", "M-1", "2026-01-05T10:00:00+08:00");
        product("P-PREFIX", "WS-A", "会议桌组合", "TB", "C-2", "M-2", "2026-01-06T10:00:00+08:00");
        product("P-CONTAINS", "WS-A", "大型会议桌", "TB", "C-3", "M-3", "2026-01-07T10:00:00+08:00");
        product("P-TYPO", "WS-A", "会议棹", "TB", "C-4", "M-4", "2026-01-08T10:00:00+08:00");
        product("P-NEAR", "WS-A", "会务", "TB", "C-5", "M-5", "2026-01-09T10:00:00+08:00");
        product("P-OTHER", "WS-A", "办公椅", "TB", "C-6", "M-6", "2026-01-10T10:00:00+08:00");

        assertEquals(List.of("P-NAME-EXACT", "P-PREFIX", "P-CONTAINS", "P-TYPO"),
            ids(reader.browseRows("WS-A", "会议桌", "", "", 0, 10)));
        assertEquals(4, reader.browseCounts("WS-A", "会议桌", "", "").matching());
        assertEquals(6, reader.browseCounts("WS-A", "会议桌", "", "").total());
    }

    @Test
    void matchesCodesAndModelsByExactAndPrefixAheadOfNamePrefix() {
        product("P-CODE-EXACT", "WS-A", "办公桌 A", "TB", "MT-100", "A-1", "2026-02-01T10:00:00+08:00");
        product("P-MODEL-PREFIX", "WS-A", "办公桌 B", "TB", "B-1", "MT-100-A", "2026-02-02T10:00:00+08:00");
        product("P-NAME-PREFIX", "WS-A", "MT-100 配套椅", "TB", "C-1", "C-2", "2026-02-03T10:00:00+08:00");
        product("P-OTHER", "WS-A", "文件柜", "TB", "D-1", "D-2", "2026-02-04T10:00:00+08:00");

        List<String> result = ids(reader.browseRows("WS-A", "mt-100", "", "", 0, 10));
        assertEquals("P-CODE-EXACT", result.get(0));
        assertEquals(3, result.size());
        assertTrue(result.containsAll(List.of("P-MODEL-PREFIX", "P-NAME-PREFIX")));
    }

    @Test
    void normalizesFullWidthCaseSeparatorsAndWhitespace() {
        product("P-FULLWIDTH", "WS-A", "ＭＴ－１２００　会议桌", "TB", "FW-1", "FW-1", "2026-03-01T10:00:00+08:00");

        assertEquals(List.of("P-FULLWIDTH"), ids(reader.browseRows("WS-A", "MT 1200会议桌", "", "", 0, 10)));
        assertEquals(List.of("P-FULLWIDTH"), ids(reader.browseRows("WS-A", "ｍｔ－１２００　会议桌", "", "", 0, 10)));
        assertEquals(List.of("P-FULLWIDTH"), ids(reader.rows("WS-A", "MT 1200会议桌", "", "", 0, 10)));
    }

    @Test
    void singleCharacterSearchStaysOnExactAndContainment() {
        product("P-CHAIR", "WS-A", "办公椅", "TB", "S-1", "S-1", "2026-04-01T10:00:00+08:00");
        product("P-CHAIRS", "WS-A", "椅子", "TB", "S-2", "S-2", "2026-04-02T10:00:00+08:00");
        product("P-DESK", "WS-A", "办公桌", "TB", "S-3", "S-3", "2026-04-03T10:00:00+08:00");

        assertEquals(2, reader.browseCounts("WS-A", "椅", "", "").matching());
        assertTrue(ids(reader.browseRows("WS-A", "椅", "", "", 0, 10)).containsAll(List.of("P-CHAIR", "P-CHAIRS")));
    }

    @Test
    void treatsPercentAsLiteralInPrefixMatching() {
        product("P-PERCENT", "WS-A", "50%折扣桌", "TB", "P-1", "P-1", "2026-04-10T10:00:00+08:00");
        product("P-NO-PERCENT", "WS-A", "500元桌", "TB", "P-2", "P-2", "2026-04-11T10:00:00+08:00");

        assertEquals(List.of("P-PERCENT"), ids(reader.browseRows("WS-A", "50%", "", "", 0, 10)));
    }

    @Test
    void ordersEqualMatchesByUpdatedAtThenProductId() {
        product("P-C", "WS-A", "同名商品", "TB", "T-1", "T-1", "2026-05-01T10:00:00+08:00");
        product("P-A", "WS-A", "同名商品", "TB", "T-2", "T-2", "2026-05-01T10:00:00+08:00");
        product("P-NEW", "WS-A", "同名商品", "TB", "T-3", "T-3", "2026-05-02T10:00:00+08:00");
        product("P-B", "WS-A", "同名商品", "TB", "T-4", "T-4", "2026-05-01T10:00:00+08:00");

        assertEquals(List.of("P-NEW", "P-A", "P-B", "P-C"),
            ids(reader.browseRows("WS-A", "同名商品", "", "", 0, 10)));
    }

    @Test
    void isolatesWorkspacesAndAppliesCategoryAndColorFilters() {
        product("P-A1", "WS-A", "会议桌", "TB", "A-1", "A-1", "2026-06-01T10:00:00+08:00");
        product("P-A2", "WS-A", "会议桌", "CZ", "A-2", "A-2", "2026-06-02T10:00:00+08:00");
        product("P-A3", "WS-A", "会议桌", "TB", "A-3", "A-3", "2026-06-03T10:00:00+08:00");
        product("P-B1", "WS-B", "会议桌", "TB", "B-1", "B-1", "2026-06-04T10:00:00+08:00");
        variant("WS-A", "P-A1", "V-A1", "胡桃色", true);
        variant("WS-A", "P-A2", "V-A2", "白色", true);
        variant("WS-A", "P-A3", "V-A3", "白色", false);
        variant("WS-B", "P-B1", "V-B1", "胡桃色", true);

        assertEquals(3, reader.browseCounts("WS-A", "会议桌", "", "").matching());
        assertEquals(List.of("P-A3", "P-A2", "P-A1"), ids(reader.browseRows("WS-A", "", "", "", 0, 10)));
        assertEquals(List.of("P-A3", "P-A1"), ids(reader.browseRows("WS-A", "会议桌", "TB", "", 0, 10)));
        assertEquals(List.of("P-A1"), ids(reader.browseRows("WS-A", "会议桌", "", "胡桃色", 0, 10)));
        assertTrue(reader.browseRows("WS-A", "会议桌", "TB", "白色", 0, 10).isEmpty());
        assertEquals(0, reader.browseCounts("WS-A", "会议桌", "TB", "白色").matching());
        assertEquals(List.of("P-B1"), ids(reader.browseRows("WS-B", "会议桌", "", "", 0, 10)));

        var admin = new OfficeUser();
        admin.setIsSystemAdmin(true);
        var all = LocalCatalogReader.Scope.forUser(admin);
        assertEquals(4, reader.browseCounts(all, "会议桌", "", "").matching());
        assertEquals(List.of("P-B1", "P-A1"), ids(reader.browseRows(all, "会议桌", "TB", "胡桃色", 0, 10)));
        assertEquals(List.of("B-1"), reader.suggestions(all, "B-1", "", "", 1));
        assertEquals(List.of("P-B1"), ids(reader.findByIds(all, List.of("P-B1"))));
    }

    @Test
    void keepsCountsAndPagesConsistentForMatchesAndEmptyKeyword() {
        for (int index = 1; index <= 7; index++) {
            product("P-MATCH-" + index, "WS-A", "会议桌" + index, "TB", "M-" + index, "M-" + index,
                "2026-07-0" + index + "T10:00:00+08:00");
        }
        for (int index = 1; index <= 3; index++) {
            product("P-OTHER-" + index, "WS-A", "办公椅" + index, "TB", "O-" + index, "O-" + index,
                "2026-07-1" + index + "T10:00:00+08:00");
        }

        assertEquals(10, reader.browseCounts("WS-A", "会议桌", "", "").total());
        assertEquals(7, reader.browseCounts("WS-A", "会议桌", "", "").matching());
        List<String> paged = new ArrayList<>();
        for (int page = 0; page < 4; page++) {
            paged.addAll(ids(reader.browseRows("WS-A", "会议桌", "", "", page * 2L, 2)));
        }
        assertEquals(7, paged.size());
        assertEquals(7, paged.stream().distinct().count());

        List<String> emptySearch = new ArrayList<>();
        for (int offset = 0; offset < 10; offset += 4) {
            emptySearch.addAll(ids(reader.browseRows("WS-A", "", "", "", offset, 4)));
        }
        assertEquals(10, emptySearch.size());
        assertEquals(10, emptySearch.stream().distinct().count());
        assertEquals("P-MATCH-1", emptySearch.get(emptySearch.size() - 1));
    }

    @Test
    void managementSearchSharesBrowseRecallAndKeepsUpdateOrder() {
        product("P-TYPO", "WS-A", "会议棹", "TB", "L-1", "L-1", "2026-08-01T10:00:00+08:00");
        product("P-RAW", "WS-A", "会议桌", "TB", "L-2", "L-2", "2026-08-02T10:00:00+08:00");

        assertEquals(List.of("P-RAW", "P-TYPO"), ids(reader.rows("WS-A", "会议桌", "", "", 0, 10)));
        assertEquals(List.of("P-RAW", "P-TYPO"), ids(reader.browseRows("WS-A", "会议桌", "", "", 0, 10)));
    }

    @Test
    void managementRowsMatchSuggestedFactoryCodesAndModels() {
        product("P-CODE", "WS-A", "办公桌", "TB", "FC-200", "MT-100", "2026-08-03T10:00:00+08:00");
        product("P-MODEL", "WS-A", "丹麦PW餐椅", "FS", "", "MJ-CY12", "2026-08-04T10:00:00+08:00");

        assertEquals(List.of("FC-200"), reader.suggestions("WS-A", "FC-2", "", "", 8));
        assertEquals(List.of("P-CODE"), ids(reader.rows("WS-A", "FC-2", "", "", 0, 10)));
        assertEquals(List.of("MJ-CY12"), reader.suggestions("WS-A", "cy12", "", "", 8));
        assertEquals(List.of("P-MODEL"), ids(reader.rows("WS-A", "cy12", "", "", 0, 10)));
    }

    @Test
    void suggestsExactPrefixContainmentAndTrigramLabels() {
        product("P-EXACT", "WS-A", "条凳", "TB", "S-1", "S-1", "2026-09-01T10:00:00+08:00");
        product("P-PREFIX", "WS-A", "条凳组合", "TB", "S-2", "S-2", "2026-09-02T10:00:00+08:00");
        product("P-CONTAINS", "WS-A", "实木条凳", "TB", "S-3", "S-3", "2026-09-03T10:00:00+08:00");
        product("P-TYPO", "WS-A", "贝壳椅", "TB", "S-4", "S-4", "2026-09-04T10:00:00+08:00");
        product("P-MODEL", "WS-A", "办公桌", "TB", "FC-200", "MT-100", "2026-09-05T10:00:00+08:00");

        assertEquals(List.of("条凳", "条凳组合", "实木条凳"), reader.suggestions("WS-A", "条凳", "", "", 8));
        assertEquals(List.of("贝壳椅"), reader.suggestions("WS-A", "贝壳倚", "", "", 8));
        assertEquals(List.of("MT-100"), reader.suggestions("WS-A", "MT-1", "", "", 8));
        assertEquals(List.of("FC-200"), reader.suggestions("WS-A", "FC-2", "", "", 8));
        assertEquals(3, reader.suggestions("WS-A", "", "", "", 3).size());
    }

    @Test
    void suggestionsRespectWorkspaceCategoryColorAndDedupe() {
        product("P-A1", "WS-A", "会议桌", "TB", "A-1", "A-1", "2026-10-01T10:00:00+08:00");
        product("P-A2", "WS-A", "会议桌", "CZ", "A-2", "A-2", "2026-10-02T10:00:00+08:00");
        product("P-A3", "WS-A", "会议桌组合", "CZ", "A-3", "A-3", "2026-10-03T10:00:00+08:00");
        product("P-B1", "WS-B", "会议桌", "TB", "B-1", "B-1", "2026-10-04T10:00:00+08:00");
        variant("WS-A", "P-A1", "SV-A1", "胡桃色", true);
        variant("WS-A", "P-A2", "SV-A2", "白色", true);
        variant("WS-A", "P-A3", "SV-A3", "白色", true);
        variant("WS-B", "P-B1", "SV-B1", "胡桃色", true);

        assertEquals(List.of("会议桌", "会议桌组合"), reader.suggestions("WS-A", "会议", "", "", 8));
        assertEquals(List.of("会议桌"), reader.suggestions("WS-A", "会议", "TB", "", 8));
        assertEquals(List.of("会议桌", "会议桌组合"), reader.suggestions("WS-A", "会议", "CZ", "", 8));
        assertEquals(List.of("会议桌"), reader.suggestions("WS-A", "会议", "", "胡桃色", 8));
        assertEquals(List.of("会议桌", "会议桌组合"), reader.suggestions("WS-A", "会议", "", "白色", 8));
        assertEquals(List.of("会议桌"), reader.suggestions("WS-B", "会议", "", "", 8));
        assertEquals(List.of("会议桌"), reader.suggestions("WS-A", "会议", "", "", 1));
    }

    @Test
    void toleratesTwoCharacterTyposInFourCharacterNames() {
        product("P-HANSI", "WS-A", "汉斯单椅", "TB", "H-1", "H-1", "2026-09-10T10:00:00+08:00");
        product("P-CHAIR", "WS-A", "餐椅", "TB", "H-2", "H-2", "2026-09-11T10:00:00+08:00");

        assertEquals(List.of("P-HANSI"), ids(reader.browseRows("WS-A", "汉思单槁", "", "", 0, 10)));
        assertEquals(List.of("汉斯单椅"), reader.suggestions("WS-A", "汉思单槁", "", "", 8));
        assertTrue(reader.browseRows("WS-A", "餐倚", "", "", 0, 10).isEmpty());
    }

    private void assertExpressionIndexes() {
        List<String> definitions = jdbc.queryForList("""
            select indexdef from pg_indexes where schemaname = current_schema()
            and indexname in ('idx_office_product_name_search_trgm', 'idx_office_product_model_search_trgm')
            """, String.class);
        assertEquals(2, definitions.size());
        assertTrue(definitions.stream().allMatch(definition -> definition.contains("office_local_search_normalize")));
        assertEquals(1L, jdbc.queryForObject("""
            select count(*) from pg_indexes where schemaname = current_schema()
            and indexname = 'idx_office_product_name_search_trgm' and indexdef like '%gin%'
            """, Long.class));
    }

    private void product(String id, String workspace, String name, String category, String code, String model,
                         String updatedAt) {
        jdbc.update("""
            insert into office_product(product_id, workspace_id, name, category_code, factory_code, factory_model,
                revision, created_by, updated_by, updated_at)
            values (?, ?, ?, ?, ?, ?, 1, 'OWNER-A', 'OWNER-A', ?)
            """, id, workspace, name, category, code, model, OffsetDateTime.parse(updatedAt));
    }

    private void variant(String workspace, String productId, String variantId, String color, boolean active) {
        jdbc.update("""
            insert into office_product_variant(variant_id, workspace_id, product_id, display_name, width_mm, depth_mm,
                color_text, position, active)
            values (?, ?, ?, '标准', 1200, 600, ?, 0, ?)
            """, variantId, workspace, productId, color, active);
    }

    private List<String> ids(List<CatalogItem> rows) {
        return rows.stream().map(CatalogItem::id).toList();
    }
}
