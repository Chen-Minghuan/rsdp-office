package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.Input;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.SaveRequest;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.SHELF_OFF;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.SHELF_ON;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.ShelfProduct;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.ShelfRequest;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.ShelfResult;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.Variant;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class LocalProductShelfPostgresTest {
    static DriverManagerDataSource admin;
    static String schema;
    static JdbcTemplate jdbc;
    static TransactionTemplate transaction;
    LocalProductService service;

    @BeforeAll
    static void setup() {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        admin = new DriverManagerDataSource(url, user, password);
        schema = "shelf_" + UUID.randomUUID().toString().replace("-", "");
        new JdbcTemplate(admin).execute("create schema " + schema);
        var database = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        new SchemaInitializer(database).init();
        jdbc = new JdbcTemplate(database);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(database));
        jdbc.update("insert into office_user(user_id, username, password_hash, display_name, role) values ('WRITER','writer','unused','上下架测试','DEALER')");
        jdbc.update("insert into office_workspace(workspace_id,name,owner_user_id,dealer_slot_no) values ('W','上下架测试','WRITER',1)");
        jdbc.update("update office_user set workspace_id='W' where user_id='WRITER'");
    }

    @AfterAll
    static void cleanup() {
        if (admin != null && schema != null) new JdbcTemplate(admin).execute("drop schema " + schema + " cascade");
    }

    @BeforeEach
    void reset() {
        jdbc.execute("truncate office_product_image, office_product_variant, office_product, office_product_shelf_batch, office_product_outbox, office_audit_log, office_product_sync_state cascade");
        var users = mock(CurrentUserService.class);
        var writer = new OfficeUser();
        writer.setWorkspaceId("W");
        writer.setUserId("WRITER");
        writer.setRole("DEALER");
        when(users.currentUser()).thenReturn(writer);
        service = new LocalProductService(jdbc, new ObjectMapper(), users, mock(OfficeCatalogAccess.class),
            mock(WorkbookPreviewCache.class), mock(LocalCatalogReader.class), new ProductSyncProperties());
    }

    @Test
    void singleOffBumpsRevisionOnceAndReplayIsIdempotent() {
        add("A", 3, SHELF_ON);
        var request = new ShelfRequest(UUID.randomUUID(), SHELF_OFF, List.of(new ShelfProduct("A", 3)));
        var first = shelf(request);
        assertEquals(1, first.products().size());
        assertEquals(4, first.products().getFirst().revision());
        assertEquals(SHELF_OFF, status("A"));
        assertEquals(4, revision("A"));

        var replay = shelf(request);
        assertEquals(first, replay);
        assertEquals(4, revision("A"));
        assertEquals(1L, auditCount("A"));
    }

    @Test
    void staleRevisionRejectsTheWholeBatch() {
        add("A", 3, SHELF_ON);
        add("B", 5, SHELF_ON);
        var request = new ShelfRequest(UUID.randomUUID(), SHELF_OFF,
            List.of(new ShelfProduct("A", 3), new ShelfProduct("B", 4)));
        var error = assertThrows(BusinessException.class, () -> shelf(request));
        assertTrue(error.getMessage().contains("本次未下架任何商品"));
        assertEquals(SHELF_ON, status("A"));
        assertEquals(SHELF_ON, status("B"));
        assertEquals(3, revision("A"));
        assertEquals(5, revision("B"));
    }

    @Test
    void alreadyOffProductsAreIdempotentSuccessWithMixedBatch() {
        add("A", 3, SHELF_ON);
        add("B", 5, SHELF_OFF);
        add("C", 2, SHELF_ON);
        var request = new ShelfRequest(UUID.randomUUID(), SHELF_OFF,
            List.of(new ShelfProduct("C", 2), new ShelfProduct("A", 3), new ShelfProduct("B", 99)));
        var result = shelf(request);
        assertEquals(List.of(3, 4, 5), result.products().stream().map(p -> p.revision()).toList());
        assertEquals(SHELF_OFF, status("A"));
        assertEquals(SHELF_OFF, status("B"));
        assertEquals(SHELF_OFF, status("C"));
        assertEquals(2L, auditCount("A") + auditCount("C"));
    }

    @Test
    void duplicateIdsAndMissingProductRejectWholeBatch() {
        add("A", 3, SHELF_ON);
        assertThrows(BusinessException.class, () -> shelf(new ShelfRequest(UUID.randomUUID(), SHELF_OFF,
            List.of(new ShelfProduct("A", 3), new ShelfProduct("A", 3)))));
        var missing = assertThrows(BusinessException.class, () -> shelf(new ShelfRequest(UUID.randomUUID(), SHELF_OFF,
            List.of(new ShelfProduct("A", 3), new ShelfProduct("X", 1)))));
        assertEquals(404, missing.getCode());
        assertEquals(SHELF_ON, status("A"));
        assertEquals(3, revision("A"));
    }

    @Test
    void sameBatchIdWithDifferentContentIsRejected() {
        add("A", 3, SHELF_ON);
        add("B", 4, SHELF_ON);
        UUID batchId = UUID.randomUUID();
        shelf(new ShelfRequest(batchId, SHELF_OFF, List.of(new ShelfProduct("A", 3))));
        var error = assertThrows(BusinessException.class, () -> shelf(new ShelfRequest(batchId, SHELF_OFF,
            List.of(new ShelfProduct("B", 4)))));
        assertEquals(409, error.getCode());
    }

    @Test
    void batchLimitIsEnforced() {
        add("A", 3, SHELF_ON);
        List<ShelfProduct> products = new ArrayList<>();
        for (int i = 0; i < 101; i++) products.add(new ShelfProduct("A", 3));
        var error = assertThrows(BusinessException.class, () -> shelf(new ShelfRequest(UUID.randomUUID(), SHELF_OFF, products)));
        assertTrue(error.getMessage().contains("100"));
    }

    @Test
    void onRequiresActiveVariantAndOffDoesNot() {
        add("A", 2, SHELF_OFF);
        var error = assertThrows(BusinessException.class, () -> shelf(new ShelfRequest(UUID.randomUUID(), SHELF_ON,
            List.of(new ShelfProduct("A", 2)))));
        assertTrue(error.getMessage().contains("没有有效规格"));

        jdbc.update("insert into office_product_variant(variant_id, workspace_id, product_id, display_name, width_mm, depth_mm, position, active) values ('V-A','W','A','标准',1200,600,0,true)");
        var result = shelf(new ShelfRequest(UUID.randomUUID(), SHELF_ON, List.of(new ShelfProduct("A", 2))));
        assertEquals(SHELF_ON, result.products().getFirst().shelfStatus());
        assertEquals(3, result.products().getFirst().revision());
    }

    @Test
    void deleteKeepsTombstoneForSyncedProduct() {
        add("A", 3, SHELF_OFF);
        jdbc.update("insert into office_product_sync_state(source, workspace_id, product_id, status) values ('office-test','W','A','SYNCED')");
        transaction.executeWithoutResult(status -> service.delete("A"));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product where product_id='A'", Integer.class));
        assertEquals(1, jdbc.queryForObject("""
            select count(*) from office_product_sync_state
            where source='office-test' and workspace_id='W' and product_id='A' and deleted_at is not null
            """, Integer.class));
    }

    @Test
    void staleSaveAfterShelfOffIsRejected() {
        add("A", 3, SHELF_ON);
        shelf(new ShelfRequest(UUID.randomUUID(), SHELF_OFF, List.of(new ShelfProduct("A", 3))));
        var input = new Input("A", 3, "旧页面商品", "TB", "", "M-A",
            List.of(new Variant(null, "标准", new BigDecimal("1200"), new BigDecimal("600"), null, null, null, null, null)),
            List.of());
        var error = assertThrows(BusinessException.class, () -> transaction.execute(status ->
            service.save(new SaveRequest(UUID.randomUUID(), List.of(input)))));
        assertEquals(409, error.getCode());
        assertEquals("商品 A", jdbc.queryForObject("select name from office_product where product_id='A'", String.class));
    }

    private void add(String id, int revision, String shelf) {
        jdbc.update("""
            insert into office_product(product_id, workspace_id, name, category_code, factory_code, factory_model,
                revision, created_by, updated_by, shelf_status)
            values (?, 'W', ?, 'TB', '', ?, ?, 'WRITER', 'WRITER', ?)
            """, id, "商品 " + id, "M-" + id, revision, shelf);
    }

    private ShelfResult shelf(ShelfRequest request) {
        return transaction.execute(status -> service.shelf(request));
    }

    private String status(String id) {
        return jdbc.queryForObject("select shelf_status from office_product where product_id=?", String.class, id);
    }

    private int revision(String id) {
        return jdbc.queryForObject("select revision from office_product where product_id=?", Integer.class, id);
    }

    private long auditCount(String targetId) {
        return jdbc.queryForObject("select count(*) from office_audit_log where target_id=? and action='PRODUCT_SHELF_CHANGED'",
            Long.class, targetId);
    }
}
