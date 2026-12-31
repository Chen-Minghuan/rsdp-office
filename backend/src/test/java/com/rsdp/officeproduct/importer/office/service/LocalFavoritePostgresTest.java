package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.MybatisConfiguration;
import com.baomidou.mybatisplus.extension.spring.MybatisSqlSessionFactoryBean;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SchemaInitializer;
import com.rsdp.officeproduct.importer.dto.response.ProductDetailDto;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.OfficeFavoriteFolderDto;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.FavoriteSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Item;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Save;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteFolderMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteItemMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeFavoriteTagMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectFavoriteItemMapper;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogReader;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Input;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.SaveRequest;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Variant;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.office.product.ProductSyncProperties;
import com.rsdp.officeproduct.importer.office.product.WorkbookPreviewCache;
import com.rsdp.officeproduct.importer.service.ProductQueryService;
import com.rsdp.officeproduct.importer.service.CatalogProductFilterService;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import org.apache.ibatis.session.SqlSession;
import org.apache.ibatis.session.SqlSessionFactory;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.mybatis.spring.SqlSessionTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.transaction.support.TransactionTemplate;

import java.math.BigDecimal;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.Callable;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

/** 显式提供临时 PostgreSQL 时运行；每次使用独立 schema 并在结束时删除。 */
@EnabledIfEnvironmentVariable(named = "RSDP_TEST_POSTGRES_URL", matches = ".+")
class LocalFavoritePostgresTest {
    @Test
    void localPersonalAndProjectFavoritesPersistWithRealUserForeignKeys() throws Exception {
        String url = System.getenv("RSDP_TEST_POSTGRES_URL");
        String username = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_USER", "postgres");
        String password = System.getenv().getOrDefault("RSDP_TEST_POSTGRES_PASSWORD", "");
        var database = new DriverManagerDataSource(url, username, password);
        String schema = "favorite_test_" + UUID.randomUUID().toString().replace("-", "");
        try (var connection = database.getConnection(); var statement = connection.createStatement()) {
            statement.execute("create schema " + schema);
        }
        try {
            var scoped = new DriverManagerDataSource(url + (url.contains("?") ? "&" : "?") + "currentSchema=" + schema, username, password);
            new SchemaInitializer(scoped).init();
            try (var connection = scoped.getConnection(); var statement = connection.createStatement()) {
                statement.execute("insert into office_design_project(project_id, name) values ('PROJECT', '验证项目')");
            }
            var configuration = new MybatisConfiguration();
            configuration.setMapUnderscoreToCamelCase(true);
            configuration.addMapper(OfficeUserMapper.class);
            configuration.addMapper(OfficeFavoriteFolderMapper.class);
            configuration.addMapper(OfficeFavoriteItemMapper.class);
            configuration.addMapper(OfficeFavoriteTagMapper.class);
            configuration.addMapper(OfficeProjectFavoriteItemMapper.class);
            configuration.addMapper(OfficeProductBundleMapper.class);
            var factory = new MybatisSqlSessionFactoryBean();
            factory.setDataSource(scoped);
            factory.setConfiguration(configuration);
            factory.afterPropertiesSet();
            try (var session = factory.getObject().openSession(true)) {
                var users = session.getMapper(OfficeUserMapper.class);
                var currentUser = new CurrentUserService(mock(AuthService.class), users);
                var products = mock(ProductQueryService.class);
                var tagService = new OfficeFavoriteTagService(currentUser, session.getMapper(OfficeFavoriteTagMapper.class),
                    session.getMapper(OfficeFavoriteItemMapper.class), session.getMapper(OfficeProductBundleMapper.class));
                var personal = new OfficeFavoriteService(currentUser, products,
                    session.getMapper(OfficeFavoriteFolderMapper.class), session.getMapper(OfficeFavoriteItemMapper.class), tagService);
                var folders = personal.listFolders(null);
                assertEquals(1, folders.size());
                assertEquals(folders.get(0).getFolderId(), personal.listFolders(null).get(0).getFolderId());
                assertEquals("disabled", users.selectById("LOCAL-DEV").getStatus());
                assertEquals("USER", users.selectById("LOCAL-DEV").getRole());
                assertNull(users.selectById("LOCAL-DEV").getWorkspaceId());

                personal.saveProductFolders("P-1", List.of(folders.get(0).getFolderId()));
                assertEquals(List.of("P-1"), personal.listFavoriteProductIds());
                assertEquals(List.of("洽谈"), tagService.save("PRODUCT", "P-1", List.of(" 洽谈 ", "洽谈")).tags());
                assertEquals(List.of("洽谈"), tagService.list().getFirst().tags());
                String extraFolder = personal.createFolder("分组二").getFolderId();
                personal.appendProductFolders("P-1", List.of(extraFolder));
                personal.appendProductFolders("P-1", List.of(extraFolder));
                assertEquals(2, personal.listFolders("P-1").stream().filter(OfficeFavoriteFolderDto::isSelected).count());
                assertEquals(List.of("洽谈"), tagService.list().getFirst().tags());
                var project = new OfficeProjectFavoriteService(currentUser, mock(OfficeProjectAccessService.class),
                    products, session.getMapper(OfficeProjectFavoriteItemMapper.class));
                assertTrue(project.saveProjectFavorite("PROJECT", "P-1", true).selected());
                assertEquals(List.of("P-1"), project.listProjectFavoriteProductIds("PROJECT"));

                personal.saveProductFolders("P-1", List.of());
                project.saveProjectFavorite("PROJECT", "P-1", false);
                assertTrue(personal.listFavoriteProductIds().isEmpty());
                assertTrue(tagService.list().isEmpty());
                assertTrue(project.listProjectFavoriteProductIds("PROJECT").isEmpty());
                verifyWorkspaceCollections(scoped, session, users.selectById("LOCAL-DEV"));
                verifyRenderClaimAndStateVersion(session.getMapper(OfficeProductBundleMapper.class));
            }
            verifyConcurrentBundleLimit(scoped, factory.getObject());
        } finally {
            try (var connection = database.getConnection(); var statement = connection.createStatement()) {
                statement.execute("drop schema " + schema + " cascade");
            }
        }
    }

