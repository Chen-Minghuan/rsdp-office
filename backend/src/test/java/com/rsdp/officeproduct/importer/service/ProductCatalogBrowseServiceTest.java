package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.dto.request.CatalogProductPageRequest;
import com.rsdp.officeproduct.importer.dto.response.ProductDetailDto;
import com.rsdp.officeproduct.importer.dto.response.CatalogFacetsDto;
import com.rsdp.officeproduct.importer.dto.response.CatalogProductPageDto;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogReader;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogSearchService;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogLinks;
import com.rsdp.officeproduct.importer.office.service.SharedCatalogService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.test.util.ReflectionTestUtils;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ProductCatalogBrowseServiceTest {
    private static final LocalCatalogReader.Scope WORKSPACE_SCOPE = new LocalCatalogReader.Scope("WORKSPACE", false, true);
    private final CurrentUserService users = mock(CurrentUserService.class);
    private final LocalCatalogReader local = mock(LocalCatalogReader.class);
    private final SharedCatalogService visibility = mock(SharedCatalogService.class);
    private final RsdpCatalogGateway rsdp = mock(RsdpCatalogGateway.class);
    private final CatalogProductFilterService advancedFilters = mock(CatalogProductFilterService.class);
    private final CatalogSmartSearchService smartSearch = mock(CatalogSmartSearchService.class);
    private final LocalCatalogSearchService localSearch = mock(LocalCatalogSearchService.class);
    private final OfficeCatalogLinks links = mock(OfficeCatalogLinks.class);
    private final ProductCatalogBrowseService service = new ProductCatalogBrowseService(users, visibility, local, rsdp, advancedFilters, smartSearch, localSearch, links);
    private static final String SEARCH_ID = "edabf540-8c0b-423d-83b0-9c177f1b8801";

    @ParameterizedTest
    @CsvSource({"23, 57, 10", "57, 23, 10", "1, 24, 5", "24, 1, 5", "0, 22, 10", "22, 0, 10", "3, 3, 1",
        "130, 260, 150", "37, 450, 200", "0, 650, 500"})
    void readsConsecutiveMixedPagesWithoutMissingOrRepeatingRows(int localCount, int sharedCount, int size) {
        seedLocal(localCount);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(rsdp.pageProducts(eq("full"), anyInt(), anyInt(), eq(""), eq("active"), isNull())).thenAnswer(call -> {
            int page = call.getArgument(1);
            int upstreamSize = call.getArgument(2);
            assertThat(upstreamSize).isLessThanOrEqualTo(100);
            int from = Math.min(sharedCount, (page - 1) * upstreamSize);
            List<ProductListItemDto> rows = IntStream.range(from, Math.min(sharedCount, from + upstreamSize))
                .mapToObj(this::sharedRow).toList();
            return new CatalogProductPageDto(sharedCount, sharedCount, sharedCount, page, upstreamSize, rows,
                CatalogFacetsDto.empty());
        });

        List<String> expected = new ArrayList<>();
        for (int index = 0; index < Math.max(localCount, sharedCount); index++) {
            if (index < localCount) expected.add("local-" + index);
            if (index < sharedCount) expected.add("shared-" + index);
        }
        for (int page = 1; (page - 1) * size < expected.size(); page++) {
            var result = service.page(page, size, "", "", "", new CatalogProductPageRequest(), "");
            int offset = (page - 1) * size;
            assertThat(result.total()).isEqualTo(expected.size());
            assertThat(result.rows()).extracting(row -> row.local() == null ? row.shared().getRspuId() : row.local().id())
                .containsExactlyElementsOf(expected.subList(offset, Math.min(expected.size(), offset + size)));
        }
        assertThat(service.page(expected.size() / size + 2, size, "", "", "", new CatalogProductPageRequest(), "").rows()).isEmpty();
    }

    @Test
    void systemAdminSeesOfficeProductsAndOnlyUnmatchedPublicProductsInTheSameCatalog() {
        var admin = new OfficeUser();
        admin.setIsSystemAdmin(true);
        when(users.currentUser()).thenReturn(admin);
        when(visibility.canViewSharedCatalog(admin)).thenReturn(true);
        var scope = LocalCatalogReader.Scope.forUser(admin);
        var officeProduct = new CatalogItem("local-0", 1, "Office 茶几", "TB", "F01", "MODEL-1", "IMG-1", new BigDecimal("418"), false);
        when(local.browseCounts(scope, "", "", "")).thenReturn(new LocalCatalogReader.Counts(1, 1));
        when(local.browseRows(scope, "", "", "", 0, 1)).thenReturn(List.of(officeProduct));
        when(local.categories(scope)).thenReturn(List.of("TB"));
        when(local.colors(scope)).thenReturn(List.of("胡桃色"));
        when(local.suggestions(scope, "茶几", "", "", 8)).thenReturn(List.of("Office 茶几"));
        when(links.hiddenRspuIds()).thenReturn(Set.of("shared-0"));
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(sharedRow(0), sharedRow(1)));

        var result = service.page(1, 2, "", "", "", new CatalogProductPageRequest(), "");

        assertThat(result.localTotal()).isEqualTo(1);
        assertThat(result.catalogTotal()).isEqualTo(2);
        assertThat(result.canManageLocal()).isFalse();
        assertThat(result.rows().getFirst().local()).isEqualTo(officeProduct);
        assertThat(result.rows().get(1).shared().getRspuId()).isEqualTo("shared-1");
        assertThat(service.facets("").localCategories()).containsExactly("TB");
        assertThat(service.suggestions("茶几", "", "", 8, false)).containsExactly("Office 茶几");
    }

    @Test
    void plainCatalogCountsOnlyActiveProductsAcrossKeywordSearches() {
        seedLocal(0);
        when(local.browseCounts(WORKSPACE_SCOPE, "会议", "", "")).thenReturn(new LocalCatalogReader.Counts(0, 0));
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var first = sharedRow(0);
        var second = sharedRow(1);
        when(rsdp.pageProducts("full", 1, 100, "", "active", null)).thenReturn(
            new CatalogProductPageDto(2, 3, 2, 1, 100, List.of(first, second), CatalogFacetsDto.empty()));
        when(rsdp.pageProducts("full", 1, 100, "会议", "active", null)).thenReturn(
            new CatalogProductPageDto(1, 3, 2, 1, 100, List.of(first), CatalogFacetsDto.empty()));

        var catalog = service.page(1, 20, "", "", "", new CatalogProductPageRequest(), "");
        var matches = service.page(1, 20, "会议", "", "", new CatalogProductPageRequest(), "");

        assertThat(catalog.total()).isEqualTo(2);
        assertThat(catalog.catalogTotal()).isEqualTo(2);
        assertThat(catalog.rows()).hasSize(2);
        assertThat(matches.total()).isEqualTo(1);
        assertThat(matches.catalogTotal()).isEqualTo(2);
        assertThat(matches.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
    }

    @Test
    void closingPublicCatalogLeavesLocalRowsAndFacetsWithoutCallingRsdp() {
        seedLocal(2);
        when(local.categories(WORKSPACE_SCOPE)).thenReturn(List.of("TB"));
        when(local.colors(WORKSPACE_SCOPE)).thenReturn(List.of("胡桃色 黑色", "黑", "灯带"));

        var page = service.page(1, 20, "", "", "", new CatalogProductPageRequest(), "");
        assertThat(page.rows()).extracting(row -> row.local().id()).containsExactly("local-0", "local-1");
        assertThat(page.catalogTotal()).isEqualTo(2);
        assertThat(service.facets("").localCategories()).containsExactly("TB");
        assertThat(service.facets("").sharedCategories()).isEmpty();
        assertThat(service.facets("").colors()).containsExactly("胡桃色", "黑色");
        verifyNoInteractions(rsdp);
    }

    @Test
    void anUnavailablePublicCatalogStillReturnsPrivateRowsWithAStatusFlag() {
        seedLocal(2);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(rsdp.pageProducts("full", 1, 100, "", "active", null)).thenThrow(new BusinessException("目录暂不可用"));

        var page = service.page(1, 20, "", "", "", new CatalogProductPageRequest(), "");
        assertThat(page.sharedUnavailable()).isTrue();
        assertThat(page.rows()).extracting(row -> row.local().id()).containsExactly("local-0", "local-1");
    }

    @Test
    void removesTheEntireConfirmedPublicProductBeforeCountsAndPaginationEvenWithoutLocalRows() {
        seedLocal(0);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of("shared-0"));
        var covered = sharedRow(0);
        covered.setRetailPrice(new BigDecimal("2800"));
        var publicOnly = sharedRow(1);
        publicOnly.setRetailPrice(new BigDecimal("1400"));
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(covered, publicOnly, sharedRow(2)));

        var first = service.page(1, 1, "", "", "", new CatalogProductPageRequest(), "");
        var second = service.page(2, 1, "", "", "", new CatalogProductPageRequest(), "");
        assertThat(first.total()).isEqualTo(2);
        assertThat(first.catalogTotal()).isEqualTo(2);
        assertThat(first.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-1");
        assertThat(first.rows().getFirst().shared().getRetailPrice()).isEqualByComparingTo("1400");
        assertThat(second.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-2");
        verify(rsdp, never()).pageProducts(anyString(), anyInt(), anyInt(), anyString(), anyString(), isNull());
    }

    @Test
    void advancedFiltersUseFilterSnapshotAndExcludeLocalRows() {
        seedLocal(2);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var summary = new ProductListItemDto();
        summary.setRspuId("shared-0");
        summary.setProductName("1.4米职员台");
        summary.setStatus("active");
        var variant = new ProductDetailDto.Variant();
        variant.setWidthMm(new BigDecimal("1400"));
        variant.setMaterialText("PB");
        when(rsdp.listFilterProductsForBrowse("full"))
            .thenReturn(List.of(new CatalogFilterProduct(summary, "钢脚", List.of(variant))));
        var advanced = new CatalogProductPageRequest();
        advanced.setWidthRanges(List.of("R1200_1600"));

        var page = service.page(1, 20, "", "", "", advanced, "");
        assertThat(page.total()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
        verify(local, never()).rows(any(), any(), any(), any(), anyLong(), anyInt());
        verify(local, never()).browseRows(any(), any(), any(), any(), anyLong(), anyInt());

        advanced.setWidthRanges(List.of("GT_2800"));
        assertThat(service.page(1, 20, "", "", "", advanced, "").total()).isZero();
    }

    @Test
    void advancedFiltersExcludeOffSaleProductsFromRowsAndCatalogTotal() {
        seedLocal(0);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var active = sharedRow(0);
        active.setProductName("1.4米职员台");
        var offSale = sharedRow(1);
        offSale.setProductName("1.4米职员台");
        offSale.setStatus("inactive");
        var variant = new ProductDetailDto.Variant();
        variant.setWidthMm(new BigDecimal("1400"));
        variant.setMaterialText("PB");
        when(rsdp.listFilterProductsForBrowse("full")).thenReturn(List.of(
            new CatalogFilterProduct(active, "钢脚", List.of(variant)),
            new CatalogFilterProduct(offSale, "钢脚", List.of(variant))));
        var advanced = new CatalogProductPageRequest();
        advanced.setWidthRanges(List.of("R1200_1600"));

        var page = service.page(1, 20, "", "", "", advanced, "");

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.catalogTotal()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
    }

    @Test
    void catalogOnlyOffersSharedProductsThatAreOnSale() {
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        ProductListItemDto offSale = sharedRow(1);
        offSale.setStatus("inactive");
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(sharedRow(0), offSale));

        var page = service.page(1, 20, "", "shared:柜类", "", new CatalogProductPageRequest(), "");

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.catalogTotal()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
    }

    @Test
    void smartSearchRanksAfterApplyingQuickAndAdvancedFiltersAndBeforePagination() {
        seedLocal(2);
        var user = users.currentUser();
        when(visibility.canViewSharedCatalog(user)).thenReturn(true);
        var a = sharedRow(0);
        var b = sharedRow(1);
        var tooWide = sharedRow(2);
        var wrongColor = sharedRow(3);
        for (var row : List.of(a, b, tooWide, wrongColor)) {
            row.setProductName("会议桌");
            row.setCategoryPath(List.of("桌类"));
            row.setStatus("active");
            row.setColorPrimaryName("白色");
        }
        wrongColor.setColorPrimaryName("灰色");
        var narrow = new ProductDetailDto.Variant();
        narrow.setWidthMm(new BigDecimal("1400"));
        var wide = new ProductDetailDto.Variant();
        wide.setWidthMm(new BigDecimal("2400"));
        when(rsdp.listFilterProductsForBrowse("full")).thenReturn(List.of(
            new CatalogFilterProduct(a, "", List.of(narrow)),
            new CatalogFilterProduct(b, "", List.of(narrow)),
            new CatalogFilterProduct(tooWide, "", List.of(wide)),
            new CatalogFilterProduct(wrongColor, "", List.of(narrow))));
        when(smartSearch.rank(user, SEARCH_ID, List.of(a, b))).thenReturn(List.of(b, a));
        var advanced = new CatalogProductPageRequest();
        advanced.setWidthRanges(List.of("R1200_1600"));

        var result = service.page(1, 1, "", "shared:桌类", "白色", advanced, SEARCH_ID);

        assertThat(result.total()).isEqualTo(2);
        assertThat(result.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-1");
        assertThat(result.localTotal()).isEqualTo(2);
        verify(local, never()).rows(any(), any(), any(), any(), anyLong(), anyInt());
        verify(local, never()).browseRows(any(), any(), any(), any(), anyLong(), anyInt());
    }

    @Test
    void rejectsStartingAndReplayingSmartSearchWhenSharedCatalogIsDisabled() {
        seedLocal(1);

        assertThatThrownBy(() -> service.startSearch("蓝色椅子", null, "shared")).isInstanceOf(AccessDeniedException.class);
        assertThatThrownBy(() -> service.page(1, 20, "", "", "", new CatalogProductPageRequest(), SEARCH_ID))
            .isInstanceOf(AccessDeniedException.class);
        verifyNoInteractions(rsdp, smartSearch);
    }

    @Test
    void privateSearchAppliesLocalFiltersAndWorksWithSharedCatalogClosed() {
        seedLocal(3);
        var user = users.currentUser();
        String id = "local-" + SEARCH_ID;
        when(localSearch.start(user, "浅色木桌", null)).thenReturn(new CatalogSmartSearchService.Search(id, false));
        var first = new CatalogItem("LOCAL-1", 1, "测试桌一", "TB", "F", "M1", null, null, false);
        var second = new CatalogItem("LOCAL-2", 1, "测试桌二", "TB", "F", "M2", null, null, false);
        when(localSearch.rank(user, id, "TB", "原木色", true)).thenReturn(List.of(second, first));

        assertThat(service.startSearch("浅色木桌", null, "local").searchId()).isEqualTo(id);
        var result = service.page(2, 1, "", "local:TB", "原木色", new CatalogProductPageRequest(), id);

        assertThat(result.total()).isEqualTo(2);
        assertThat(result.rows()).extracting(ProductCatalogBrowseService.Row::local).containsExactly(first);
        verifyNoInteractions(rsdp, smartSearch, visibility);
    }

    @Test
    void staffDeskSearchReadsNamesAndCategoryPathsAcrossVisibleCatalogsBeforePaging() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(local.browseCounts(WORKSPACE_SCOPE, "职员桌", "", "")).thenReturn(new LocalCatalogReader.Counts(1, 1));
        var localDesk = new CatalogItem("D1", 1, "1.2米单人位职员台左", "OF", "", "M1", null, null, false);
        when(local.browseRows(WORKSPACE_SCOPE, "职员桌", "", "", 0, 1)).thenReturn(List.of(localDesk));
        var byName = sharedRow(1);
        byName.setProductName("1.2米双人位职员台");
        byName.setCategoryPath(List.of("办公家具"));
        var byCategory = sharedRow(2);
        byCategory.setProductName("W20 单人位");
        byCategory.setCategoryPath(List.of("办公家具", "员工桌"));
        var chair = sharedRow(3);
        chair.setProductName("职员椅");
        var sofa = sharedRow(4);
        sofa.setProductName("岩石沙发");
        var off = sharedRow(5);
        off.setProductName("职员桌");
        off.setStatus("inactive");
        var hidden = sharedRow(6);
        hidden.setProductName("职员桌");
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(byName, chair, hidden, sofa, off, byCategory));
        when(links.hiddenRspuIds()).thenReturn(Set.of(hidden.getRspuId()));

        var first = service.page(1, 2, "职员桌", "", "", new CatalogProductPageRequest(), "");
        assertThat(first.total()).isEqualTo(3);
        assertThat(first.rows()).containsExactly(new ProductCatalogBrowseService.Row(localDesk, null),
            new ProductCatalogBrowseService.Row(null, byName));
        assertThat(service.page(2, 2, "职员桌", "", "", new CatalogProductPageRequest(), "").rows())
            .containsExactly(new ProductCatalogBrowseService.Row(null, byCategory));

        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(local.browseCounts(WORKSPACE_SCOPE, "员工桌", "", "")).thenReturn(new LocalCatalogReader.Counts(1, 0));
        assertThat(service.page(1, 20, "员工桌", "", "", new CatalogProductPageRequest(), "").total()).isEqualTo(3);
        when(local.suggestions(WORKSPACE_SCOPE, "职员桌", "", "", 2)).thenReturn(List.of(localDesk.name(), "职员桌"));
        assertThat(service.suggestions("职员桌", "", "", 2, false)).containsExactly("职员桌", localDesk.name());
    }

    @Test
    void executiveDeskSearchAndSuggestionsMatchPublicNamesAndCategories() {
        seedLocal(0);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(local.browseCounts(WORKSPACE_SCOPE, "高管桌", "", "")).thenReturn(new LocalCatalogReader.Counts(0, 0));
        var named = sharedRow(1);
        named.setProductName("2.6米高管台右");
        named.setCategoryPath(List.of("办公家具"));
        var classified = sharedRow(2);
        classified.setProductName("E260 左向");
        classified.setCategoryPath(List.of("办公家具", "大班台"));
        var manager = sharedRow(3);
        manager.setProductName("2米主管台");
        var president = sharedRow(4);
        president.setProductName("3.2米总裁台");
        var chair = sharedRow(5);
        chair.setProductName("高管椅");
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(named, classified, manager, president, chair));

        var page = service.page(1, 20, "高管桌", "", "", new CatalogProductPageRequest(), "");
        assertThat(page.total()).isEqualTo(2);
        assertThat(page.rows()).extracting(ProductCatalogBrowseService.Row::shared).containsExactly(named, classified);
        assertThat(service.suggestions("高管桌", "", "", 8, true)).containsExactlyInAnyOrder("2.6米高管台右", "E260 左向");
    }

    @Test
    void publicSearchReceivesOriginalKeywordWhileLocalBrowseUsesTheNewEntry() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(local.browseCounts(WORKSPACE_SCOPE, "会议棹", "", ""))
            .thenReturn(new LocalCatalogReader.Counts(1, 1));
        when(rsdp.pageProducts(eq("full"), anyInt(), eq(100), anyString(), eq("active"), isNull()))
            .thenReturn(new CatalogProductPageDto(0, 0, 0, 1, 100, List.of(), CatalogFacetsDto.empty()));

        service.page(1, 20, "会议棹", "", "", new CatalogProductPageRequest(), "");

        verify(rsdp).pageProducts("full", 1, 100, "会议棹", "active", null);
        verify(local).browseCounts(WORKSPACE_SCOPE, "会议棹", "", "");
        verify(local).browseRows(WORKSPACE_SCOPE, "会议棹", "", "", 0L, 1);
    }

    @Test
    void publicSnapshotFilteringDoesNotApplyLocalTrigramTolerance() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(local.browseCounts(WORKSPACE_SCOPE, "会议棹", "", "胡桃色"))
            .thenReturn(new LocalCatalogReader.Counts(1, 1));
        when(local.browseRows(eq(WORKSPACE_SCOPE), eq("会议棹"), eq(""), eq("胡桃色"), anyLong(), anyInt()))
            .thenReturn(List.of(new CatalogItem("local-fuzzy", 1, "会议棹", "TB", "", "M", null, null, false)));
        var exact = sharedRow(0);
        exact.setProductName("会议棹");
        exact.setColorPrimaryName("胡桃色");
        var similar = sharedRow(1);
        similar.setProductName("会议桌");
        similar.setColorPrimaryName("胡桃色");
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(exact, similar));

        var page = service.page(1, 20, "会议棹", "", "胡桃色", new CatalogProductPageRequest(), "");

        assertThat(page.rows()).extracting(row -> row.local() == null ? row.shared().getRspuId() : row.local().id())
            .contains("local-fuzzy", "shared-0").doesNotContain("shared-1");
    }

    @Test
    void mixedPagesStayConsecutiveWhenBrowsingMatchesFewerThanStoredLocalRows() {
        OfficeUser user = new OfficeUser();
        user.setWorkspaceId("WORKSPACE");
        user.setRole("USER");
        when(users.currentUser()).thenReturn(user);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(local.counts(WORKSPACE_SCOPE, "", "", "")).thenReturn(new LocalCatalogReader.Counts(10, 10));
        when(local.browseCounts(WORKSPACE_SCOPE, "桌", "", "")).thenReturn(new LocalCatalogReader.Counts(10, 3));
        when(local.browseRows(eq(WORKSPACE_SCOPE), eq("桌"), eq(""), eq(""), anyLong(), anyInt())).thenAnswer(call -> {
            long offset = call.getArgument(4);
            int size = call.getArgument(5);
            return IntStream.range((int) offset, Math.min(3, (int) offset + size)).mapToObj(index ->
                new CatalogItem("local-" + index, 1, "本地桌", "TB", "", "MODEL-" + index, null, null, false)).toList();
        });
        when(rsdp.pageProducts(eq("full"), anyInt(), anyInt(), eq("桌"), eq("active"), isNull())).thenAnswer(call -> {
            int sourcePage = call.getArgument(1);
            int upstreamSize = call.getArgument(2);
            assertThat(upstreamSize).isLessThanOrEqualTo(100);
            int from = Math.min(5, (sourcePage - 1) * upstreamSize);
            return new CatalogProductPageDto(5, 5, 5, sourcePage, upstreamSize,
                IntStream.range(from, Math.min(5, from + upstreamSize)).mapToObj(this::sharedRow).toList(),
                CatalogFacetsDto.empty());
        });

        List<String> expected = List.of("local-0", "shared-0", "local-1", "shared-1", "local-2", "shared-2",
            "shared-3", "shared-4");
        List<String> actual = new ArrayList<>();
        for (int page = 1; (page - 1) * 2 < expected.size(); page++) {
            var result = service.page(page, 2, "桌", "", "", new CatalogProductPageRequest(), "");
            assertThat(result.total()).isEqualTo(8);
            actual.addAll(result.rows().stream()
                .map(row -> row.local() == null ? row.shared().getRspuId() : row.local().id()).toList());
        }
        assertThat(actual).containsExactlyElementsOf(expected);
    }

    @Test
    void suggestionsStayLocalAndClampLimit() {
        seedLocal(1);
        when(local.suggestions(WORKSPACE_SCOPE, "桌", "", "", 20)).thenReturn(List.of("会议桌"));

        assertThat(service.suggestions(" 桌 ", "", "", 100, false)).containsExactly("会议桌");
        assertThat(service.suggestions("桌", "shared:桌类", "", 8, false)).isEmpty();
        verify(local).suggestions(WORKSPACE_SCOPE, "桌", "", "", 20);
    }

    @Test
    void catalogSuggestionsIncludeVisibleSharedNamesAndCodesAlongsideLocalLabels() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var sharedDesk = sharedRow(1);
        sharedDesk.setProductName("单人位职员台");
        sharedDesk.setRspuCode("MODEL-123");
        sharedDesk.setCategoryPath(List.of("办公家具"));
        sharedDesk.setColorPrimaryName(" 白色 ");
        var hidden = sharedRow(2);
        hidden.setProductName("已覆盖职员台");
        var inactive = sharedRow(3);
        inactive.setProductName("下架职员台");
        inactive.setStatus("inactive");
        var duplicate = sharedRow(4);
        duplicate.setProductName(sharedDesk.getProductName());
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(sharedDesk, hidden, inactive, duplicate));
        when(links.hiddenRspuIds()).thenReturn(Set.of(hidden.getRspuId()));
        when(local.suggestions(WORKSPACE_SCOPE, "职员桌", "", "", 2))
            .thenReturn(List.of("本地职员台一", "本地职员台二"));

        assertThat(service.suggestions("职员桌", "", "", 2, true)).containsExactly("本地职员台一", "单人位职员台");
        assertThat(service.suggestions("职员台", "", "", 8, true)).containsExactly("单人位职员台");
        assertThat(service.suggestions("职员桌", "shared:办公家具", "白色", 8, true)).containsExactly("单人位职员台");
        assertThat(service.suggestions("职员桌", "shared:办公家具", "蓝色", 8, true)).isEmpty();
        assertThat(service.suggestions("model-1", "", "", 8, true)).containsExactly("MODEL-123");
        assertThat(service.suggestions("职员桌", "local:OF", "", 8, true)).isEmpty();
        when(visibility.canViewSharedCatalog(any())).thenReturn(false);
        assertThat(service.suggestions("职员桌", "shared:办公家具", "白色", 8, true)).isEmpty();
        verify(rsdp, times(1)).listSharedCatalogForBrowse();
    }

    @Test
    void sharedSuggestionFailurePreservesLocalLabelsAndLocalOnlyRequestsSkipTheGateway() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(local.suggestions(WORKSPACE_SCOPE, "桌", "", "", 8)).thenReturn(List.of("本地桌"));
        when(rsdp.listSharedCatalogForBrowse()).thenThrow(new BusinessException("目录暂时不可用"));

        assertThat(service.suggestions("桌", "", "", 8, false)).containsExactly("本地桌");
        verifyNoInteractions(rsdp);
        assertThat(service.suggestions("桌", "", "", 8, true)).containsExactly("本地桌");
    }

    @Test
    void capsUpstreamSizeAt100WhileServingLargerLocalPageSizesWithoutGapsOrDuplicates() {
        int sharedCount = 650;
        for (int localCount : new int[]{0, 37}) {
            org.mockito.Mockito.reset(local, rsdp, visibility);
            seedLocal(localCount);
            when(visibility.canViewSharedCatalog(any())).thenReturn(true);
            java.util.concurrent.atomic.AtomicInteger calls = new java.util.concurrent.atomic.AtomicInteger();
            when(rsdp.pageProducts(eq("full"), anyInt(), anyInt(), eq(""), eq("active"), isNull())).thenAnswer(call -> {
                int requestedUpstreamSize = call.getArgument(2);
                // 模拟上游硬性限制 size<=100：一旦超限抛异常，若 Office 透传 150/500 就会走 sharedUnavailable 降级。
                if (requestedUpstreamSize > 100) throw new BusinessException("上游仅允许 size<=100");
                calls.incrementAndGet();
                int upstreamPage = call.getArgument(1);
                int from = (upstreamPage - 1) * requestedUpstreamSize;
                List<ProductListItemDto> rows = IntStream.range(from, Math.min(sharedCount, from + requestedUpstreamSize))
                    .mapToObj(this::sharedRow).toList();
                return new CatalogProductPageDto(sharedCount, sharedCount, sharedCount, upstreamPage, requestedUpstreamSize,
                    rows, CatalogFacetsDto.empty());
            });

            List<String> expected = new ArrayList<>();
            for (int index = 0; index < Math.max(localCount, sharedCount); index++) {
                if (index < localCount) expected.add("local-" + index);
                if (index < sharedCount) expected.add("shared-" + index);
            }

            for (int size : new int[]{150, 200, 500}) {
                List<String> actual = new ArrayList<>();
                for (int page = 1; (page - 1) * size < expected.size(); page++) {
                    calls.set(0);
                    int offset = (page - 1) * size;
                    var result = service.page(page, size, "", "", "", new CatalogProductPageRequest(), "");
                    assertThat(result.sharedUnavailable()).as("page %d size %d sharedUnavailable", page, size).isFalse();
                    assertThat(result.total()).isEqualTo(expected.size());
                    assertThat(result.catalogTotal()).isEqualTo(expected.size());
                    assertThat(result.rows().stream()
                        .map(row -> row.local() == null ? row.shared().getRspuId() : row.local().id()).toList())
                        .containsExactlyElementsOf(expected.subList(offset, Math.min(expected.size(), offset + size)));
                    actual.addAll(result.rows().stream()
                        .map(row -> row.local() == null ? row.shared().getRspuId() : row.local().id()).toList());
                    int maxCalls = (int) Math.ceil(size / 100.0) + 1;
                    assertThat(calls.get()).as("upstream requests for page %d size %d", page, size).isLessThanOrEqualTo(maxCalls);
                }
                assertThat(actual).containsExactlyElementsOf(expected);
            }
        }
    }

    @Test
    void allowsPageSize500AndRejects501EvenWithoutAdvancedFilters() {
        seedLocal(0);
        assertThat(service.page(1, 500, "", "", "", new CatalogProductPageRequest(), "").rows()).isEmpty();
        assertThatThrownBy(() -> service.page(1, 501, "", "", "", new CatalogProductPageRequest(), ""))
            .isInstanceOf(BusinessException.class)
            .hasMessageContaining("商品目录分页或筛选参数无效");

        var advanced = new CatalogProductPageRequest();
        advanced.setSize(500);
        advanced.setFeatures(List.of("TABLE_TOP"));
        assertThat(service.page(1, 500, "", "", "", advanced, "").rows()).isEmpty();
        advanced.setSize(501);
        assertThatThrownBy(() -> service.page(1, 501, "", "", "", advanced, ""))
            .isInstanceOf(BusinessException.class);
    }

    @Test
    void featuresFilterActivatesAdvancedModeAndExcludesLocalRows() {
        seedLocal(2);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var chair = sharedRow(0);
        chair.setProductName("带扶手职员椅");
        var cabinet = sharedRow(1);
        cabinet.setProductName("钢制文件柜");
        var variant = new ProductDetailDto.Variant();
        variant.setWidthMm(new BigDecimal("600"));
        when(rsdp.listFilterProductsForBrowse("full")).thenReturn(List.of(
            new CatalogFilterProduct(chair, "", List.of(variant)),
            new CatalogFilterProduct(cabinet, "", List.of(variant))));
        var advanced = new CatalogProductPageRequest();
        advanced.setFeatures(List.of("TUCK_UNDER_DESK"));

        var page = service.page(1, 20, "", "", "", advanced, "");

        assertThat(page.total()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
        verify(local, never()).browseRows(any(), any(), any(), any(), anyLong(), anyInt());
    }

    @Test
    void facetsCachesByKeywordHiddenAndUserScope() {
        seedLocal(1);
        users.currentUser().setUserId("USER-1");
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(local.categories(WORKSPACE_SCOPE)).thenReturn(List.of("TB"));
        when(local.colors(WORKSPACE_SCOPE)).thenReturn(List.of("胡桃色"));
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(sharedRow(0)));
        when(rsdp.filterSnapshotFetchedAt("full")).thenReturn(100L);
        when(links.hiddenRspuIds()).thenReturn(Set.of());

        var deskDto = facetsDto("A", 11);
        var chairDto = facetsDto("B", 22);
        var hiddenDto = facetsDto("C", 33);
        var otherUserDto = facetsDto("D", 44);
        when(advancedFilters.facets(eq("full"), argThat(r -> r != null && "桌".equals(r.getSearch())), eq(false)))
            .thenReturn(deskDto, otherUserDto);
        when(advancedFilters.facets(eq("full"), argThat(r -> r != null && "椅".equals(r.getSearch())), eq(false)))
            .thenReturn(chairDto);
        when(advancedFilters.facets(eq("full"), argThat(r -> r != null && "桌".equals(r.getSearch())), eq(false),
            eq(Set.of("shared-0")))).thenReturn(hiddenDto);

        assertThat(service.facets("桌").advanced()).isSameAs(deskDto);
        assertThat(service.facets("桌").advanced()).isSameAs(deskDto);
        verify(local, times(1)).categories(WORKSPACE_SCOPE);
        verify(advancedFilters, times(1))
            .facets(eq("full"), argThat(r -> "桌".equals(r.getSearch())), eq(false));

        assertThat(service.facets("椅").advanced()).isSameAs(chairDto);

        when(links.hiddenRspuIds()).thenReturn(Set.of("shared-0"));
        assertThat(service.facets("桌").advanced()).isSameAs(hiddenDto);

        when(links.hiddenRspuIds()).thenReturn(Set.of());
        var otherUser = new OfficeUser();
        otherUser.setUserId("USER-2");
        otherUser.setWorkspaceId("WS2");
        otherUser.setRole("USER");
        when(users.currentUser()).thenReturn(otherUser);
        assertThat(service.facets("桌").advanced()).isSameAs(otherUserDto);
        verify(advancedFilters, times(2))
            .facets(eq("full"), argThat(r -> "桌".equals(r.getSearch())), eq(false));

        // 公共库开关关闭后立即返回纯本地结果，不能复用之前缓存的公共分类。
        otherUser.setWorkspaceId("WORKSPACE");
        when(visibility.canViewSharedCatalog(any())).thenReturn(false);
        var closed = service.facets("桌");
        assertThat(closed.sharedCategories()).isEmpty();
        assertThat(closed.advanced().groups()).isEmpty();
    }

    @Test
    void facetsDoesNotCacheSharedUnavailableFallback() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(local.categories(WORKSPACE_SCOPE)).thenReturn(List.of("TB"));
        when(local.colors(WORKSPACE_SCOPE)).thenReturn(List.of("胡桃色 黑色", "黑", "灯带"));
        var okDto = facetsDto("A", 1);
        when(advancedFilters.facets(eq("full"), any(CatalogProductPageRequest.class), eq(false))).thenReturn(okDto);
        when(rsdp.listSharedCatalogForBrowse()).thenThrow(new BusinessException("目录暂不可用"))
            .thenReturn(List.of(sharedRow(0)));

        var unavailable = service.facets("桌");
        assertThat(unavailable.sharedUnavailable()).isTrue();
        assertThat(unavailable.colors()).containsExactly("胡桃色", "黑色");
        var recovered = service.facets("桌");
        assertThat(recovered.sharedUnavailable()).isFalse();
        assertThat(recovered.advanced()).isSameAs(okDto);
        assertThat(recovered.sharedCategories()).containsExactly("柜类");
        verify(rsdp, times(2)).listSharedCatalogForBrowse();

        when(advancedFilters.facets(eq("full"), argThat(r -> r != null && "错".equals(r.getSearch())), eq(false)))
            .thenThrow(new BusinessException("筛选派生异常")).thenReturn(okDto);
        assertThat(service.facets("错").sharedUnavailable()).isTrue();
        assertThat(service.facets("错").sharedUnavailable()).isFalse();
        verify(advancedFilters, times(2))
            .facets(eq("full"), argThat(r -> "错".equals(r.getSearch())), eq(false));
    }

    @Test
    void expiredSharedProductsServeStaleListRefreshOnceInBackgroundAndKeepOldOnFailure() throws Exception {
        seedLocal(0);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        var oldRow = sharedRow(1);
        oldRow.setProductName("职员桌旧款");
        var newRow = sharedRow(2);
        newRow.setProductName("职员桌新款");
        var loads = new AtomicInteger();
        var refreshStarted = new CountDownLatch(1);
        var releaseRefresh = new CountDownLatch(1);
        when(rsdp.listSharedCatalogForBrowse()).thenAnswer(inv -> {
            if (loads.incrementAndGet() == 1) return List.of(oldRow);
            refreshStarted.countDown();
            if (!releaseRefresh.await(5, TimeUnit.SECONDS)) throw new BusinessException("测试等待超时");
            return List.of(newRow);
        });

        assertThat(service.suggestions("职员桌", "", "", 8, true)).containsExactly("职员桌旧款");
        ageSharedSnapshot(31);

        try {
            assertThat(service.suggestions("职员桌", "", "", 8, true)).containsExactly("职员桌旧款");
            assertThat(service.suggestions("职员桌", "", "", 8, true)).containsExactly("职员桌旧款");
            assertThat(refreshStarted.await(2, TimeUnit.SECONDS)).isTrue();
            assertThat(loads.get()).isEqualTo(2);
        } finally {
            releaseRefresh.countDown();
        }

        long deadline = System.currentTimeMillis() + 5000;
        List<String> labels = List.of();
        while (System.currentTimeMillis() < deadline) {
            labels = service.suggestions("职员桌", "", "", 8, true);
            if (labels.contains("职员桌新款")) break;
            Thread.sleep(20);
        }
        assertThat(labels).containsExactly("职员桌新款");

        // 后台重建失败后旧快照仍然可用。
        var inFlight = (AtomicReference<?>) ReflectionTestUtils.getField(service, "sharedProductsRefresh");
        long flagDeadline = System.currentTimeMillis() + 2000;
        while (inFlight.get() != null && System.currentTimeMillis() < flagDeadline) Thread.sleep(10);
        ageSharedSnapshot(31);
        when(rsdp.listSharedCatalogForBrowse()).thenThrow(new BusinessException("主库挂了"));

        assertThat(service.suggestions("职员桌", "", "", 8, true)).containsExactly("职员桌新款");
        long failDeadline = System.currentTimeMillis() + 2000;
        while (inFlight.get() != null && System.currentTimeMillis() < failDeadline) Thread.sleep(10);
        assertThat(inFlight.get()).isNull();
        assertThat(service.suggestions("职员桌", "", "", 8, true)).containsExactly("职员桌新款");
    }

    @Test
    void olderBrowseSnapshotDoesNotSupplyRowsOrCountsWhenUpstreamFails() throws Exception {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        var old = sharedRow(0);
        old.setColorPrimaryName("黑色");
        var delisted = sharedRow(0);
        delisted.setColorPrimaryName("黑色");
        delisted.setStatus("inactive");
        when(rsdp.listSharedCatalogForBrowse()).thenReturn(List.of(old))
            .thenThrow(new BusinessException("目录暂不可用"), new BusinessException("目录暂不可用"))
            .thenReturn(List.of(delisted));
        when(local.browseCounts(WORKSPACE_SCOPE, "", "", "黑色")).thenReturn(new LocalCatalogReader.Counts(1, 1));
        var localRows = local.browseRows(WORKSPACE_SCOPE, "", "", "", 0, 1);
        when(local.browseRows(WORKSPACE_SCOPE, "", "", "黑色", 0, 1)).thenReturn(localRows);
        var request = new CatalogProductPageRequest();
        assertThat(service.page(1, 20, "", "", "黑色", request, "").total()).isEqualTo(2);
        ageSharedSnapshot(121);

        var colorPage = service.page(1, 20, "", "", "黑色", request, "");
        assertThat(colorPage.sharedUnavailable()).isTrue();
        assertThat(colorPage.catalogTotal()).isEqualTo(1);
        assertThat(colorPage.total()).isEqualTo(1);
        assertThat(colorPage.rows()).extracting(ProductCatalogBrowseService.Row::shared).containsOnlyNulls();

        var categoryPage = service.page(1, 20, "", "shared:柜类", "", request, "");
        assertThat(categoryPage.sharedUnavailable()).isTrue();
        assertThat(categoryPage.total()).isZero();
        assertThat(categoryPage.rows()).isEmpty();

        var recovered = service.page(1, 20, "", "", "黑色", request, "");
        assertThat(recovered.sharedUnavailable()).isFalse();
        assertThat(recovered.total()).isEqualTo(1);
        assertThat(recovered.catalogTotal()).isEqualTo(1);
        verify(rsdp, times(4)).listSharedCatalogForBrowse();
    }

    @Test
    void advancedResultsFlagUnavailableWithoutIncludingExpiredProducts() {
        seedLocal(1);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(links.hiddenRspuIds()).thenReturn(Set.of());
        when(rsdp.listFilterProductsForBrowse("full")).thenThrow(new BusinessException("目录暂不可用"));
        var request = new CatalogProductPageRequest();
        request.setLevels(List.of("B"));

        var page = service.page(1, 20, "", "", "", request, "");

        assertThat(page.sharedUnavailable()).isTrue();
        assertThat(page.total()).isZero();
        assertThat(page.catalogTotal()).isEqualTo(1);
        assertThat(page.rows()).isEmpty();
    }

    private static CatalogFacetsDto facetsDto(String code, long count) {
        return new CatalogFacetsDto(Map.of("levels", List.of(CatalogFacetsDto.Option.of(code, code, count))));
    }

    private void ageSharedSnapshot(long seconds) throws Exception {
        Object snapshot = ReflectionTestUtils.getField(service, "sharedSnapshot");
        Object rows = ReflectionTestUtils.getField(snapshot, "products");
        var ctor = snapshot.getClass().getDeclaredConstructor(long.class, List.class);
        ctor.setAccessible(true);
        ReflectionTestUtils.setField(service, "sharedSnapshot", ctor.newInstance(System.nanoTime() - TimeUnit.SECONDS.toNanos(seconds), rows));
    }

    private void seedLocal(int count) {
        OfficeUser user = new OfficeUser();
        user.setWorkspaceId("WORKSPACE");
        user.setRole("USER");
        when(users.currentUser()).thenReturn(user);
        when(local.counts(WORKSPACE_SCOPE, "", "", "")).thenReturn(new LocalCatalogReader.Counts(count, count));
        when(local.rows(eq("WORKSPACE"), eq(""), eq(""), eq(""), anyLong(), anyInt())).thenAnswer(call -> {
            long offset = call.getArgument(4);
            int size = call.getArgument(5);
            return IntStream.range((int) offset, (int) offset + size).mapToObj(index ->
                new CatalogItem("local-" + index, 1, "本地商品", "TB", "", "MODEL-" + index, null, null, false)).toList();
        });
        when(local.browseCounts(WORKSPACE_SCOPE, "", "", "")).thenReturn(new LocalCatalogReader.Counts(count, count));
        when(local.browseRows(eq(WORKSPACE_SCOPE), eq(""), eq(""), eq(""), anyLong(), anyInt())).thenAnswer(call -> {
            long offset = call.getArgument(4);
            int size = call.getArgument(5);
            return IntStream.range((int) offset, (int) offset + size).mapToObj(index ->
                new CatalogItem("local-" + index, 1, "本地商品", "TB", "", "MODEL-" + index, null, null, false)).toList();
        });
    }

    private ProductListItemDto sharedRow(int index) {
        ProductListItemDto row = new ProductListItemDto();
        row.setRspuId("shared-" + index);
        row.setCategoryPath(List.of("柜类"));
        row.setStatus("active");
        return row;
    }
}
