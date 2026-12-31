package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.support.TransactionTemplate;

import java.io.ByteArrayOutputStream;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.List;
import java.util.UUID;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class LocalProductImportPostgresTest {
    static DriverManagerDataSource admin;
    static String schema;
    static JdbcTemplate jdbc;
    static TransactionTemplate transaction;
    LocalProductService service;
    OfficeCatalogAccess access;
    WorkbookPreviewCache cache;

    @BeforeAll static void setup() {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        admin = new DriverManagerDataSource(url, user, password);
        schema = "import_existing_" + UUID.randomUUID().toString().replace("-", "");
        new JdbcTemplate(admin).execute("create schema " + schema);
        var database = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        new SchemaInitializer(database).init();
        jdbc = new JdbcTemplate(database);
        transaction = new TransactionTemplate(new DataSourceTransactionManager(database));
        jdbc.update("insert into office_user(user_id, username, password_hash, display_name, role) values ('WRITER','writer','unused','导入测试','DEALER')");
        jdbc.update("insert into office_workspace(workspace_id,name,owner_user_id,dealer_slot_no) values ('W','导入测试','WRITER',1)");
        jdbc.update("update office_user set workspace_id='W' where user_id='WRITER'");
    }

    @AfterAll static void cleanup() {
        if (admin != null && schema != null) new JdbcTemplate(admin).execute("drop schema " + schema + " cascade");
    }

    @BeforeEach void reset() {
        jdbc.execute("truncate office_product_image, office_product_variant, office_product, office_product_outbox cascade");
        var users = mock(CurrentUserService.class);
        var writer = new OfficeUser();
        writer.setWorkspaceId("W"); writer.setUserId("WRITER"); writer.setRole("DATA_ENTRY");
        when(users.currentUser()).thenReturn(writer);
        access = mock(OfficeCatalogAccess.class);
        cache = new WorkbookPreviewCache();
        service = new LocalProductService(jdbc, new ObjectMapper(), users, access, cache, mock(LocalCatalogReader.class),
            new ProductSyncProperties());
    }

    @AfterEach void closePreview() { cache.shutdown(); }

    Input product(String model) {
        return new Input(null, null, "商品 " + model, "TB", null, model,
            List.of(new Variant(null, "标准", new BigDecimal("1200"), new BigDecimal("600"), null,
                null, "胡桃", "板材", new BigDecimal("321.50"))), List.of());
    }
    List<Saved> save(SaveRequest request) { return transaction.execute(status -> service.save(request)); }
    Saved add(String model) { return save(new SaveRequest(UUID.randomUUID(), List.of(product(model)))).getFirst(); }
    String snapshot(String id) {
        return jdbc.queryForObject("select row_to_json(p)::text from office_product p where product_id=?", String.class, id)
            + jdbc.queryForObject("select json_agg(v order by variant_id)::text from office_product_variant v where product_id=?", String.class, id)
            + jdbc.queryForObject("select json_agg(i order by image_id)::text from office_product_image i where product_id=?", String.class, id);
    }

    @Test void skipsExistingAndPreservesProductAndVariantsAndPrice() {
        var old = add("13MYM004");
        jdbc.update("insert into office_product_image(image_id,workspace_id,product_id,media_type,content,position) values ('OLD-IMAGE','W',?,'image/png',?,0)",
            old.id(), java.util.Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1EAAAAASUVORK5CYII="));
        String before = snapshot(old.id());
        var saved = save(new SaveRequest(UUID.randomUUID(), List.of(product("13MYM004"), product("NEW")), null, true));
        assertEquals(List.of("商品 NEW"), saved.stream().map(Saved::name).toList());
        assertEquals(before, snapshot(old.id()));
        assertEquals(2L, service.capacity().used());
    }

    @Test void administratorReadsProductsAndBatchReceiptsOnlyInTheSelectedWorkspace() {
        var product = add("ADMIN-FIXTURE");
        byte[] image = {1, 2, 3};
        var importId = UUID.randomUUID();
        String reviewId = UUID.randomUUID().toString();
        jdbc.update("insert into office_product_image(image_id,workspace_id,product_id,media_type,content,position) values ('ADMIN-IMAGE','W',?,'image/png',?,0)",
            product.id(), image);
        jdbc.update("""
            update office_product_outbox set import_workbook_id=?, import_file_name='供应商.xlsx', import_file_bytes=123,
                state='DELIVERED', review_id=? where workspace_id='W'
            """, importId, reviewId);
        var users = mock(CurrentUserService.class);
        var administrator = new OfficeUser();
        administrator.setIsSystemAdmin(true);
        when(users.currentUser()).thenReturn(administrator);
        var workspaces = mock(OfficeWorkspaceMapper.class);
        when(workspaces.selectById("W")).thenReturn(new OfficeWorkspace());
        when(workspaces.selectById("OTHER")).thenReturn(new OfficeWorkspace());
        var query = new NamedParameterJdbcTemplate(jdbc);
        var products = new LocalProductService(jdbc, new ObjectMapper(), users, access, cache, new LocalCatalogReader(query),
            new ProductSyncProperties());
        var controller = new AdminLocalProductController(users, workspaces, products, new LocalProductImportHistory(users, query));

        assertEquals(List.of(product.id()), controller.list("W", 1, "ADMIN-FIXTURE").getData().products().stream().map(CatalogItem::id).toList());
        assertTrue(controller.list("OTHER", 1, "").getData().products().isEmpty());
        var detail = controller.detail("W", product.id()).getData();
        assertFalse(detail.canWrite());
        assertEquals(new BigDecimal("321.50"), detail.variants().getFirst().referencePrice());
        assertArrayEquals(image, controller.image("W", "ADMIN-IMAGE").getBody());
        assertEquals(importId, controller.imports("W", 1, "供应商").getData().records().getFirst().id());
        var imported = controller.importDetail("W", importId).getData();
        assertEquals(List.of(product), imported.products());
        assertEquals(reviewId, imported.deliveries().getFirst().reviewId());
        assertEquals("DELIVERED", imported.deliveries().getFirst().state());
        assertEquals(product.id(), products.detail(product.id()).product().id());
        assertFalse(products.detail(product.id()).canWrite());
        assertArrayEquals(image, products.image("ADMIN-IMAGE").content());
        assertEquals(List.of(product.id()), products.catalogItems(List.of(product.id())).stream().map(CatalogItem::id).toList());
        assertThrows(BusinessException.class, () -> controller.detail("OTHER", product.id()));
        assertThrows(BusinessException.class, () -> controller.image("OTHER", "ADMIN-IMAGE"));
        assertThrows(BusinessException.class, () -> controller.importDetail("OTHER", importId));
        assertThrows(AccessDeniedException.class, () -> products.save(new SaveRequest(UUID.randomUUID(), List.of(product("NEW")))));

        var owner = new OfficeUser();
        owner.setRole("DEALER");
        owner.setWorkspaceId("W");
        when(users.currentUser()).thenReturn(owner);
        assertThrows(AccessDeniedException.class, () -> controller.list("W", 1, ""));
        assertThrows(AccessDeniedException.class, () -> controller.detail("W", product.id()));
        assertThrows(AccessDeniedException.class, () -> controller.image("W", "ADMIN-IMAGE"));
        assertThrows(AccessDeniedException.class, () -> controller.imports("W", 1, ""));
        assertThrows(AccessDeniedException.class, () -> controller.importDetail("W", importId));
        owner.setWorkspaceId("OTHER");
        assertTrue(products.catalogItems(List.of(product.id())).isEmpty());
        assertThrows(BusinessException.class, () -> products.detail(product.id()));
        assertThrows(BusinessException.class, () -> products.image("ADMIN-IMAGE"));
    }

    @Test void replayReturnsOriginalNewProductsAndEmptyReplayStaysEmpty() {
        add("OLD");
        var request = new SaveRequest(UUID.randomUUID(), List.of(product("OLD"), product("NEW")), null, true);
        var first = save(request);
        assertEquals(first, save(request));
        assertEquals(2L, service.capacity().used());
        when(access.boundFactoryCode("W")).thenReturn("");
        var repeated = new SaveRequest(UUID.randomUUID(), List.of(product("OLD")), null, true);
        assertTrue(save(repeated).isEmpty());
        assertTrue(save(repeated).isEmpty());
        assertNull(jdbc.queryForObject("select payload from office_product_outbox where batch_id=?", String.class, repeated.batchId()));
        assertThrows(BusinessException.class, () -> save(new SaveRequest(request.batchId(), request.products(), null, false)));
    }

    @Test void duplicatesDoNotConsumeTheLastCapacitySlot() {
        jdbc.update("insert into office_product(product_id,workspace_id,name,category_code,factory_code,factory_model,revision,created_by,updated_by) select 'P'||n,'W','占位','TB','','M'||n,1,'WRITER','WRITER' from generate_series(1,4999) n");
        var saved = save(new SaveRequest(UUID.randomUUID(), List.of(product("M1"), product("LAST")), null, true));
        assertEquals(1, saved.size());
        assertEquals(5000L, service.capacity().used());
        assertTrue(save(new SaveRequest(UUID.randomUUID(), List.of(product("LAST")), null, true)).isEmpty());
        assertThrows(BusinessException.class, () -> save(new SaveRequest(UUID.randomUUID(), List.of(product("OVER")), null, true)));
    }

    @Test void repeatedModelsWithinBatchAreSkippedAndManualSaveStillRejectsDuplicates() {
        assertEquals(1, save(new SaveRequest(UUID.randomUUID(), List.of(product("M1"), product(" M1 ")), null, true)).size());
        assertThrows(BusinessException.class, () -> add("M1"));
        var old = add("EDIT");
        var edit = new Input(old.id(), old.revision(), "改名", "TB", null, "EDIT", product("EDIT").variants(), List.of());
        assertThrows(BusinessException.class, () -> save(new SaveRequest(UUID.randomUUID(), List.of(edit), null, true)));
    }

    @Test void invalidNewProductRollsBackTheBatch() {
        var invalid = new Input(null, null, "错误", "TB", null, "INVALID", List.of(), List.of());
        assertThrows(BusinessException.class, () -> save(new SaveRequest(UUID.randomUUID(), List.of(product("NEW"), invalid), null, true)));
        assertEquals(0L, service.capacity().used());
    }

    @Test void previewReportsExistingModelsAndSaveRechecksAfterAnotherImport() throws Exception {
        add("OLD");
        var workbook = new LocalProductWorkbook(service, cache);
        byte[] bytes;
        try (var excel = new XSSFWorkbook(new java.io.ByteArrayInputStream(workbook.template())); var output = new ByteArrayOutputStream()) {
            var sheet = excel.getSheetAt(0);
            int row = 1;
            for (String model : List.of("OLD", "LATE", "NEW")) {
                var cells = sheet.createRow(row++);
                var values = List.of("商品 " + model, "TB", model, "标准", "1200", "600");
                for (int c = 0; c < values.size(); c++) cells.createCell(c).setCellValue(values.get(c));
            }
            excel.write(output); bytes = output.toByteArray();
        }
        var preview = workbook.preview(new MockMultipartFile("file", "商品.xlsx", "application/octet-stream", bytes), null, true);
        assertEquals(List.of("OLD"), preview.existingModels());
        add("LATE");
        var request = new SaveRequest(UUID.randomUUID(), preview.products(), preview.previewId(), true);
        assertEquals(List.of("商品 NEW"), save(request).stream().map(Saved::name).toList());
        assertEquals(3L, service.capacity().used());
        var savedJson = jdbc.queryForObject("select result::text from office_product_outbox where batch_id=?", String.class, request.batchId());
        assertEquals(1, new ObjectMapper().readTree(savedJson).size());
    }

    @Test void factoryAndWorkspaceMatchingFollowExistingUniquenessRule() {
        add("SAME");
        when(access.boundFactoryCode("W")).thenReturn("FC");
        assertEquals(1, save(new SaveRequest(UUID.randomUUID(), List.of(product("SAME")), null, true)).size());
        assertEquals(List.of("SAME"), service.existingModels("W", "FC"));
        assertTrue(service.existingModels("OTHER", null).isEmpty());
    }

    @Test void legacyPreviewRequestHashJsonKeepsItsOriginalShape() throws Exception {
        var request = new SaveRequest(UUID.randomUUID(), List.of(product("M")), UUID.randomUUID());
        var json = new ObjectMapper().valueToTree(request);
        assertFalse(json.has("skipExisting"));
        assertEquals(3, json.size());
    }

    @Test void replaysReceiptsFromBeforeProductLevelsAndRejectsAChangedLevel() throws Exception {
        var mapper = new ObjectMapper();
        var input = product("OLD-RECEIPT");
        var receipt = List.of(new Saved("OLD-ID", 1, input.name()));
        var requests = List.of(
            new SaveRequest(UUID.randomUUID(), List.of(input)),
            new SaveRequest(UUID.randomUUID(), List.of(input), UUID.randomUUID()),
            new SaveRequest(UUID.randomUUID(), List.of(input), null, true));
        for (var request : requests) {
            Object hashed = request.previewId() == null && !request.skipExisting()
                ? List.of(service.normalize(input, null)) : request;
            String oldJson = mapper.writeValueAsString(hashed).replace(",\"productLevel\":null", "");
            String oldHash = HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                .digest(oldJson.getBytes(StandardCharsets.UTF_8)));
            jdbc.update("""
                insert into office_product_outbox(workspace_id, batch_id, actor_id, request_hash, result)
                values ('W', ?, 'WRITER', ?, cast(? as jsonb))
                """, request.batchId(), oldHash, mapper.writeValueAsString(receipt));

            assertEquals(receipt, save(request));
            var leveled = new Input(input.id(), input.revision(), input.name(), input.categoryCode(),
                input.factoryCode(), input.factoryModel(), input.variants(), input.images(), "B");
            var changed = new SaveRequest(request.batchId(), List.of(leveled), request.previewId(), request.skipExisting());
            assertEquals(409, assertThrows(BusinessException.class, () -> save(changed)).getCode());
        }
        assertEquals(0L, service.capacity().used());
    }
}