    private void verifyConcurrentBundleLimit(DriverManagerDataSource database, SqlSessionFactory factory) throws Exception {
        var transactions = new TransactionTemplate(new DataSourceTransactionManager(database));
        var mapper = new SqlSessionTemplate(factory).getMapper(OfficeProductBundleMapper.class);
        var users = mock(CurrentUserService.class);
        var owner = new OfficeUser();
        owner.setUserId("LOCAL-DEV");
        when(users.currentUser()).thenReturn(owner);
        var service = new OfficeProductBundleService(mapper, users, mock(OfficeProjectAccessService.class),
            mock(OfficeFavoriteService.class), mock(OfficeFavoriteTagService.class), mock(OfficeService.class),
            mock(LocalProductService.class), new ObjectMapper());
        assertEquals(1, mapper.create(new OfficeProductBundleMapper.Row("LIMIT-EXISTING", "LOCAL-DEV", "组合", 1, "[]")));
        for (long number = mapper.countForUser("LOCAL-DEV"); number < 9; number++) {
            mapper.create(new OfficeProductBundleMapper.Row("LIMIT-" + number, "LOCAL-DEV", "组合", 1, "[]"));
        }
        var barrier = new CyclicBarrier(2);
        Callable<Integer> create = () -> {
            barrier.await(5, TimeUnit.SECONDS);
            try {
                transactions.execute(status -> service.save(UUID.randomUUID().toString(), new Save("新组合", 0, List.of())));
                return 200;
            } catch (BusinessException failure) {
                return failure.getCode();
            }
        };
        try (var workers = Executors.newVirtualThreadPerTaskExecutor()) {
            var first = workers.submit(create);
            var second = workers.submit(create);
            assertEquals(Set.of(200, 409), Set.copyOf(List.of(first.get(10, TimeUnit.SECONDS), second.get(10, TimeUnit.SECONDS))));
        }
        assertEquals(10, mapper.countForUser("LOCAL-DEV"));
        assertEquals("改名", transactions.execute(status -> service.save("LIMIT-EXISTING", new Save("改名", 1, List.of()))).name());

        var otherOwner = new OfficeUser();
        otherOwner.setUserId("OTHER-OWNER");
        when(users.currentUser()).thenReturn(otherOwner);
        assertEquals("其他账号组合", transactions.execute(status -> service.save("LIMIT-OTHER",
            new Save("其他账号组合", 0, List.of()))).name());
    }

