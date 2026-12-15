package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import com.rsdp.officeproduct.importer.service.DictService;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class SharedDealerCatalogPostgresTest {
    static DriverManagerDataSource admin;
    static String schema;
    static JdbcTemplate jdbc;
    static TransactionTemplate transaction;
    static LocalCatalogReader reader;
    CurrentUserService users;
    OfficeCatalogAccess binding;
    LocalProductService products;
    static final byte[] PNG = Base64.getDecoder().decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1EAAAAASUVORK5CYII=");

    @BeforeAll static void setup() {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        admin = new DriverManagerDataSource(url, user, password);
        schema = "shared_dealer_" + UUID.randomUUID().toString().replace("-", "");
        new JdbcTemplate(admin).execute("create schema " + schema);
        var database = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        new SchemaInitializer(database).init();
        jdbc = new JdbcTemplate(database);
        reader = new LocalCatalogReader(new NamedParameterJdbcTemplate(jdbc));
        transaction = new TransactionTemplate(new DataSourceTransactionManager(database));
        int slot = 0;
        for (String workspace : List.of("A", "B", "C", "F")) {
            jdbc.update("insert into office_user(user_id,username,password_hash,display_name,role) values (?,?, 'unused',?,'DEALER')",
                "OWNER-" + workspace, "owner-" + workspace, workspace);
            jdbc.update("insert into office_workspace(workspace_id,name,owner_user_id,dealer_slot_no,workspace_type) values (?,?,?,?,?)",
                workspace, workspace, "OWNER-" + workspace, ++slot, workspace.equals("F") ? "FACTORY" : "DEALER");
            jdbc.update("update office_user set workspace_id=? where user_id=?", workspace, "OWNER-" + workspace);
        }
        jdbc.update("insert into office_user(user_id,username,password_hash,display_name,role,workspace_id) values ('MEMBER','member','unused','只读成员','USER','B')");
    }

    @AfterAll static void cleanup() {
        if (admin != null && schema != null) new JdbcTemplate(admin).execute("drop schema " + schema + " cascade");
    }

    @BeforeEach void reset() {
        jdbc.execute("truncate office_product, office_product_outbox, office_product_shelf_batch, office_product_sync_state, office_audit_log cascade");
        users = mock(CurrentUserService.class);
        binding = mock(OfficeCatalogAccess.class);
        products = service(users);
        login("B");
        add("A", "PA", "MODEL-A");
        add("B", "PB", "MODEL-B");
        add("F", "PF", "MODEL-F");
    }

    LocalProductService service(CurrentUserService session) {
        return new LocalProductService(jdbc, new ObjectMapper(), session, binding, mock(WorkbookPreviewCache.class), reader, new ProductSyncProperties());
    }

    void login(String workspace) {
        var user = new OfficeUser();
        user.setUserId("OWNER-" + workspace); user.setWorkspaceId(workspace); user.setRole("DEALER"); user.setDisplayName(workspace);
        when(users.currentUser()).thenReturn(user);
    }

    void add(String workspace, String id, String model) {
        jdbc.update("insert into office_product(product_id,workspace_id,name,category_code,factory_code,factory_model,revision,created_by,updated_by) values (?,?,?,'TB','',?,1,?,?)",
            id, workspace, "办公桌 " + id, model, "OWNER-" + workspace, "OWNER-" + workspace);
        jdbc.update("insert into office_product_variant(variant_id,workspace_id,product_id,display_name,width_mm,depth_mm,color_text,reference_price,position) values (?,?,?,'标准',1200,600,'胡桃色',320,0)",
            "V-" + id, workspace, id);
        jdbc.update("insert into office_product_image(image_id,workspace_id,product_id,media_type,content,position) values (?,?,?,'image/png',?,0)",
            "IMG-" + id, workspace, id, PNG);
    }

    SaveRequest edit(String id, String name) {
        var detail = products.detail(id);
        return new SaveRequest(UUID.randomUUID(), List.of(new Input(id, detail.product().revision(), name, "TB", "",
            detail.product().factoryModel(), detail.variants(), detail.images().stream().map(i -> new ImageInput(i.id(), null, null)).toList())));
    }

    SaveRequest fresh(String model) {
        return new SaveRequest(UUID.randomUUID(), List.of(new Input(null, null, "新增 " + model, "TB", "", model,
            List.of(new Variant(null, "标准", new BigDecimal("1200"), new BigDecimal("600"), null, null, "胡桃色", "板材", null)), List.of())));
    }

    private SaveRequest pricedEdit(String product, BigDecimal sale, BigDecimal factory) {
        var original = edit(product, "资料修改").products().getFirst();
        var variant = original.variants().getFirst().withPrices(sale, factory);
        return new SaveRequest(UUID.randomUUID(), List.of(new Input(product, original.revision(), original.name(),
            original.categoryCode(), original.factoryCode(), original.factoryModel(), List.of(variant), original.images())));
    }

    @Test void onlyDedicatedEntryMaySetBothPricesAndSharedCatalogHidesCosts() throws Exception {
        var actor = users.currentUser();
        actor.setUserId("MEMBER");
        actor.setRole("DATA_ENTRY");
        var sale = new BigDecimal("1088.30");
        var cost = new BigDecimal("653.05");
        var write = pricedEdit("PA", sale, cost);
        transaction.executeWithoutResult(status -> products.save(write));
        var stored = products.detail("PA").variants().getFirst();
        assertEquals(cost, stored.factoryPrice());
        assertEquals(sale, stored.referencePrice());
        assertEquals(sale, products.list(1, "MODEL-A").products().getFirst().minReferencePrice());
        assertNull(products.detailInWorkspace("A", "PA", false).variants().getFirst().factoryPrice());
        assertFalse(jdbc.queryForObject("select coalesce(bool_or(payload::text like '%653.05%'),false) from office_product_outbox", Boolean.class));
        assertThrows(BusinessException.class, () -> transaction.executeWithoutResult(status ->
            products.save(pricedEdit("PA", sale, new BigDecimal("1.005")))));

        actor.setRole("USER");
        actor.setProductEntryEnabled(true);
        assertFalse(products.detail("PA").canWrite());
        assertFalse(new ObjectMapper().writeValueAsString(products.detail("PA")).contains("factoryPrice"));
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status ->
            products.save(pricedEdit("PA", sale, cost))));
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status ->
            products.save(pricedEdit("PA", BigDecimal.ONE, null))));
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status ->
            products.save(pricedEdit("PA", null, null))));
        login("C");
        assertEquals(sale, products.detail("PA").variants().getFirst().referencePrice());
        assertNull(products.detail("PA").variants().getFirst().factoryPrice());
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status ->
            products.save(pricedEdit("PA", BigDecimal.ONE, null))));
        transaction.executeWithoutResult(status -> products.save(edit("PA", "不改两价")));
        assertEquals(cost, jdbc.queryForObject("select factory_price from office_product_variant where product_id='PA'", BigDecimal.class));
        assertEquals(sale, products.detail("PA").variants().getFirst().referencePrice());
        var unpriced = fresh("UNAUTHORIZED").products().getFirst();
        var attempted = new Input(null, null, unpriced.name(), unpriced.categoryCode(), null, unpriced.factoryModel(),
            List.of(unpriced.variants().getFirst().withPrices(sale, cost)), List.of());
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status ->
            products.save(new SaveRequest(UUID.randomUUID(), List.of(attempted)))));
        assertTrue(products.list(1, "UNAUTHORIZED").products().isEmpty());
    }

    @Test void revocationMigrationClearsOnlyDealerStaffFlagsAndCanRunAgain() {
        var migration = new ResourceDatabasePopulator(new ClassPathResource("db/migrations/20261211_revoke_dealer_staff_product_entry.sql"));
        transaction.executeWithoutResult(status -> {
            jdbc.update("update office_user set product_entry_enabled=true where user_id='MEMBER'");
            jdbc.update("""
                insert into office_user (user_id, username, password_hash, display_name, role, workspace_id, source, product_entry_enabled)
                values ('FACTORY-STAFF', 'factory-staff', 'unused', '工厂员工', 'USER', 'F', null, true),
                       ('ENTRY-A', 'entry-a', 'unused', '专职录入员', 'DATA_ENTRY', 'A', 'DATA_ENTRY', true)
                """);
            var db = java.util.Objects.requireNonNull(jdbc.getDataSource());
            migration.execute(db);
            migration.execute(db);
            assertFalse(Boolean.TRUE.equals(jdbc.queryForObject("select product_entry_enabled from office_user where user_id='MEMBER'", Boolean.class)));
            assertEquals(2, jdbc.queryForObject("""
                select count(*) from office_user where user_id in ('FACTORY-STAFF','ENTRY-A') and product_entry_enabled
                """, Integer.class));
            status.setRollbackOnly();
        });
    }

    @Test void missingPricesPreserveBothValuesAndOnlyEntryMayExplicitlyClear() throws Exception {
        var user = users.currentUser();
        user.setRole("DATA_ENTRY");
        user.setUserId("MEMBER");
        var sale = new BigDecimal("799.99");
        var factory = new BigDecimal("421.50");
        transaction.executeWithoutResult(status -> products.save(pricedEdit("PA", sale, factory)));
        var mapper = new ObjectMapper();
        var legacyEdit = mapper.valueToTree(pricedEdit("PA", null, null));
        assertFalse(legacyEdit.toString().contains("factoryPrice"));
        assertFalse(legacyEdit.toString().contains("referencePrice"));
        var request = mapper.treeToValue(legacyEdit, SaveRequest.class);
        transaction.executeWithoutResult(status -> products.save(request));
        var stored = products.detail("PA").variants().getFirst();
        assertEquals(sale, stored.referencePrice());
        assertEquals(factory, stored.factoryPrice());

        var clear = mapper.valueToTree(pricedEdit("PA", null, null));
        ((com.fasterxml.jackson.databind.node.ObjectNode) clear.at("/products/0/variants/0")).put("clearFactoryPrice", true);
        var clearRequest = mapper.treeToValue(clear, SaveRequest.class);
        user.setRole("USER");
        user.setProductEntryEnabled(true);
        assertThrows(AccessDeniedException.class, () -> transaction.executeWithoutResult(status -> products.save(clearRequest)));
        user.setRole("DATA_ENTRY");
        transaction.executeWithoutResult(status -> products.save(clearRequest));
        var cleared = products.detail("PA").variants().getFirst();
        assertNull(cleared.factoryPrice());
        assertEquals(sale, cleared.referencePrice());
    }

    @Test void selectedProductsAndFactoryPricesUseProjectWorkspaceAndRequireActiveListedVariants() {
        jdbc.update("update office_product_variant set factory_price=123.45 where product_id in ('PA','PF')");
        var catalog = new LocalOfficeProductCatalog(reader, users, mock(DictService.class));
        String a = LocalProductReference.reference("V-PA");
        String b = LocalProductReference.reference("V-PB");
        String f = LocalProductReference.reference("V-PF");
        var refs = Set.of(a, b, f, "PUBLIC");
        login("F");
        assertEquals(Map.of(a, new BigDecimal("123.45")), catalog.factoryPrices("B", refs));
        assertEquals(Map.of(f, new BigDecimal("123.45")), catalog.factoryPrices("F", refs));
        assertEquals(List.of(a, b), catalog.selectedForWorkspace("B", refs).stream().map(row -> row.getId()).toList());
        assertEquals(List.of(f), catalog.selectedForWorkspace("F", refs).stream().map(row -> row.getId()).toList());
        assertTrue(catalog.factoryPrices(null, refs).isEmpty());
        assertTrue(catalog.selectedForWorkspace("B", Set.of()).isEmpty());
        jdbc.update("update office_product set shelf_status='off' where product_id='PA'");
        jdbc.update("update office_product_variant set active=false where product_id='PF'");
        assertTrue(catalog.factoryPrices("B", refs).isEmpty());
        assertTrue(catalog.factoryPrices("F", refs).isEmpty());
        assertTrue(catalog.selectedForWorkspace("B", Set.of(a)).isEmpty());
    }

    @Test void dealerMembersShareBrowseDetailsImagesAndSelectionWithoutMovingRecords() {
        var scope = LocalCatalogReader.Scope.forUser(users.currentUser());
        assertEquals(Set.of("A", "B", "C"), reader.originWorkspaces(scope));
        assertEquals(Set.of("PA", "PB"), products.list(1, "").products().stream().map(CatalogItem::id).collect(java.util.stream.Collectors.toSet()));
        assertEquals(2, reader.browseCounts(scope, "办公桌", "TB", "胡桃色").matching());
        assertEquals(2, reader.counts(scope, "", "", "").total());
        assertEquals(2, reader.browseRows(scope, "", "", "", 0, 30).size());
        assertTrue(reader.suggestions(scope, "MODEL-A", "", "", 8).contains("MODEL-A"));
        assertEquals(2, reader.rows(scope, "办公桌", "", "", 0, 30).size());
        assertEquals(List.of("TB"), reader.categories(scope));
        assertEquals(List.of("胡桃色"), reader.colors(scope));
        assertEquals("PA", products.detail("PA").product().id());
        assertArrayEquals(PNG, products.image("IMG-PA").content());
        assertEquals(2, products.catalogItems(List.of("PA", "PB", "PF")).size());
        var catalog = new LocalOfficeProductCatalog(reader, users, mock(DictService.class));
        assertEquals(2, catalog.list().size());
        assertNotNull(catalog.variant(LocalProductReference.reference("PA"), "V-PA"));
        assertEquals(1, reader.scoreCandidates("B", List.of("PA"), "MODEL-A", null).size());
        assertEquals("A", jdbc.queryForObject("select workspace_id from office_product where product_id='PA'", String.class));
    }

    @Test void factoryAnonymousAndUnassignedAccountsKeepTheirAccessBoundaries() {
        login("F");
        assertEquals(List.of("PF"), products.list(1, "").products().stream().map(CatalogItem::id).toList());
        assertEquals(Set.of("F"), reader.originWorkspaces(LocalCatalogReader.Scope.forUser(users.currentUser())));
        assertThrows(BusinessException.class, () -> products.detail("PA"));
        assertThrows(BusinessException.class, () -> products.image("IMG-PA"));
        login("B");
        assertThrows(BusinessException.class, () -> products.detail("PF"));
        assertThrows(BusinessException.class, () -> products.image("IMG-PF"));
        var member = new OfficeUser(); member.setUserId("MEMBER"); member.setWorkspaceId("B"); member.setRole("USER");
        when(users.currentUser()).thenReturn(member);
        assertFalse(products.detail("PA").canWrite());
        assertThrows(AccessDeniedException.class, () -> products.save(fresh("NO-WRITE")));
        when(users.currentUser()).thenReturn(null);
        assertThrows(AccessDeniedException.class, () -> products.image("IMG-PA"));
        assertThrows(AccessDeniedException.class, () -> products.detail("PA"));
    }

    @Test void crossDealerEditsUpdateSameVariantsAndImageReferencesAndRejectStaleRevision() {
        var request = edit("PA", "共用修改");
        transaction.executeWithoutResult(status -> products.save(request));
        login("A");
        assertEquals("共用修改", products.detail("PA").product().name());
        assertEquals(2, products.detail("PA").product().revision());
        assertEquals("V-PA", products.detail("PA").variants().getFirst().id());
        assertEquals("IMG-PA", products.detail("PA").images().getFirst().id());
        assertEquals("OWNER-B", jdbc.queryForObject("select updated_by from office_product where product_id='PA'", String.class));
        assertEquals(409, assertThrows(BusinessException.class, () -> transaction.executeWithoutResult(status -> products.save(request))).getCode());
        assertEquals(3, jdbc.queryForObject("select count(*) from office_product", Integer.class));
    }

    @Test void sharedShelfChangesAndDeletePreserveHistoryAndSyncTombstone() {
        jdbc.update("insert into office_product_sync_state(source,workspace_id,product_id,status) values ('office-test','A','PA','SYNCED')");
        var request = new ShelfRequest(UUID.randomUUID(), SHELF_OFF, List.of(new ShelfProduct("PA", 1), new ShelfProduct("PB", 1)));
        transaction.executeWithoutResult(status -> products.shelf(request));
        login("C");
        assertEquals(0, products.list(1, "").products().size());
        assertEquals(2, products.list(1, "", SHELF_OFF).products().size());
        assertEquals(404, assertThrows(BusinessException.class, () -> transaction.executeWithoutResult(status -> products.shelf(
            new ShelfRequest(UUID.randomUUID(), SHELF_OFF, List.of(new ShelfProduct("PA", 2), new ShelfProduct("PF", 1)))))).getCode());
        transaction.executeWithoutResult(status -> products.delete("PA"));
        assertEquals(0, jdbc.queryForObject("select count(*) from office_product where product_id='PA'", Integer.class));
        assertTrue(jdbc.queryForObject("select deleted_at is not null from office_product_sync_state where workspace_id='A' and product_id='PA'", Boolean.class));
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product where product_id='PF' and shelf_status='on'", Integer.class));
    }

    @Test void importsAndConcurrentDealersShareModelUniquenessButKeepOriginQuota() throws Exception {
        assertTrue(products.existingModels("B", null).contains("MODEL-A"));
        assertThrows(BusinessException.class, () -> transaction.executeWithoutResult(status -> products.save(fresh("MODEL-A"))));
        assertTrue(transaction.execute(status -> products.save(new SaveRequest(UUID.randomUUID(), fresh("MODEL-A").products(), null, true))).isEmpty());
        assertEquals(1, products.capacity().used());
        var ready = new CountDownLatch(2); var go = new CountDownLatch(1);
        try (var executor = Executors.newVirtualThreadPerTaskExecutor()) {
            var tasks = List.of("A", "B").stream().map(workspace -> executor.submit(() -> {
                var sessions = mock(CurrentUserService.class); var actor = new OfficeUser();
                actor.setRole("DEALER"); actor.setWorkspaceId(workspace); actor.setUserId("OWNER-" + workspace);
                when(sessions.currentUser()).thenReturn(actor); var service = service(sessions);
                ready.countDown(); assertTrue(go.await(10, TimeUnit.SECONDS));
                try { transaction.executeWithoutResult(status -> service.save(fresh("RACE"))); return 200; }
                catch (BusinessException conflict) { return conflict.getCode(); }
            })).toList();
            assertTrue(ready.await(10, TimeUnit.SECONDS)); go.countDown();
            assertEquals(List.of(200, 409), tasks.stream().map(task -> { try { return task.get(10, TimeUnit.SECONDS); } catch (Exception e) { throw new RuntimeException(e); } }).sorted().toList());
        }
        assertEquals(1, jdbc.queryForObject("select count(*) from office_product where factory_model='RACE'", Integer.class));
    }

    @Test void foreignOriginDeliveryKeepsFactoryBindingAndActualActorAndReplaysOnce() {
        jdbc.update("update office_product set factory_code='FC-A' where product_id='PA'");
        when(binding.boundFactoryCode("A")).thenReturn("FC-A");
        var request = edit("PA", "跨区录入员修改");
        var first = transaction.execute(status -> products.save(request));
        assertEquals(first, transaction.execute(status -> products.save(request)));
        assertEquals(2, jdbc.queryForObject("select count(*) from office_product_outbox", Integer.class));
        assertEquals("A", jdbc.queryForObject("select payload->>'workspaceId' from office_product_outbox where payload is not null", String.class));
        assertEquals("OWNER-B", jdbc.queryForObject("select payload->>'actorId' from office_product_outbox where payload is not null", String.class));
        assertEquals("FC-A", jdbc.queryForObject("select payload->'products'->0->>'factoryCode' from office_product_outbox where payload is not null", String.class));
    }

    @Test void administratorWorkspaceViewStillShowsOnlyTheSelectedOrigin() {
        assertEquals(List.of("PA"), products.listInWorkspace("A", 1, "", false).products().stream().map(CatalogItem::id).toList());
        assertThrows(BusinessException.class, () -> products.detailInWorkspace("B", "PA", false));
        assertThrows(BusinessException.class, () -> products.imageInWorkspace("B", "IMG-PA"));
    }

    @Test void crossDealerEditUsesOriginBindingForLegacyProductsWithoutFactoryCode() {
        when(binding.boundFactoryCode("A")).thenReturn("FC-A");
        transaction.executeWithoutResult(status -> products.save(edit("PA", "原来源供应厂补齐")));
        assertEquals("FC-A", jdbc.queryForObject("select factory_code from office_product where product_id='PA'", String.class));
        assertEquals("A", jdbc.queryForObject("select payload->>'workspaceId' from office_product_outbox where payload is not null", String.class));
        assertEquals("FC-A", jdbc.queryForObject("select payload->'products'->0->>'factoryCode' from office_product_outbox where payload is not null", String.class));
    }
}
