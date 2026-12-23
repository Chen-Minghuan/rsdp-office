package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.FloorChange;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Kind;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Node;
import com.rsdp.officeproduct.importer.office.dto.OfficeSpacePlan.Update;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.init.ResourceDatabasePopulator;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.List;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeSpacePlanPostgresTest {

    @Test
    void storesProjectTreeValidatesLinksAndRollsBackMultiFloorConflict() {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        JdbcTemplate database = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        String schema = "space_plan_" + UUID.randomUUID().toString().replace("-", "");
        database.execute("CREATE SCHEMA " + schema);
        try {
            var dataSource = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?")
                + "currentSchema=" + schema, user, password);
            var jdbc = new JdbcTemplate(dataSource);
            jdbc.execute("CREATE TABLE office_design_project (project_id varchar(64) PRIMARY KEY)");
            jdbc.update("INSERT INTO office_design_project VALUES ('P1'), ('P2')");
            jdbc.execute("CREATE TABLE office_design_floor (floor_id varchar(64) PRIMARY KEY, project_id varchar(64), sort_order int)");
            jdbc.execute("CREATE TABLE office_canvas (canvas_id bigint PRIMARY KEY, project_id varchar(64), created_at timestamp, objects_json jsonb)");
            var migration = new ResourceDatabasePopulator(new ClassPathResource("db/migrations/20261215_office_floor_space_plan.sql"));
            migration.execute(dataSource);
            migration.execute(dataSource);
            jdbc.update("INSERT INTO office_design_floor VALUES ('F1', 'P1', 1), ('F2', 'P1', 2), ('F3', 'P2', 1)");
            jdbc.update("""
                INSERT INTO office_canvas VALUES (1, 'F2', now(),
                   '[{"id":"B","kind":"zone","name":"办公室1"},{"id":"chair","kind":"furniture"}]'::jsonb)
                """);
            var access = mock(OfficeProjectAccessService.class);
            var service = new OfficeSpacePlanService(access, mock(OfficeWorkspaceLockMapper.class), jdbc, new ObjectMapper());
            var tx = new TransactionTemplate(new DataSourceTransactionManager(dataSource));
            var reception = new Node("region", Kind.REGION, "贵宾接待区", null, null, null);
            var guestRoom = new Node("guest", Kind.ROOM, "VIP 接待室", "region", null, null);
            var linkedRoom = new Node("work", Kind.ROOM, "办公室1", null, "OPEN_OFFICE", "B");
            var update = new Update(List.of(new FloorChange("F1", 0, List.of(reception, guestRoom)),
                new FloorChange("F2", 0, List.of(linkedRoom))));

            assertEquals(List.of(), service.read("P1").getFirst().nodes());
            assertEquals(List.of(reception, guestRoom), tx.execute(status -> service.save("P1", update)).getFirst().nodes());
            assertEquals(1, tx.execute(status -> service.save("P1", update)).getFirst().revision());
            var floors = service.read("P1");
            assertEquals(List.of("F1", "F2"), floors.stream().map(f -> f.floorId()).toList());
            assertEquals(List.of("B"), floors.getLast().canvasSpaces().stream().map(space -> space.id()).toList());
            assertEquals(List.of(), service.read("P2").getFirst().nodes());
            assertThrows(BusinessException.class, () -> tx.execute(status -> service.save("P1",
                new Update(List.of(new FloorChange("F3", 0, List.of()))))));
            assertThrows(BusinessException.class, () -> tx.execute(status -> service.save("P1",
                new Update(List.of(new FloorChange("F1", 1, List.of(linkedRoom)))))));
            assertThrows(BusinessException.class, () -> tx.execute(status -> service.save("P1",
                new Update(List.of(new FloorChange("F1", 1, List.of(guestRoom)))))));

            var movedRoom = new Node("guest", Kind.ROOM, "贵宾室", null, "RECEPTION", null);
            var stale = new Update(List.of(new FloorChange("F1", 1, List.of(movedRoom)),
                new FloorChange("F2", 0, List.of())));
            assertThrows(BusinessException.class, () -> tx.execute(status -> service.save("P1", stale)));
            assertEquals(List.of(reception, guestRoom), service.read("P1").getFirst().nodes(), "第二层冲突时应回滚第一层");
            var moved = new Update(List.of(new FloorChange("F1", 1, List.of(movedRoom))));
            assertEquals(List.of(movedRoom), tx.execute(status -> service.save("P1", moved)).getFirst().nodes());

            doThrow(new AccessDeniedException("只读")).when(access).requirePermission("P1", OfficeProjectPermission.EDIT);
            assertThrows(AccessDeniedException.class, () -> service.save("P1", moved));
            verify(access).requireProjectRead("P2");
            jdbc.update("DELETE FROM office_design_floor WHERE floor_id = 'F1'");
            assertEquals(0, jdbc.queryForObject("SELECT count(*) FROM office_floor_space_plan WHERE floor_id = 'F1'", Integer.class));
        } finally {
            database.execute("DROP SCHEMA " + schema + " CASCADE");
        }
    }
}