    private void verifyRenderClaimAndStateVersion(OfficeProductBundleMapper mapper) {
        var bundle = new OfficeProductBundleMapper.Row("RENDER-CHECK", "LOCAL-DEV", "测试组合", 1, "[]");
        assertEquals(1, mapper.create(bundle));
        var row = new com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender();
        row.setRenderId("RENDER-1");
        row.setBundleId(bundle.bundleId());
        row.setUserId(bundle.userId());
        row.setBundleRevision(1);
        row.setClientChangeId("CHANGE-1");
        row.setContentHash("content");
        row.setItemsHash("items");
        row.setStyle("modern");
        row.setAngle("perspective");
        row.setLighting("daylight");
        row.setModel("openai");
        assertEquals(1, mapper.reserveRender(row));
        assertEquals(1, mapper.update(bundle));
        assertEquals(0, mapper.markSubmitting(row));
        assertEquals("PREPARING", mapper.findRender(bundle.bundleId(), bundle.userId()).getStatus());

        row.setStatus("FAILED");
        assertEquals(1, mapper.updateRender(row, "PREPARING"));
        row.setBundleRevision(2);
        assertEquals(1, mapper.reserveRender(row));
        assertEquals(1, mapper.markSubmitting(row));
        var first = mapper.findRender(bundle.bundleId(), bundle.userId());
        var late = mapper.findRender(bundle.bundleId(), bundle.userId());
        first.setStatus("DOWNLOAD_PENDING");
        first.setProviderImageUrl("https://example.test/result.png");
        assertEquals(1, mapper.updateRender(first, "SUBMITTING"));
        late.setStatus("RUNNING");
        assertEquals(0, mapper.updateRender(late, "SUBMITTING"));
        var saved = mapper.findRender(bundle.bundleId(), bundle.userId());
        assertEquals("DOWNLOAD_PENDING", saved.getStatus());
        assertEquals(first.getProviderImageUrl(), saved.getProviderImageUrl());
    }

