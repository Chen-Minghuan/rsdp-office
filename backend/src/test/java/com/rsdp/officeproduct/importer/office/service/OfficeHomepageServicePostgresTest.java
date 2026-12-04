package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CaseContent;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CaseEdit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CopyEdit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.Edit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.Swatch;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.aop.framework.ProxyFactory;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.transaction.annotation.AnnotationTransactionAttributeSource;
import org.springframework.transaction.interceptor.TransactionInterceptor;

import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class OfficeHomepageServicePostgresTest {
    private static JdbcTemplate root;
    private static JdbcTemplate jdbc;
    private static DataSourceTransactionManager transactions;
    private static String schema;
    private static final byte[] PNG = Base64.getDecoder().decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aT1EAAAAASUVORK5CYII="
    );

    @BeforeAll
    static void setup() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String user = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        root = new JdbcTemplate(new DriverManagerDataSource(url, user, password));
        schema = "homepage_" + UUID.randomUUID().toString().replace("-", "");
        root.execute("create schema " + schema);
        var database = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, user, password);
        try (var connection = database.getConnection()) {
            var migration = new ClassPathResource("db/migrations/20261204_office_homepage.sql");
            ScriptUtils.executeSqlScript(connection, migration);
            ScriptUtils.executeSqlScript(connection, migration);
            var caseOrder = new ClassPathResource("db/migrations/20261204_office_homepage_case_order.sql");
            ScriptUtils.executeSqlScript(connection, caseOrder);
            ScriptUtils.executeSqlScript(connection, caseOrder);
        }
        jdbc = new JdbcTemplate(database);
        transactions = new DataSourceTransactionManager(database);
    }

    @AfterAll
    static void cleanup() {
        if (root != null && schema != null) root.execute("drop schema if exists " + schema + " cascade");
    }

    @Test
    void savesSharedEditsAndRejectsStaleChanges() {
        var service = service(true);
        var value = caseContent("办公案例");
        assertFalse(service.read().cases().containsKey("lobby"));

        var first = service.saveCase("lobby", new Edit<>(null, value));
        var second = service.saveCase("lobby", new Edit<>(first.revision(), value));
        assertNotEquals(first.revision(), second.revision());
        assertEquals(409, assertThrows(BusinessException.class,
            () -> service.saveCase("lobby", new Edit<>(first.revision(), value))).getCode());
        assertEquals(second, service(false).read().cases().get("lobby"));
        assertEquals(404, assertThrows(BusinessException.class,
            () -> service.saveCase("missing", new Edit<>(null, value))).getCode());
    }

    @Test
    void replacesVersionedImageAndRestoresDefault() throws Exception {
        var service = service(true);
        var image = new MockMultipartFile("file", "example.png", "image/png", PNG);
        String revision = service.replaceImage("hero", null, image);
        assertEquals("image/png", service(false).readImage("hero", revision).mediaType());
        assertArrayEquals(PNG, service(false).readImage("hero", revision).bytes());
        assertEquals(revision, service(false).read().images().get("hero"));

        assertEquals(409, assertThrows(BusinessException.class, () -> service.replaceImage("hero", null, image)).getCode());
        assertThrows(BusinessException.class, () -> service.replaceImage("hero", revision,
            new MockMultipartFile("file", "invalid.png", "image/png", new byte[16])));
        assertThrows(AccessDeniedException.class, () -> service(false).restoreImage("hero", revision));
        service.restoreImage("hero", revision);
        assertNull(service.readImage("hero", revision));
        assertFalse(service.read().images().containsKey("hero"));
    }

    @Test
    void blocksAllMutationsWithoutAdmin() {
        var member = service(false);
        assertThrows(AccessDeniedException.class, () -> member.saveCopy(null));
        assertThrows(AccessDeniedException.class, () -> member.editCopyAndCover(null, null));
        assertThrows(AccessDeniedException.class, () -> member.saveCase("lobby", null));
        assertThrows(AccessDeniedException.class, () -> member.replaceImage("hero", null, null));
        assertThrows(AccessDeniedException.class, () -> member.restoreImage("hero", null));
        assertThrows(AccessDeniedException.class, () -> member.createCase(null, null));
        assertThrows(AccessDeniedException.class, () -> member.editCase("lobby", null, null));
        assertThrows(AccessDeniedException.class, () -> member.removeCase("lobby", null, null));

        var unauthenticated = new OfficeHomepageService(jdbc, new ObjectMapper(), mock(CurrentUserService.class));
        assertThrows(AccessDeniedException.class, () -> unauthenticated.saveCopy(null));
    }

    @Test
    void publishesCopyAndCoverTogetherAndRollsBackStaleEdits() throws Exception {
        var service = service(true);
        var image = new MockMultipartFile("file", "cover.png", "image/png", PNG);
        var original = service.saveCopy(new Edit<>(null, copy("旧标题")));
        var published = service.editCopyAndCover(new CopyEdit(original.revision(), null, false, copy("新标题")), image);
        assertEquals(published.copy(), service(false).read().copy());
        assertEquals(published.imageRevision(), service(false).read().images().get("hero"));

        var staleCopy = new CopyEdit(original.revision(), published.imageRevision(), false, copy("过期文案"));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.editCopyAndCover(staleCopy, image)).getCode());
        assertEquals(published.imageRevision(), service.read().images().get("hero"));
        assertEquals(published.copy(), service.read().copy());

        var staleCover = new CopyEdit(published.copy().revision(), null, true, copy("过期封面"));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.editCopyAndCover(staleCover, null)).getCode());
        assertEquals(published.copy(), service.read().copy());

        var restored = service.editCopyAndCover(new CopyEdit(published.copy().revision(), published.imageRevision(), true, copy("恢复封面")), null);
        assertEquals(restored.copy(), service.read().copy());
        assertNull(restored.imageRevision());
        assertNull(service.readImage("hero", published.imageRevision()));
    }

    private static Map<String, String> copy(String heroTitle) {
        var fields = new LinkedHashMap<String, String>();
        for (String key : List.of("brandCaption", "navGallery", "navStyles", "navWorkbench", "heroLabel", "heroCaption",
                "heroTitle", "heroDescription", "heroWorkbench", "heroCreate", "galleryTitle", "galleryDescription",
                "stylesTitle", "nextTitle", "nextDescription", "nextCreate", "nextWorkbench", "footerNote")) {
            fields.put(key, "首页文案");
        }
        fields.put("heroTitle", heroTitle);
        return fields;
    }

    @Test
    void savesNewCaseAndPhotoAtomicallyAndRejectsStaleDelete() throws Exception {
        var service = service(true);
        var image = new MockMultipartFile("file", "example.png", "image/png", PNG);
        var added = service.createCase(caseContent("新增案例"), image);
        var id = added.id();
        var snapshot = service(false).read();
        assertEquals(added.entry(), snapshot.cases().get(id));
        assertEquals(added.imageRevision(), snapshot.images().get(id));

        var stale = new CaseEdit("old", added.imageRevision(), false, caseContent("过期稿"));
        assertEquals(409, assertThrows(BusinessException.class, () -> service.editCase(id, stale, image)).getCode());
        assertEquals(added.imageRevision(), service.read().images().get(id));
        assertArrayEquals(PNG, service.readImage(id, added.imageRevision()).bytes());

        var saved = service.editCase(id, new CaseEdit(added.entry().revision(), added.imageRevision(), false,
            caseContent("修改后")), image);
        assertEquals(409, assertThrows(BusinessException.class,
            () -> service.removeCase(id, added.entry().revision(), added.imageRevision())).getCode());
        service.removeCase(id, saved.entry().revision(), saved.imageRevision());
        assertFalse(service.read().cases().containsKey(id));
        assertNull(service.readImage(id, saved.imageRevision()));
        assertEquals(404, assertThrows(BusinessException.class,
            () -> service.saveCase(id, new Edit<>(null, caseContent("不应复活")))).getCode());
    }

    @Test
    void hidesRemovedDefaultCaseAndPreservesOtherDefaults() throws Exception {
        var service = service(true);
        var published = service.saveCase("oriental", new Edit<>(null, caseContent("旧版已保存案例")));
        var picture = service.replaceImage("oriental", null, new MockMultipartFile("file", "image.png", "image/png", PNG));
        service.removeCase("oriental", published.revision(), picture);
        assertTrue(service.read().removedCases().contains("oriental"));
        assertFalse(service.read().cases().containsKey("oriental"));
        assertFalse(service.read().images().containsKey("oriental"));
        assertNull(service.readImage("oriental", picture));
        assertEquals(404, assertThrows(BusinessException.class,
            () -> service.saveCase("oriental", new Edit<>(published.revision(), caseContent("不应复活")))).getCode());
        service.removeCase("materials", null, null);
        assertTrue(service.read().removedCases().contains("materials"));
        assertFalse(service.read().removedCases().contains("training"));
    }

    private static CaseContent caseContent(String title) {
        var palette = List.of(new Swatch("浅色", "#123456"), new Swatch("深灰", "#262626"), new Swatch("橙色", "#ffcc22"));
        return new CaseContent(title, "会议室", "现代", "办公室图片", "案例说明", "原木", "会议桌", palette);
    }

    private static OfficeHomepageService service(boolean admin) {
        var user = new OfficeUser();
        user.setIsSystemAdmin(admin);
        var users = mock(CurrentUserService.class);
        when(users.currentUser()).thenReturn(user);
        var proxy = new ProxyFactory(new OfficeHomepageService(jdbc, new ObjectMapper(), users));
        proxy.addAdvice(new TransactionInterceptor(transactions, new AnnotationTransactionAttributeSource()));
        return (OfficeHomepageService) proxy.getProxy();
    }
}
