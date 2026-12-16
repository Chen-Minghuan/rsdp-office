package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.office.dto.SpaceContentClearRequest;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCartMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.mybatis.spring.transaction.SpringManagedTransactionFactory;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import java.lang.reflect.Method;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

/** 清空时购物车删除中途失败，已写入的新画布修订必须一起回滚。 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeSpaceContentClearPostgresTest {
    @Test void failureAfterCartDeleteRollsBackCanvasAndCart() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, user, password);
        String schema = "space_clear_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
            statement.execute("""
                create table office_canvas (
                  canvas_id serial primary key, project_id varchar(64) not null, revision int not null,
                  scheme_token varchar(64), mode varchar(20), design_zone_id varchar(64),
                  objects_json jsonb not null, files_json jsonb not null, blank boolean default false,
                  created_at timestamp default now())
                """);
            statement.execute("""
                create table office_cart (
                  line_id varchar(64) primary key, project_id varchar(64) not null, zone_id varchar(64),
                  zone_name text, product_id varchar(64), qty int, created_at timestamp, updated_at timestamp)
                """);
            statement.execute("create table office_proposal_confirmation (floor_id varchar(64), retired boolean not null default false)");
            statement.execute("""
                insert into office_canvas(project_id, revision, scheme_token, mode, objects_json, files_json)
                values ('FLOOR-1', 1, 'token-1', 'overview',
                  '[{"id":"A","kind":"zone"},{"id":"FA","kind":"furniture","zoneId":"A"}]'::jsonb, '[]'::jsonb)
                """);
            statement.execute("""
                insert into office_cart(line_id, project_id, zone_id, qty, created_at, updated_at)
                values ('CART-1', 'FLOOR-1', 'A', 1, now(), now()), ('CART-2', 'FLOOR-1', 'A', 1, now(), now())
                """);
        }
        var configuration = new MybatisConfiguration();
        configuration.setMapUnderscoreToCamelCase(true);
        configuration.addMapper(OfficeCanvasMapper.class);
        configuration.addMapper(OfficeCartMapper.class);
        var factory = new MybatisSqlSessionFactoryBean();
        factory.setConfiguration(configuration);
        factory.setDataSource(scoped);
        factory.setTransactionFactory(new SpringManagedTransactionFactory());
        factory.afterPropertiesSet();
        var template = new SqlSessionTemplate(factory.getObject());
        OfficeCanvasMapper canvases = template.getMapper(OfficeCanvasMapper.class);
        OfficeCartMapper realCart = template.getMapper(OfficeCartMapper.class);
        OfficeCartMapper failingCart = spy(realCart);
        doAnswer(call -> {
            realCart.delete(call.getArgument(0));
            throw new IllegalStateException("注入：购物车删除后失败");
        }).when(failingCart).delete(any());

        OfficeWorkspaceLockMapper locks = mock(OfficeWorkspaceLockMapper.class);
        OfficeService service = new OfficeService(locks, mock(OfficeProjectService.class), mock(OfficeProjectAccessService.class),
            canvases, failingCart, mock(RsdpCatalogGateway.class), mock(SharedCatalogService.class),
            mock(OfficeCatalogLinks.class), new ObjectMapper(), mock(LocalOfficeProductCatalog.class));
        Method method = OfficeService.class.getMethod("clearSpaceContent", String.class, String.class, SpaceContentClearRequest.class);
        assertNotNull(method.getAnnotation(Transactional.class), "清空必须在服务端事务内执行");

        SpaceContentClearRequest request = new SpaceContentClearRequest();
        request.setBaseCanvasRevision(1);
        request.setSchemeToken("token-1");
        var transactions = new TransactionTemplate(new DataSourceTransactionManager(scoped));
        assertThrows(IllegalStateException.class,
            () -> transactions.executeWithoutResult(status -> service.clearSpaceContent("FLOOR-1", "A", request)));

        try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
            try (var rows = statement.executeQuery("select count(*) from office_cart where project_id='FLOOR-1' and zone_id='A'")) {
                rows.next();
                assertEquals(2, rows.getInt(1), "失败的清空不能留下已删除的购物车行");
            }
            try (var rows = statement.executeQuery("select count(*), max(revision) from office_canvas where project_id='FLOOR-1'")) {
                rows.next();
                assertEquals(1, rows.getInt(1), "失败的清空不能留下新画布修订");
                assertEquals(1, rows.getInt(2));
            }
        }
    }
}