    private void verifyWorkspaceCollections(DriverManagerDataSource database, SqlSession session, OfficeUser member) throws Exception {
        var jdbc = new JdbcTemplate(database);
        jdbc.update("""
            insert into office_user(user_id, username, password_hash, display_name, role)
            values ('OTHER-OWNER', 'other-owner', 'unused', '其他工作区', 'DEALER')
            """);
        jdbc.update("""
            insert into office_workspace(workspace_id, name, owner_user_id, dealer_slot_no)
            values ('WORKSPACE-A', '本地商品', 'LOCAL-DEV', 1), ('WORKSPACE-B', '其他工作区', 'OTHER-OWNER', 2)
            """);
        jdbc.update("""
            insert into office_product(product_id, workspace_id, name, category_code, factory_code,
                factory_model, revision, created_by, updated_by)
            values ('TEA-TABLE', 'WORKSPACE-A', '本地茶几', 'TB', '', 'MODEL-A', 1, 'LOCAL-DEV', 'LOCAL-DEV')
            """);
        jdbc.update("""
            insert into office_product_variant(variant_id, workspace_id, product_id, display_name, width_mm, depth_mm, position, active)
            values ('STANDARD', 'WORKSPACE-A', 'TEA-TABLE', '1.2 米', 1200, 600, 0, true),
                   ('INACTIVE', 'WORKSPACE-A', 'TEA-TABLE', '旧款', 1000, 600, 1, false)
            """);

        member.setWorkspaceId("WORKSPACE-A");
        var currentUser = mock(CurrentUserService.class);
        when(currentUser.authEnabled()).thenReturn(true);
        when(currentUser.currentUser()).thenReturn(member);
        var access = mock(OfficeCatalogAccess.class);
        when(access.capabilities()).thenReturn(new OfficeCatalogAccess.Capabilities(false));
        var json = new ObjectMapper();
        var local = new LocalProductService(jdbc, json, currentUser, access, mock(WorkbookPreviewCache.class),
            new LocalCatalogReader(new NamedParameterJdbcTemplate(jdbc)), new ProductSyncProperties());
        var shared = mock(SharedCatalogService.class);
        when(shared.resolveViewMode()).thenReturn("none");
        var gateway = mock(RsdpCatalogGateway.class);
        var products = new ProductQueryService(gateway, mock(CatalogProductFilterService.class), shared, access, local,
            currentUser, mock(OfficeCatalogLinks.class));
        var tagService = new OfficeFavoriteTagService(currentUser, session.getMapper(OfficeFavoriteTagMapper.class),
            session.getMapper(OfficeFavoriteItemMapper.class), session.getMapper(OfficeProductBundleMapper.class));
        var personal = new OfficeFavoriteService(currentUser, products,
            session.getMapper(OfficeFavoriteFolderMapper.class), session.getMapper(OfficeFavoriteItemMapper.class), tagService);
        var project = new OfficeProjectFavoriteService(currentUser, mock(OfficeProjectAccessService.class),
            products, session.getMapper(OfficeProjectFavoriteItemMapper.class));

        String localReference = "OFFICE-LOCAL-TEA-TABLE";
        String folder = personal.listFolders(null).get(0).getFolderId();
        personal.saveProductFolders(localReference, List.of(folder));
        assertTrue(project.saveProjectFavorite("PROJECT", localReference, true).selected());
        assertEquals("本地茶几", personal.listFavoriteItems(folder).get(0).getProductName());
        assertEquals(localReference, project.listProjectFavoriteItems("PROJECT").get(0).getRspuId());

        var office = mock(OfficeService.class);
        var bundles = new OfficeProductBundleService(session.getMapper(OfficeProductBundleMapper.class),
            currentUser, mock(OfficeProjectAccessService.class), personal, tagService, office, local, json);
        var localItem = new Item(localReference, "STANDARD", 1);
        var saved = bundles.save("BUNDLE", new Save("茶几组合", 0, List.of(localItem)));
        assertEquals("1.2 米", saved.items().get(0).variant());
        assertEquals(saved, bundles.list().get(0));
        bundles.setFavorite("BUNDLE", new FavoriteSave("PERSONAL", null, true));
        bundles.setFavorite("BUNDLE", new FavoriteSave("PROJECT", "PROJECT", true));
        bundles.setFavorite("BUNDLE", new FavoriteSave("PROJECT", "PROJECT-B", true));
        var favorited = bundles.list().getFirst();
        assertTrue(favorited.personalFavorite());
        assertEquals(java.util.Set.of("PROJECT", "PROJECT-B"), new java.util.HashSet<>(favorited.projectFavoriteIds()));
        assertEquals(List.of(folder), bundles.saveFavoriteFolders("BUNDLE", List.of(folder)));
        assertEquals(List.of("组合标签"), tagService.save("BUNDLE", "BUNDLE", List.of("组合标签")).tags());
        assertEquals(List.of(folder), bundles.listFavoriteFolderIds("BUNDLE"));
        bundles.setFavorite("BUNDLE", new FavoriteSave("PROJECT", "PROJECT-B", false));
        assertEquals(List.of("PROJECT"), bundles.list().getFirst().projectFavoriteIds());
        assertThrows(BusinessException.class, () -> bundles.save("BUNDLE",
            new Save("茶几组合", 1, List.of(new Item(localReference, "INACTIVE", 1)))));
        verifyNoInteractions(gateway, office);

        when(shared.resolveViewMode()).thenReturn("full");
        var publicItem = new ProductListItemDto();
        publicItem.setRspuId("RSPU-PUBLIC");
        when(gateway.inView("RSPU-PUBLIC", "full")).thenReturn(true);
        var publicDetail = new ProductDetailDto();
        publicDetail.setRspuId("RSPU-PUBLIC");
        publicDetail.setStatus("active");
        when(gateway.getProductDetail("RSPU-PUBLIC")).thenReturn(publicDetail);
        when(gateway.listProducts("full")).thenReturn(List.of(publicItem));
        personal.saveProductFolders("RSPU-PUBLIC", List.of(folder));
        assertEquals(2, personal.listFavoriteItems(folder).size());
        when(gateway.listProducts("full")).thenThrow(new BusinessException("公共库暂不可用"));
        assertEquals(localReference, personal.listFavoriteItems(folder).get(0).getRspuId());

        var publicVariant = new OfficeProductDto();
        publicVariant.setName("公共商品");
        when(office.currentProductVariant("RSPU-PUBLIC", "PUBLIC-VARIANT")).thenReturn(publicVariant);
        var mixed = bundles.save("BUNDLE", new Save("混合组合", 1,
            List.of(localItem, new Item("RSPU-PUBLIC", "PUBLIC-VARIANT", 1))));
        assertEquals(mixed, bundles.list().get(0));

        verifyReferencePrice(local, member);
        verifyNewProductIsVisibleImmediatelyAfterSave(local, member);

        member.setWorkspaceId("WORKSPACE-B");
        when(shared.resolveViewMode()).thenReturn("none");
        assertEquals(localReference, personal.listFavoriteItems(folder).getFirst().getRspuId());
        assertEquals(localReference, project.listProjectFavoriteItems("PROJECT").getFirst().getRspuId());
        assertTrue(bundles.list().getFirst().items().getFirst().available());
        var displayed = json.writeValueAsString(List.of(personal.listFavoriteItems(folder),
            project.listProjectFavoriteItems("PROJECT"), bundles.list()));
        assertFalse(displayed.contains("factoryPrice"));
        assertFalse(displayed.contains("462.72"));
        // A factory workspace retains the original private catalog boundary.
        jdbc.update("update office_workspace set workspace_type='FACTORY' where workspace_id='WORKSPACE-B'");
        assertTrue(personal.listFavoriteItems(folder).isEmpty());
        assertTrue(project.listProjectFavoriteItems("PROJECT").isEmpty());
        assertThrows(BusinessException.class, () -> personal.saveProductFolders(localReference, List.of(folder)));
        assertThrows(BusinessException.class, () -> project.saveProjectFavorite("PROJECT", localReference, true));
        var hidden = bundles.save("BUNDLE", new Save("其他工作区", 2, List.of(localItem))).items().getFirst();
        assertFalse(hidden.available());
        assertNull(hidden.name()); assertNull(hidden.variant()); assertNull(hidden.imageUrl());
        assertThrows(BusinessException.class, () -> bundles.save("NEW-BUNDLE", new Save("新增不可见商品", 0, List.of(localItem))));
        assertNull(bundles.list().get(0).items().get(0).name());
        assertNull(bundles.list().get(0).items().get(0).variant());
        bundles.delete("BUNDLE", 3);
        assertTrue(bundles.list().isEmpty());
        assertTrue(session.getMapper(OfficeProductBundleMapper.class).listFavorites(member.getUserId()).isEmpty(),
            "删除组合应级联清理个人和项目收藏");
        assertTrue(tagService.list().isEmpty(), "删除组合应清理独立标签");
    }

