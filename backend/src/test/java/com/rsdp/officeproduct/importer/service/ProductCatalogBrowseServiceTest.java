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

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.stream.IntStream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class ProductCatalogBrowseServiceTest {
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
    @CsvSource({"23, 57, 10", "57, 23, 10", "1, 24, 5", "24, 1, 5", "0, 22, 10", "22, 0, 10", "3, 3, 1"})
    void readsConsecutiveMixedPagesWithoutMissingOrRepeatingRows(int localCount, int sharedCount, int size) {
        seedLocal(localCount);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(rsdp.pageProducts(eq("full"), anyInt(), eq(size), eq(""), eq("active"), isNull())).thenAnswer(call -> {
            int page = call.getArgument(1);
            int from = Math.min(sharedCount, (page - 1) * size);
            List<ProductListItemDto> rows = IntStream.range(from, Math.min(sharedCount, from + size))
                .mapToObj(this::sharedRow).toList();
            return new CatalogProductPageDto(sharedCount, sharedCount, sharedCount, page, size, rows,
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
    void plainCatalogCountsOnlyActiveProductsAcrossKeywordSearches() {
        seedLocal(0);
        when(local.counts("WORKSPACE", "会议", "", "")).thenReturn(new LocalCatalogReader.Counts(0, 0));
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        var first = sharedRow(0);
        var second = sharedRow(1);
        when(rsdp.pageProducts("full", 1, 20, "", "active", null)).thenReturn(
            new CatalogProductPageDto(2, 3, 2, 1, 20, List.of(first, second), CatalogFacetsDto.empty()));
        when(rsdp.pageProducts("full", 1, 20, "会议", "active", null)).thenReturn(
            new CatalogProductPageDto(1, 3, 2, 1, 20, List.of(first), CatalogFacetsDto.empty()));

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
        when(local.categories("WORKSPACE")).thenReturn(List.of("TB"));
        when(local.colors("WORKSPACE")).thenReturn(List.of("胡桃色"));

        var page = service.page(1, 20, "", "", "", new CatalogProductPageRequest(), "");
        assertThat(page.rows()).extracting(row -> row.local().id()).containsExactly("local-0", "local-1");
        assertThat(page.catalogTotal()).isEqualTo(2);
        assertThat(service.facets("").localCategories()).containsExactly("TB");
        assertThat(service.facets("").sharedCategories()).isEmpty();
        verifyNoInteractions(rsdp);
    }

    @Test
    void anUnavailablePublicCatalogStillReturnsPrivateRowsWithAStatusFlag() {
        seedLocal(2);
        when(visibility.canViewSharedCatalog(any())).thenReturn(true);
        when(rsdp.pageProducts("full", 1, 20, "", "active", null)).thenThrow(new BusinessException("目录暂不可用"));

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
        when(rsdp.listFilterProducts("full", false))
            .thenReturn(List.of(new CatalogFilterProduct(summary, "钢脚", List.of(variant))));
        var advanced = new CatalogProductPageRequest();
        advanced.setWidthRanges(List.of("R1200_1600"));

        var page = service.page(1, 20, "", "", "", advanced, "");
        assertThat(page.total()).isEqualTo(1);
        assertThat(page.rows()).extracting(row -> row.shared().getRspuId()).containsExactly("shared-0");
        verify(local, never()).rows(any(), any(), any(), any(), anyLong(), anyInt());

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
        when(rsdp.listFilterProducts("full", false)).thenReturn(List.of(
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
        when(rsdp.listFilterProducts("full", false)).thenReturn(List.of(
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

    private void seedLocal(int count) {
        OfficeUser user = new OfficeUser();
        user.setWorkspaceId("WORKSPACE");
        user.setRole("USER");
        when(users.currentUser()).thenReturn(user);
        when(local.counts("WORKSPACE", "", "", "")).thenReturn(new LocalCatalogReader.Counts(count, count));
        when(local.rows(eq("WORKSPACE"), eq(""), eq(""), eq(""), anyLong(), anyInt())).thenAnswer(call -> {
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
