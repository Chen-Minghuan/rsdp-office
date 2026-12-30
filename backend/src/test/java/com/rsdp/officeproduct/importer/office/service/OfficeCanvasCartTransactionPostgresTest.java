package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.CanvasCartTransaction;
import com.rsdp.officeproduct.importer.office.dto.CanvasDto;
import com.rsdp.officeproduct.importer.office.dto.CartItemDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.dto.SaveCanvasRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProposalConfirmationMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRoomSchemeMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeCanvasCartTransactionPostgresTest {
    private static final String FLOOR = "FLOOR";
    private static final String PRODUCT = "OFFICE-LOCAL-VARIANT";
    private final ObjectMapper json = new ObjectMapper();

    @Test
    void canvasCartAndProposalStayConsistentThroughDeleteUndoAndRedo() throws Exception {
        withDatabase((jdbc, service, catalog, proposals) -> {
            var a = zone("A", 0);
            var b = zone("B", 6000);
            var first = furniture("f-a", "A", 500, "shared");
            var extra = furniture("f-extra", "A", 2000, "single");
            var second = furniture("f-b", "B", 6500, "shared");
            jdbc.update("""
                insert into office_canvas(project_id, revision, scheme_token, objects_json)
                values (?, 8, 'initial', cast(? as jsonb))
                """, FLOOR, json.writeValueAsString(List.of(a, b, first, extra, second)));
            service.addCartItem(FLOOR, row("shared", "A", 2), "initial");
            service.addCartItem(FLOOR, row("single", "A", 1), "initial");
            var initial = service.getCanvas(FLOOR);
            var previous = service.listCart(FLOOR);
            var remainingCart = List.of(row("shared", "B", 1));
            var remaining = List.of(b, second);

            var conflict = change(initial, remaining, previous, remainingCart);
            conflict.canvas().setExpectedCanvasRevision(7);
            assertThrows(BusinessException.class, () -> service.saveCanvasAndCart(FLOOR, conflict));
            assertThrows(BusinessException.class, () ->
                service.saveCanvasAndCart(FLOOR, change(initial, remaining, List.of(row("shared", "A", 1)), remainingCart)));
            assertThrows(BusinessException.class, () -> service.saveCanvasAndCart(FLOOR,
                change(initial, remaining, previous, List.of(row("shared", "A", 1)))));
            assertEquals(previous, service.listCart(FLOOR));
            assertEquals(initial, service.getCanvas(FLOOR));

            // 先删除 A 的独占行，再故意让共享行改挂 B 失败。两个表的写入都必须回滚。
            jdbc.execute("alter table office_cart add constraint reject_move_to_b check (zone_id <> 'B')");
            assertThrows(DataIntegrityViolationException.class, () ->
                service.saveCanvasAndCart(FLOOR, change(initial, remaining, previous, remainingCart)));
            assertEquals(previous, service.listCart(FLOOR));
            assertEquals(initial, service.getCanvas(FLOOR));
            assertEquals(1, jdbc.queryForObject("select count(*) from office_canvas", Integer.class));
            jdbc.execute("alter table office_cart drop constraint reject_move_to_b");

            var deleted = service.saveCanvasAndCart(FLOOR, change(initial, remaining, previous, remainingCart));
            assertEquals(remainingCart, service.listCart(FLOOR));
            assertNotEquals(initial.getSchemeToken(), deleted.canvas().getSchemeToken());
            var afterDelete = confirm(proposals, deleted.canvas());
            assertTrue(afterDelete.current());

            second.withObject("/productSelection").put("cartLineId", "split-b");
            a.withObject("/reviewConfirmation").put("confirmSource", "CLIENT");
            var restored = service.saveCanvasAndCart(FLOOR, change(deleted.canvas(), List.of(a, b, first, extra, second),
                deleted.cart(), List.of(row("shared", "A", 1), row("single", "A", 1), row("split-b", "B", 1))));
            assertFalse(proposals.latest(FLOOR).current());
            assertEquals("MANUAL", json.valueToTree(restored.canvas().getObjects()).get(0)
                .path("reviewConfirmation").path("confirmSource").asText());
            assertTrue(confirm(proposals, restored.canvas()).current());

            second.withObject("/productSelection").put("cartLineId", "shared");
            var redone = service.saveCanvasAndCart(FLOOR, change(restored.canvas(), List.of(b, second),
                restored.cart(), remainingCart));
            assertEquals(remainingCart, service.listCart(FLOOR));
            assertTrue(confirm(proposals, redone.canvas()).current());
        });
    }

    @Test
    void furnitureCopyRollsBackOnEitherWriteAndRejectsOnlyTheOffSaleCopy() throws Exception {
        withDatabase((jdbc, service, catalog, proposals) -> {
            var room = zone("A", 0);
            var original = furniture("original", "A", 500, "shared");
            var copy = furniture("copy", "A", 2000, "shared");
            jdbc.update("""
                insert into office_canvas(project_id, revision, scheme_token, objects_json)
                values (?, 8, 'initial', cast(? as jsonb))
                """, FLOOR, json.writeValueAsString(List.of(room, original)));
            service.addCartItem(FLOOR, row("shared", "A", 1), "initial");
            var initial = service.getCanvas(FLOOR);
            var originalCart = service.listCart(FLOOR);
            var copies = List.of(room, original, copy);
            var increasedCart = List.of(row("shared", "A", 2));

            jdbc.execute("alter table office_cart add constraint reject_copy_qty check (qty < 2)");
            assertThrows(DataIntegrityViolationException.class, () ->
                service.saveCanvasAndCart(FLOOR, change(initial, copies, originalCart, increasedCart)));
            assertEquals(initial, service.getCanvas(FLOOR));
            assertEquals(originalCart, service.listCart(FLOOR));
            jdbc.execute("alter table office_cart drop constraint reject_copy_qty");

            jdbc.execute("alter table office_canvas add constraint reject_copy_revision check (revision < 9)");
            assertThrows(DataIntegrityViolationException.class, () ->
                service.saveCanvasAndCart(FLOOR, change(initial, copies, originalCart, increasedCart)));
            assertEquals(initial, service.getCanvas(FLOOR));
            assertEquals(originalCart, service.listCart(FLOOR));
            jdbc.execute("alter table office_canvas drop constraint reject_copy_revision");

            when(catalog.variant("OFFICE-LOCAL-PRODUCT", PRODUCT)).thenReturn(null);
            var saved = service.saveCanvasAndCart(FLOOR, change(initial, copies, originalCart, increasedCart));
            assertEquals(PRODUCT, savedObject(saved.canvas(), "original").path("productId").asText());
            assertEquals("", savedObject(saved.canvas(), "copy").path("productId").asText());
            assertFalse(savedObject(saved.canvas(), "copy").has("productSelection"));
            assertEquals(originalCart, service.listCart(FLOOR));
        });
    }

    @Test
    void recognitionSnapshotRejectsAnotherSaveAtTheSameRevision() throws Exception {
        withDatabase((jdbc, service, catalog, proposals) -> {
            var first = zone("A", 0);
            jdbc.update("""
                insert into office_canvas(project_id, revision, scheme_token, objects_json)
                values (?, 8, 'initial', cast(? as jsonb))
                """, FLOOR, json.writeValueAsString(List.of(first)));
            var original = service.getCanvas(FLOOR);
            var replacement = change(original, List.of(zone("RECOGNIZED", 0)), List.of(), List.of());
            replacement.canvas().setExpectedCanvasVersion(original.getCanvasVersion());

            var lockedRoom = zone("COLLEAGUE", 6000).put("locked", true);
            var note = json.createObjectNode().put("id", "FLOOR-NOTE").put("kind", "note");
            var ordinarySave = change(original, List.of(first, lockedRoom, note), List.of(), List.of()).canvas();
            ordinarySave.setProjectId(FLOOR);
            ordinarySave.setExpectedCanvasRevision(null);
            ordinarySave.setRevision(original.getRevision());
            var latest = service.saveCanvas(ordinarySave);
            assertEquals(original.getRevision(), latest.getRevision());
            assertEquals(original.getSchemeToken(), latest.getSchemeToken());
            assertNotEquals(original.getCanvasVersion(), latest.getCanvasVersion());

            assertEquals(409, assertThrows(BusinessException.class,
                () -> service.saveCanvasAndCart(FLOOR, replacement)).getCode());
            var untouched = service.getCanvas(FLOOR);
            assertEquals(latest.getCanvasVersion(), untouched.getCanvasVersion());
            assertTrue(savedObject(untouched, "COLLEAGUE").path("locked").asBoolean());
            assertEquals("note", savedObject(untouched, "FLOOR-NOTE").path("kind").asText());
        });
    }

    @Test
    void undoSplitRestoresOverlappingFurnitureWithSeparateCartRows() throws Exception {
        withDatabase((jdbc, service, catalog, proposals) -> {
            var a = zone("A", 0);
            var b = zone("B", 3000);
            var third = zone("C", 9000);
            var overlapDesk = furniture("overlap-desk", "A", 3450, "shared").put("w", 400);
            var thirdDesk = furniture("third-desk", "C", 9500, "shared");
            var original = List.of(a, b, third, overlapDesk, thirdDesk);
            jdbc.update("""
                insert into office_canvas(project_id, revision, scheme_token, objects_json)
                values (?, 8, 'initial', cast(? as jsonb))
                """, FLOOR, json.writeValueAsString(original));
            service.addCartItem(FLOOR, row("shared", "C", 2), "initial");
            var initial = service.getCanvas(FLOOR);
            var previous = service.listCart(FLOOR);

            var splitA = a.deepCopy().put("w", 3000);
            splitA.set("polygon", json.valueToTree(List.of(List.of(0, 0), List.of(3000, 0), List.of(3000, 3000), List.of(0, 3000))));
            var splitB = b.deepCopy().put("x", 4000).put("w", 3000);
            splitB.set("polygon", json.valueToTree(List.of(List.of(4000, 0), List.of(7000, 0), List.of(7000, 3000), List.of(4000, 3000))));
            var remaining = List.of(splitA, splitB, third, thirdDesk);
            var split = service.saveCanvasAndCart(FLOOR, change(initial, remaining, previous, List.of(row("shared", "C", 1))));
            assertEquals(3000, savedObject(split.canvas(), "A").path("w").asInt());

            var wrongOwner = assertThrows(BusinessException.class, () ->
                service.saveCanvasAndCart(FLOOR, change(split.canvas(), original, split.cart(), previous)));
            assertEquals("保留家具与选品清单不一致，请重新操作", wrongOwner.getMessage());
            assertEquals(split.cart(), service.listCart(FLOOR));
            assertEquals(split.canvas(), service.getCanvas(FLOOR));

            when(catalog.variant("OFFICE-LOCAL-PRODUCT", PRODUCT)).thenReturn(null);
            var reboundDesk = overlapDesk.deepCopy();
            reboundDesk.withObject("/productSelection").put("cartLineId", "restored-a");
            var restoredCart = List.of(row("shared", "C", 1), row("restored-a", "A", 1));
            var restored = service.saveCanvasAndCart(FLOOR, change(split.canvas(),
                List.of(a, b, third, reboundDesk, thirdDesk), split.cart(), restoredCart));
            assertEquals(4000, savedObject(restored.canvas(), "A").path("w").asInt());
            assertEquals(4000, savedObject(restored.canvas(), "B").path("w").asInt());
            assertEquals("restored-a", savedObject(restored.canvas(), "overlap-desk").path("productSelection").path("cartLineId").asText());
            assertEquals("shared", savedObject(restored.canvas(), "third-desk").path("productSelection").path("cartLineId").asText());
            assertEquals(restoredCart, service.listCart(FLOOR));
        });
    }

    @Test
    void pasteStripsUnavailableNewSelectionButKeepsFurnitureAndHistoricBindings() throws Exception {
        withDatabase((jdbc, service, catalog, proposals) -> {
            String available = "OFFICE-LOCAL-AVAILABLE";
            when(catalog.variant("OFFICE-LOCAL-PRODUCT", PRODUCT)).thenReturn(null);
            when(catalog.variant("OFFICE-LOCAL-PRODUCT", available)).thenReturn(new OfficeProductDto());
            var a = zone("A", 0);
            var b = zone("B", 6000);
            var discontinued = furniture("old-in-a", "A", 500, "old-line");
            var current = furniture("current-in-a", "A", 1800, "current-line");
            setVariant(current, available);
            var initialObjects = List.of(a, b, discontinued, current);
            jdbc.update("""
                insert into office_canvas(project_id, revision, scheme_token, objects_json)
                values (?, 8, 'initial', cast(? as jsonb))
                """, FLOOR, json.writeValueAsString(initialObjects));
            var currentLine = row("current-line", "A", 1);
            currentLine.setProductId(available);
            service.addCartItem(FLOOR, row("old-line", "A", 1), "initial");
            service.addCartItem(FLOOR, currentLine, "initial");
            var initial = service.getCanvas(FLOOR);
            var previous = service.listCart(FLOOR);
            var unavailableCopy = furniture("old-copy", "B", 6500, "old-copy-line").put("layoutConfirmed", false);
            var availableCopy = furniture("new-copy", "B", 7800, "new-copy-line").put("layoutConfirmed", false);
            setVariant(availableCopy, available);
            var availableCopyLine = row("new-copy-line", "B", 1);
            availableCopyLine.setProductId(available);
            var pasteRows = new java.util.ArrayList<>(previous);
            pasteRows.add(row("old-copy-line", "B", 1));
            pasteRows.add(availableCopyLine);

            var pasted = service.saveCanvasAndCart(FLOOR, change(initial,
                List.of(a, b, discontinued, current, unavailableCopy, availableCopy), previous, pasteRows));
            var unavailable = savedObject(pasted.canvas(), "old-copy");
            assertEquals(6500, unavailable.path("x").asInt());
            assertEquals("", unavailable.path("productId").asText());
            assertFalse(unavailable.has("productSelection"));
            assertFalse(unavailable.path("layoutConfirmed").asBoolean());
            assertEquals(PRODUCT, savedObject(pasted.canvas(), "old-in-a").path("productId").asText());
            assertEquals(available, savedObject(pasted.canvas(), "new-copy").path("productId").asText());
            assertEquals(3, pasted.cart().size());
            assertTrue(service.listCart(FLOOR).stream().anyMatch(row -> "old-line".equals(row.getLineId())));
            assertFalse(service.listCart(FLOOR).stream().anyMatch(row -> "old-copy-line".equals(row.getLineId())));
            assertTrue(service.listCart(FLOOR).stream().anyMatch(row -> "new-copy-line".equals(row.getLineId())));

            // After it was saved, undo/redo retains the exact historical selection even if it has since gone off sale.
            var undone = service.saveCanvasAndCart(FLOOR, change(pasted.canvas(), initialObjects, pasted.cart(), previous));
            when(catalog.variant("OFFICE-LOCAL-PRODUCT", available)).thenReturn(null);
            var cleanCopy = unavailableCopy.deepCopy().put("productId", "");
            cleanCopy.remove("productSelection");
            var redone = service.saveCanvasAndCart(FLOOR, change(undone.canvas(),
                List.of(a, b, discontinued, current, cleanCopy, availableCopy), undone.cart(), pasted.cart()));
            assertEquals(available, savedObject(redone.canvas(), "new-copy").path("productId").asText());
            assertEquals(3, service.listCart(FLOOR).size());
        });
    }

    private JsonNode savedObject(CanvasDto canvas, String id) {
        JsonNode objects = json.valueToTree(canvas.getObjects());
        for (JsonNode item : objects) if (id.equals(item.path("id").asText())) return item;
        throw new AssertionError("未保存对象 " + id);
    }

    private void setVariant(ObjectNode furniture, String variantId) {
        furniture.put("productId", variantId);
        furniture.withObject("/productSelection/product").put("id", variantId);
    }

    private interface DatabaseCheck {
        void run(JdbcTemplate jdbc, OfficeService service, LocalOfficeProductCatalog catalog,
                 OfficeProposalConfirmationService proposals) throws Exception;
    }

    private void withDatabase(DatabaseCheck check) throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        String schema = "canvas_cart_" + UUID.randomUUID().toString().replace("-", "");
        var database = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        database.execute("create schema " + schema);
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
            var jdbc = new JdbcTemplate(scoped);
            createTables(jdbc);
            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeCanvasMapper.class);
            configuration.addMapper(OfficeCartMapper.class);
            configuration.addMapper(OfficeWorkspaceLockMapper.class);
            configuration.addMapper(OfficeProposalConfirmationMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            factory.afterPropertiesSet();
            var session = new SqlSessionTemplate(factory.getObject());
            var locks = session.getMapper(OfficeWorkspaceLockMapper.class);
            var access = mock(OfficeProjectAccessService.class);
            var catalog = mock(LocalOfficeProductCatalog.class);
            when(catalog.variant("OFFICE-LOCAL-PRODUCT", PRODUCT)).thenReturn(new OfficeProductDto());
            var tx = new DataSourceTransactionManager(scoped);
            var service = transactional(new OfficeService(locks, mock(OfficeProjectService.class), access,
                session.getMapper(OfficeCanvasMapper.class), session.getMapper(OfficeCartMapper.class),
                mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class), mock(OfficeCatalogLinks.class),
                json, catalog, mock(SpaceStructureCanvasSynchronizer.class)), tx);
            var schemes = mock(OfficeRoomSchemeMapper.class);
            when(schemes.findUnconfirmedZoneIds(FLOOR)).thenReturn(List.of());
            var proposals = transactional(new OfficeProposalConfirmationService(service, access, locks,
                session.getMapper(OfficeProposalConfirmationMapper.class), schemes, json), tx);

            check.run(jdbc, service, catalog, proposals);
        } finally {
            database.execute("drop schema " + schema + " cascade");
        }
    }

    private static void createTables(JdbcTemplate jdbc) {
        jdbc.execute("""
            create table office_canvas (
              canvas_id bigserial primary key, project_id varchar(64) not null, revision int not null,
              scheme_token varchar(64), mode text default 'overview', design_zone_id varchar(64), objects_json jsonb not null,
              files_json jsonb, blank boolean default false, created_at timestamp default now())
            """);
        jdbc.execute("""
            create table office_cart (
              line_id varchar(64) primary key, project_id varchar(64) not null, zone_id varchar(64), zone_name varchar(255),
              product_id varchar(64) not null, qty int, created_at timestamp default now(), updated_at timestamp default now())
            """);
        jdbc.execute("""
            create table office_proposal_confirmation (
              confirmation_id varchar(64) primary key, floor_id varchar(64) not null, canvas_revision int not null,
              fingerprint varchar(64) not null, snapshot_json jsonb not null, confirmed_by varchar(64),
              confirmed_at timestamp not null, retired boolean not null default false)
            """);
    }

    @SuppressWarnings("unchecked")
    private static <T> T transactional(T service, DataSourceTransactionManager tx) {
        var proxy = new ProxyFactory(service);
        proxy.setProxyTargetClass(true);
        proxy.addAdvice(new TransactionInterceptor(tx, new AnnotationTransactionAttributeSource()));
        return (T) proxy.getProxy();
    }

    private CanvasCartTransaction change(CanvasDto base, List<ObjectNode> objects, List<CartItemDto> before, List<CartItemDto> after) {
        var request = new SaveCanvasRequest();
        request.setExpectedCanvasRevision(base.getRevision());
        request.setRevision(base.getRevision() + 1);
        request.setSchemeToken(base.getSchemeToken());
        request.setMode("overview");
        request.setObjects(List.copyOf(objects));
        request.setFiles(List.of());
        return new CanvasCartTransaction(request, before, after);
    }

    private ObjectNode zone(String id, int x) {
        ObjectNode zone = json.valueToTree(java.util.Map.of(
            "id", id, "kind", "zone", "name", id, "reviewUnit", "mm", "x", x, "y", 0, "w", 4000, "h", 3000,
            "polygon", List.of(List.of(x, 0), List.of(x + 4000, 0), List.of(x + 4000, 3000), List.of(x, 3000))));
        zone.putObject("reviewConfirmation").put("status", "CONFIRMED").put("confirmSource", "MANUAL")
            .set("confirmedGeometry", OfficeSpaceReviewSupport.reviewSnapshot(json, zone));
        return zone;
    }

    private ObjectNode furniture(String id, String zoneId, int x, String lineId) {
        var furniture = json.createObjectNode().put("kind", "furniture").put("id", id).put("zoneId", zoneId)
            .put("productId", PRODUCT).put("layoutConfirmed", true)
            .put("x", x).put("y", 1000).put("w", 800).put("h", 600).put("rotation", 0);
        furniture.putObject("productSelection").put("cartLineId", lineId).putObject("product")
            .put("id", PRODUCT).put("rspuId", "OFFICE-LOCAL-PRODUCT");
        return furniture;
    }

    private static CartItemDto row(String id, String zoneId, int qty) {
        var row = new CartItemDto();
        row.setLineId(id);
        row.setProjectId(FLOOR);
        row.setZoneId(zoneId);
        row.setZoneName(zoneId);
        row.setProductId(PRODUCT);
        row.setQty(qty);
        return row;
    }

    private static OfficeProposalConfirmationService.Status confirm(OfficeProposalConfirmationService service, CanvasDto canvas) {
        return service.confirm(FLOOR, new OfficeProposalConfirmationService.Request(canvas.getRevision(), canvas.getSchemeToken()));
    }
}