    private void verifyNewProductIsVisibleImmediatelyAfterSave(LocalProductService local, OfficeUser member) {
        var variant = new Variant(null, "标准规格", BigDecimal.valueOf(1200), BigDecimal.valueOf(600),
            null, null, null, null, null);
        var product = new Input(null, null, "新商品", "TB", null, "NEW-ONLY-20261208", List.of(variant), List.of());
        String previousRole = member.getRole();
        member.setRole(OfficeUser.ROLE_DATA_ENTRY);
        String productId;
        try {
            productId = local.save(new SaveRequest(UUID.randomUUID(), List.of(product), null)).getFirst().id();
        } finally {
            member.setRole(previousRole);
        }

        var catalog = local.list(1, "NEW-ONLY-20261208");
        assertFalse(catalog.canWrite());
        assertEquals(List.of(productId), catalog.products().stream().map(row -> row.id()).toList());
        assertEquals("标准规格", local.detail(productId).variants().getFirst().name());
    }

    private void verifyReferencePrice(LocalProductService local, OfficeUser member) {
        String previousRole = member.getRole();
        member.setRole("DATA_ENTRY");
        try {
            var price = new BigDecimal("1380.50");
            var width = BigDecimal.valueOf(1200);
            var depth = BigDecimal.valueOf(600);
            var cost = new BigDecimal("462.72");
            var standard = new Variant("STANDARD", "1.2 米", width, depth, null, null, null, null, price, cost);
            var unpriced = new Variant(null, "加长款", width.add(BigDecimal.valueOf(200)), depth, null, null, null, null, null);
            var product = new Input("TEA-TABLE", 1, "本地茶几", "TB", null, "MODEL-A", List.of(standard, unpriced), List.of());
            local.save(new SaveRequest(UUID.randomUUID(), List.of(product), null));

            var detail = local.detail("TEA-TABLE");
            assertEquals(price, detail.variants().getFirst().referencePrice());
            assertNull(detail.variants().getLast().referencePrice());
            var card = local.list(1, "MODEL-A").products().getFirst();
            assertEquals(price, card.minReferencePrice());
            assertTrue(card.multipleVariants());

            var cleared = new Variant("STANDARD", "1.2 米", width, depth, null, null, null, null, null, null, true, false);
            var update = new Input("TEA-TABLE", detail.product().revision(), "本地茶几", "TB", null, "MODEL-A", List.of(cleared), List.of());
            local.save(new SaveRequest(UUID.randomUUID(), List.of(update), null));
            assertNull(local.detail("TEA-TABLE").variants().getFirst().referencePrice());
            assertEquals(cost, local.detail("TEA-TABLE").variants().getFirst().factoryPrice());
            assertNull(local.list(1, "MODEL-A").products().getFirst().minReferencePrice());
        } finally {
            member.setRole(previousRole);
        }
    }
}
