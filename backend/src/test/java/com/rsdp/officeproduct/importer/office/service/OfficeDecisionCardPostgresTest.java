package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RequirementsSummaryProperties;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.office.dto.OfficeDecisionAnswerDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeCanvasMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.transaction.support.TransactionTemplate;

import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.mock;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeDecisionCardPostgresTest {
    @Test
    void updatesAnswersAndRequirementsTogetherAndRejectsAnOlderCard() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        String schema = "decision_card_" + UUID.randomUUID().toString().replace("-", "");
        var database = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        database.execute("create schema " + schema);
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?")
                + "currentSchema=" + schema, user, password);
            var initializer = new SchemaInitializer(scoped);
            initializer.init();
            var jdbc = new JdbcTemplate(scoped);
            jdbc.update("insert into office_design_project(project_id, name, customer_requirements) values (?, ?, ?)",
                "PROJECT", "问答测试", "交期10天且必须夜间进场。1.2m净宽保留。");
            // Simulate a project table created before the decision-card migration.
            jdbc.execute("alter table office_design_project drop column decision_answers");
            initializer.init();

            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeDesignProjectMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setConfiguration(configuration);
            factory.setDataSource(scoped);
            var projects = new SqlSessionTemplate(factory.getObject()).getMapper(OfficeDesignProjectMapper.class);
            var json = new ObjectMapper();
            var service = new OfficeDecisionCardService(projects, mock(OfficeRequirementAttachmentMapper.class),
                mock(OfficeDesignFloorMapper.class), mock(OfficeCanvasMapper.class), mock(OfficeProjectAccessService.class),
                mock(RequirementsDecisionCardClient.class), new RequirementsSummaryProperties(), json);
            var transactions = new TransactionTemplate(new DataSourceTransactionManager(scoped));
            var answer = new OfficeDecisionAnswerDto();
            answer.setValue(Map.of("tier", "30_45"));
            answer.setSource("confirmed");
            var saved = transactions.execute(status -> service.saveAnswers("PROJECT", 1, Map.of("delivery", answer)));
            assertEquals(2, saved.getRequirementsRevision());
            assertEquals("项目交付周期为30~45天且必须夜间进场。1.2m净宽保留。", saved.getCustomerRequirements());

            var stale = assertThrows(BusinessException.class, () ->
                transactions.execute(status -> service.saveAnswers("PROJECT", 1, Map.of("delivery", answer))));
            assertEquals(409, stale.getCode());
            assertEquals(2, projects.selectById("PROJECT").getRequirementsRevision());
            assertEquals(saved.getCustomerRequirements(), projects.selectById("PROJECT").getCustomerRequirements());
            assertEquals("30_45", json.readTree(projects.selectById("PROJECT").getDecisionAnswers())
                .path("delivery").path("value").path("tier").asText());
        } finally {
            database.execute("drop schema " + schema + " cascade");
        }
    }
}
