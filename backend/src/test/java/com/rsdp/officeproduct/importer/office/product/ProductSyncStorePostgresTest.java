package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.support.EncodedResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class ProductSyncStorePostgresTest {
    private static DriverManagerDataSource admin;
    private static DriverManagerDataSource database;
    private static String schema;
    private static JdbcTemplate jdbc;
    private static ProductSyncStore store;
    private static LocalProductService products;
    private static TransactionTemplate transaction;
    private static final byte[] PNG = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1EAAAAASUVORK5CYII=");

    @BeforeAll
    static void setup() {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        admin = new DriverManagerDataSource(url, user, password);
        schema = "product_sync_" + UUID.randomUUID().toString().replace("-", "");
        new JdbcTemplate(admin).execute("create schema " + schema);
        database = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        new SchemaInitializer(database).init();
        jdbc = new JdbcTemplate(database);
        jdbc.execute("create table office_product_image_embedding(image_id varchar(64), profile text)");
        jdbc.update("insert into office_user(user_id, username, password_hash, display_name, role) values ('WRITER','writer','unused','同步记录账号','DEALER')");
        jdbc.update("insert into office_workspace(workspace_id,name,owner_user_id,dealer_slot_no) values ('W','同步工作区','WRITER',1)");
        jdbc.update("update office_user set workspace_id='W' where user_id='WRITER'");
        var properties = new ProductSyncProperties();
        properties.setSource("test");
        properties.setWorkspaceId("W");
        properties.setLocalUsername("writer");
        jdbc.update("""
            insert into office_user(user_id,username,password_hash,display_name,role,source,workspace_id,product_entry_enabled)
            values ('ENTRY','entry','unused','价格录入','DATA_ENTRY','DATA_ENTRY','W',true)
            """);
        var entry = new OfficeUser();
        entry.setWorkspaceId("W");
        entry.setUserId("ENTRY");
        entry.setRole("DATA_ENTRY");
        entry.setProductEntryEnabled(true);
        var users = mock(CurrentUserService.class);
        when(users.currentUser()).thenReturn(entry);
        products = new LocalProductService(jdbc, new ObjectMapper(), users,
            mock(OfficeCatalogAccess.class), mock(WorkbookPreviewCache.class), new LocalCatalogReader(new NamedParameterJdbcTemplate(jdbc)),
            properties);
        store = new ProductSyncStore(jdbc, properties, products);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(database));
    }

    @AfterAll
    static void cleanup() {
        if (admin != null && schema != null) new JdbcTemplate(admin).execute("drop schema " + schema + " cascade");
    }

    @BeforeEach
    void reset() {
        jdbc.execute("truncate office_product_image_embedding,office_product_image,office_product_variant,office_product,office_product_outbox,office_product_sync_state,office_product_sync_run cascade");
        jdbc.update("update office_user set status='active', role='DEALER', workspace_id='W', source=null, product_entry_enabled=false where user_id='WRITER'");
    }

    private ProductSyncClient.Snapshot snapshot(String id, int revision, BigDecimal width, BigDecimal price) {
        return new ProductSyncClient.Snapshot(new Detail(new Summary(id, revision, "同步商品 '$()", "TB", "", "MODEL-" + id),
            List.of(new Variant("V-" + id, "标准", width, new BigDecimal("600"), new BigDecimal("750"),
                "原文尺寸", "胡桃", "板材", price)), List.of(new ImageRef("I-" + id, "image/png")), true),
            List.of(new ImageInput("I-" + id, "image/png", PNG)));
    }

    private ProductSyncClient.Snapshot snapshot(String id, int revision) {
        return snapshot(id, revision, new BigDecimal("1200"), new BigDecimal("321.50"));
    }

    private void apply(ProductSyncClient.Snapshot snapshot) {
        transaction.executeWithoutResult(status -> store.apply(snapshot));
    }

    @Test
    void newProductReplayUpdatesAndRetirementPreserveStableIds() {
        assertTrue(store.needsSync("P", 1));
        apply(snapshot("P", 1));
        apply(snapshot("P", 1));
        assertFalse(store.needsSync("P", 1));
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product", Integer.class));
        assertArrayEquals(PNG, jdbc.queryForObject("select content from office_product_image", byte[].class));
        assertEquals(new BigDecimal("321.50"), jdbc.queryForObject("select reference_price from office_product_variant", BigDecimal.class));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product_outbox", Integer.class));
        jdbc.update("insert into office_product_image_embedding values ('I-P','old')");
        apply(snapshot("P", 2, new BigDecimal("1400"), new BigDecimal("222.22")));
        assertEquals(new BigDecimal("1400.00"), jdbc.queryForObject("select width_mm from office_product_variant", BigDecimal.class));
        assertEquals(new BigDecimal("222.22"), jdbc.queryForObject("select reference_price from office_product_variant", BigDecimal.class));
        // Removing a visible variant/image preserves their historical rows.
        var original = snapshot("P", 3);
        var replacement = new Variant("NEW-V", "新规格", new BigDecimal("1500"), new BigDecimal("700"), null, null, null, null, null);
        apply(new ProductSyncClient.Snapshot(new Detail(original.detail().product(), List.of(replacement), List.of(), true), List.of()));
        assertFalse(jdbc.queryForObject("select active from office_product_variant where variant_id='V-P'", Boolean.class));
        assertNull(jdbc.queryForObject("select position from office_product_image where image_id='I-P'", Integer.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product_image_embedding", Integer.class));
    }

    @Test
    void syncRejectsIncomingFactoryPricesAndProtectsEntryPricing() {
        var remote = snapshot("P", 1);
        var detail = remote.detail();
        var priced = detail.variants().getFirst().withPrices(new BigDecimal("678.90"), new BigDecimal("234.56"));
        var unexpected = new ProductSyncClient.Snapshot(
            new Detail(detail.product(), List.of(priced), detail.images(), true), remote.images());
        assertEquals("INVALID_SOURCE_PRODUCT", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(unexpected)).getMessage());
        apply(remote);
        assertNull(products.detail("P").variants().getFirst().factoryPrice());
        var update = new Input("P", 1, detail.product().name(), "TB", "", "MODEL-P", List.of(priced),
            List.of(new ImageInput("I-P", null, null)));
        transaction.executeWithoutResult(status -> products.save(new SaveRequest(UUID.randomUUID(), List.of(update))));
        assertEquals("LOCAL_PRODUCT_CONFLICT", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(snapshot("P", 2))).getMessage());
        var local = products.detail("P").variants().getFirst();
        assertEquals(priced.referencePrice(), local.referencePrice());
        assertEquals(priced.factoryPrice(), local.factoryPrice());
    }

    @Test
    void staleProductEntryFlagDoesNotAuthorizeSalespeopleOrDealerStaffToSync() {
        jdbc.update("update office_user set role='USER',source='FACTORY_SALES',product_entry_enabled=true where user_id='WRITER'");
        assertEquals("LOCAL_ACTOR_UNAVAILABLE", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(snapshot("P", 1))).getMessage());
        jdbc.update("update office_user set source='DEALER_STAFF' where user_id='WRITER'");
        assertEquals("LOCAL_ACTOR_UNAVAILABLE", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(snapshot("P", 1))).getMessage());
    }

    @Test
    void localEditIsNotOverwritten() {
        apply(snapshot("P", 1));
        jdbc.update("update office_product set name='本机修改', revision=2, updated_at=now()");
        assertEquals("LOCAL_PRODUCT_CONFLICT", assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 3))).getMessage());
        assertEquals("本机修改", jdbc.queryForObject("select name from office_product", String.class));
    }

    @Test
    void existingUntrackedProductsAndDuplicateModelsArePreserved() {
        apply(snapshot("P", 1));
        jdbc.execute("truncate office_product_sync_state");
        assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 2)));
        var next = snapshot("NEW", 1);
        var p = next.detail().product();
        var duplicate = new Summary(p.id(), p.revision(), p.name(), p.categoryCode(), p.factoryCode(), "MODEL-P");
        assertEquals("LOCAL_MODEL_CONFLICT", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(new ProductSyncClient.Snapshot(new Detail(duplicate, next.detail().variants(), next.detail().images(), true), next.images()))).getMessage());
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product", Integer.class));
    }

    @Test
    void verifiedLinkUpdatesTheLocalProductAndItsExistingVariantAndImageIds() {
        apply(snapshot("P", 3));
        jdbc.update("""
            update office_product_sync_state set product_id = 'SOURCE', local_product_id = 'P', source_revision = 1,
                local_variant_ids = '{"V-SOURCE":"V-P"}', local_image_ids = '{"I-SOURCE":"I-P"}'
            """);
        var source = snapshot("SOURCE", 2, new BigDecimal("1400"), new BigDecimal("222.22"));
        var product = source.detail().product();
        var matchingModel = new Summary(product.id(), product.revision(), product.name(), product.categoryCode(), product.factoryCode(), "MODEL-P");
        var next = new ProductSyncClient.Snapshot(new Detail(matchingModel, source.detail().variants(), source.detail().images(), true), source.images());
        apply(next);
        apply(next);
        assertEquals("P", jdbc.queryForObject("select product_id from office_product", String.class));
        assertEquals(4, jdbc.queryForObject("select revision from office_product", Integer.class));
        assertEquals("V-P", jdbc.queryForObject("select variant_id from office_product_variant where active", String.class));
        assertEquals(new BigDecimal("222.22"), jdbc.queryForObject("select reference_price from office_product_variant where active", BigDecimal.class));
        assertEquals("I-P", jdbc.queryForObject("select image_id from office_product_image where position is not null", String.class));
        assertFalse(store.needsSync("SOURCE", 2));
        jdbc.update("update office_product set revision = 5");
        var updated = new Summary(product.id(), 3, product.name(), product.categoryCode(), product.factoryCode(), "MODEL-P");
        assertEquals("LOCAL_PRODUCT_CONFLICT", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(new ProductSyncClient.Snapshot(new Detail(updated, next.detail().variants(), next.detail().images(), true), next.images()))).getMessage());
    }

    @Test
    void childIdsCannotBeReassigned() {
        apply(snapshot("P", 1));
        var next = snapshot("NEW", 1);
        var old = snapshot("P", 1);
        assertEquals("LOCAL_CHILD_ID_CONFLICT", assertThrows(ProductSyncClient.SyncException.class,
            () -> apply(new ProductSyncClient.Snapshot(new Detail(next.detail().product(), old.detail().variants(), List.of(), true), List.of()))).getMessage());
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product", Integer.class));
    }

    @Test
    void revokedLocalActorAndInvalidGeometryAreRejected() {
        jdbc.update("update office_user set status='disabled' where user_id='WRITER'");
        assertEquals("LOCAL_ACTOR_UNAVAILABLE", assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 1))).getMessage());
        jdbc.update("update office_user set status='active' where user_id='WRITER'");
        assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 1, BigDecimal.ZERO, BigDecimal.ONE)));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product", Integer.class));
    }

    @Test
    void lateDatabaseFailureRollsBackAllProductRows() {
        jdbc.execute("alter table office_product_image add constraint reject_fixture check (media_type <> 'image/png')");
        try {
            assertThrows(RuntimeException.class, () -> apply(snapshot("P", 1)));
            assertEquals(0, jdbc.queryForObject("select count(*) from office_product", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from office_product_variant", Integer.class));
            assertEquals(0, jdbc.queryForObject("select count(*) from office_product_sync_state", Integer.class));
        } finally { jdbc.execute("alter table office_product_image drop constraint reject_fixture"); }
    }

    @Test
    void quotaAndSourceRollbackAreBlocked() {
        apply(snapshot("P", 2));
        assertEquals("SOURCE_REVISION_REGRESSED", assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 1))).getMessage());
        jdbc.update("""
            insert into office_product select 'FULL-' || n, workspace_id, name, category_code, factory_code,
                'FULL-' || n, revision, created_by, updated_by, updated_at
            from office_product cross join generate_series(1,4999) n
            """);
        assertEquals("LOCAL_PRODUCT_CAPACITY", assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("NEW", 1))).getMessage());
    }

    @Test
    void failuresRetryWithoutLosingAppliedCheckpointAndJobBackoffSurvivesRestart() {
        apply(snapshot("P", 1));
        store.failedProduct("P", "LOCAL_PRODUCT_CONFLICT");
        assertFalse(store.needsSync("P", 2));
        jdbc.update("update office_product_sync_state set next_attempt_at=now()-interval '1 second'");
        assertTrue(store.needsSync("P", 2));
        assertEquals(1, jdbc.queryForObject("select source_revision from office_product_sync_state", Integer.class));
        assertTrue(store.beginRun());
        store.finishRun(true, "SOURCE_UNAVAILABLE");
        assertFalse(store.beginRun());
        jdbc.update("update office_product_sync_run set next_attempt_at=now()-interval '1 second'");
        assertTrue(store.beginRun());
        store.finishRun(false, null);
        assertEquals("OK", store.status().get("run") instanceof java.util.Map<?, ?> run ? run.get("status") : "missing");
    }

    @Test
    void tombstonedProductIsNotRecreated() {
        apply(snapshot("P", 1));
        jdbc.update("update office_product_sync_state set deleted_at = now() where source='test' and product_id='P'");
        jdbc.update("delete from office_product_image where product_id='P'");
        jdbc.update("delete from office_product_variant where product_id='P'");
        jdbc.update("delete from office_product where product_id='P'");
        assertFalse(store.needsSync("P", 2));
        apply(snapshot("P", 2));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product where product_id='P'", Integer.class));
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from office_product_sync_state where product_id='P' and deleted_at is not null
            """, Integer.class));
    }

    @Test
    void migrationTombstonesProductsDeletedBeforeThisFix() throws Exception {
        apply(snapshot("P", 1));
        jdbc.update("delete from office_product_image where product_id='P'");
        jdbc.update("delete from office_product_variant where product_id='P'");
        jdbc.update("delete from office_product where product_id='P'");
        try (var connection = database.getConnection()) {
            ScriptUtils.executeSqlScript(connection,
                new ClassPathResource("db/migrations/20261207_office_product_sync_tombstone.sql"));
        }
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from office_product_sync_state where product_id='P' and deleted_at is not null
            """, Integer.class));
        assertFalse(store.needsSync("P", 2));
        apply(snapshot("P", 2));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product where product_id='P'", Integer.class));
    }

    @Test
    void legacyCheckpointMigrationIsIdempotentAndPreservesEditProtection() throws Exception {
        apply(snapshot("P", 1));
        jdbc.execute("create table office_dev_product_sync(source text, workspace_id text, product_id text, version jsonb, synced_at timestamptz)");
        jdbc.update("insert into office_dev_product_sync select 'test',workspace_id,product_id,jsonb_build_array(revision,updated_at),now() from office_product");
        jdbc.execute("truncate office_product_sync_state");
        jdbc.update("update office_product set revision=2, updated_at=now(), name='本机修改'");
        for (int i = 0; i < 2; i++) {
            try (var connection = database.getConnection()) {
                ScriptUtils.executeSqlScript(connection, new EncodedResource(new ClassPathResource("db/migrations/20261201_office_product_sync.sql")),
                    false, false, "--", ScriptUtils.EOF_STATEMENT_SEPARATOR, "/*", "*/");
            }
        }
        assertNull(jdbc.queryForObject("select to_regclass('office_dev_product_sync')::text", String.class));
        assertEquals("LOCAL_PRODUCT_CONFLICT", assertThrows(ProductSyncClient.SyncException.class, () -> apply(snapshot("P", 3))).getMessage());
    }
}
