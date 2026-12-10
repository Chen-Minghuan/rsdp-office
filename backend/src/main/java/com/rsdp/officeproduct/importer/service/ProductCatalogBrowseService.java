package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.request.CatalogProductPageRequest;
import com.rsdp.officeproduct.importer.dto.response.CatalogFacetsDto;
import com.rsdp.officeproduct.importer.dto.response.CatalogProductPageDto;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogReader;
import com.rsdp.officeproduct.importer.office.product.LocalCatalogSearchService;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogLinks;
import com.rsdp.officeproduct.importer.office.service.SharedCatalogService;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import java.util.stream.Stream;

@Service
@RequiredArgsConstructor
public class ProductCatalogBrowseService {
    private static final String LOCAL_CATEGORY = "local:";
    private static final String SHARED_CATEGORY = "shared:";
    /** 商品库只展示在售公共商品；下架可用性校验仍由选品、组合和报价路径各自执行。 */
    private static final String SHARED_STATUS = "active";
    private final CurrentUserService users;
    private final SharedCatalogService visibility;
    private final LocalCatalogReader local;
    private final RsdpCatalogGateway rsdp;
    private final CatalogProductFilterService advancedFilters;
    private final CatalogSmartSearchService smartSearch;
    private final LocalCatalogSearchService localSearch;
    private final OfficeCatalogLinks links;
    private SharedSnapshot sharedSnapshot;

    public record Row(CatalogItem local, ProductListItemDto shared) {}
    public record Page(long total, long catalogTotal, long localTotal, boolean canManageLocal, boolean sharedUnavailable,
                       List<Row> rows) {}
    public record Facets(List<String> localCategories, List<String> sharedCategories, List<String> colors,
                         boolean sharedUnavailable, CatalogFacetsDto advanced) {}
    private record SharedWindow(long total, long catalogTotal, boolean unavailable,
                                List<ProductListItemDto> rows) {
        private static SharedWindow empty(boolean unavailable) {
            return new SharedWindow(0, 0, unavailable, List.of());
        }
    }
    private record SharedSnapshot(long expiresAt, List<ProductListItemDto> products) {}

    public Page page(int page, int size, String search, String category, String color,
                     CatalogProductPageRequest advanced, String searchId) {
        boolean smart = !searchId.isEmpty();
        boolean localSmart = searchId.startsWith(LocalCatalogSearchService.PREFIX);
        boolean advancedActive = advanced.hasAdvancedFilters();
        if (advancedActive) advanced.validate();
        if (page < 1 || size < 1 || size > 100 || search.length() > 120 || category.length() > 1000 || color.length() > 256
                || smart && (!searchId.matches("(?:local-)?[a-f0-9-]{36}") || !search.isBlank())
                || !(category.isEmpty() || category.startsWith(LOCAL_CATEGORY) || category.startsWith(SHARED_CATEGORY))) {
            throw new BusinessException("商品目录分页或筛选参数无效");
        }
        OfficeUser user = users.currentUser();
        if (localSmart) return localSearchPage(user, searchId, page, size, category, color, advancedActive);
        boolean publicVisible = visibility.canViewSharedCatalog(user);
        if (smart && !publicVisible) throw new AccessDeniedException("公共库已关闭，无法在公共库搜款");
        var scope = LocalCatalogReader.Scope.forUser(user);
        String keyword = search.strip();
        String localCategory = category.startsWith(LOCAL_CATEGORY) ? category.substring(LOCAL_CATEGORY.length()) : "";
        boolean matchLocal = !smart && !category.startsWith(SHARED_CATEGORY) && !advancedActive;
        LocalCatalogReader.Counts localCounts = !scope.canRead() ? new LocalCatalogReader.Counts(0, 0)
            : matchLocal ? local.browseCounts(scope, keyword, localCategory, color) : local.counts(scope, "", "", "");
        long localMatches = matchLocal ? localCounts.matching() : 0;
        long start = (page - 1L) * size;
        ProductFilter filter = advancedActive ? advanced.toFilter() : null;
        SharedWindow shared;
        if (smart) {
            shared = filteredSharedWindow(start, size, 0, "", category, color, filter, user, searchId, links.hiddenRspuIds());
        } else {
            shared = publicVisible ? sharedWindow(start, size, localMatches, keyword, category, color, filter)
                : SharedWindow.empty(false);
        }
        long total = localMatches + shared.total();
        long end = Math.min(start + size, total);
        long localStart = localBefore(Math.min(start, total), localMatches, shared.total());
        int localLimit = (int) (localBefore(end, localMatches, shared.total()) - localStart);
        List<CatalogItem> localRows = localLimit > 0
            ? local.browseRows(scope, keyword, localCategory, color, localStart, localLimit) : List.of();
        return new Page(total, localCounts.total() + shared.catalogTotal(), localCounts.total(),
            LocalProductService.canWrite(user), shared.unavailable(), merge(localRows, shared.rows(), start));
    }

    public List<String> suggestions(String search, String category, String color, int limit, boolean includeShared) {
        String keyword = search == null ? "" : search.strip();
        if (keyword.length() > 120 || !(category.isEmpty() || category.startsWith(LOCAL_CATEGORY)
            || category.startsWith(SHARED_CATEGORY))) return List.of();

        OfficeUser user = users.currentUser();
        var scope = LocalCatalogReader.Scope.forUser(user);
        int count = Math.clamp(limit, 1, 20);
        boolean localCategory = category.startsWith(LOCAL_CATEGORY);
        List<String> localLabels = scope.canRead() && !category.startsWith(SHARED_CATEGORY)
            ? local.suggestions(scope, keyword, localCategory ? category.substring(LOCAL_CATEGORY.length()) : "", color, count)
            : List.of();
        if (!includeShared) {
            // Older clients preselect the first suggestion on Enter.
            if (!localLabels.isEmpty() && CatalogKeyword.isStaffDeskQuery(keyword)) {
                return Stream.concat(Stream.of(keyword), localLabels.stream()).distinct().limit(count).toList();
            }
            return localLabels;
        }
        if (localCategory || keyword.isEmpty() || !visibility.canViewSharedCatalog(user)) return localLabels;

        String path = category.startsWith(SHARED_CATEGORY) ? category.substring(SHARED_CATEGORY.length()) : "";
        String term = keyword.toLowerCase(Locale.ROOT);
        List<String> sharedLabels;
        try {
            sharedLabels = sharedSuggestions(term, path, color, count);
        } catch (BusinessException | AccessDeniedException unavailable) {
            return localLabels;
        }
        if (sharedLabels.isEmpty()) return localLabels;

        // Interleave sources before the stable rank sort so equally relevant names from both fit in the dropdown.
        List<String> combined = new ArrayList<>(localLabels.size() + sharedLabels.size());
        for (int i = 0; i < Math.max(localLabels.size(), sharedLabels.size()); i++) {
            if (i < localLabels.size()) combined.add(localLabels.get(i));
            if (i < sharedLabels.size()) combined.add(sharedLabels.get(i));
        }
        return combined.stream().distinct().sorted(Comparator.comparingInt(label -> suggestionRank(label, term)))
            .limit(count).toList();
    }

    private List<String> sharedSuggestions(String term, String path, String color, int count) {
        Set<String> hidden = links.hiddenRspuIds();
        boolean aliases = CatalogKeyword.isStaffDeskQuery(term);
        return sharedProducts().stream()
            .filter(row -> visible(row, hidden) && SHARED_STATUS.equals(row.getStatus()))
            .filter(row -> matchesSharedFilters(row, path, color))
            .filter(CatalogKeyword.matches(term))
            .flatMap(row -> Stream.concat(
                Stream.of(row.getProductName()).filter(name -> name != null && !name.isBlank()
                    && (aliases || name.toLowerCase(Locale.ROOT).contains(term))),
                Stream.of(row.getRspuCode(), row.getExternalCode(), row.getRspuId())
                    .filter(code -> code != null && code.toLowerCase(Locale.ROOT).contains(term))))
            .distinct().sorted(Comparator.comparingInt(label -> suggestionRank(label, term))).limit(count).toList();
    }

    private static int suggestionRank(String label, String term) {
        String text = label.toLowerCase(Locale.ROOT);
        if (text.equals(term)) return 0;
        if (text.startsWith(term)) return 1;
        return text.contains(term) ? 2 : 3;
    }

    public CatalogSmartSearchService.Search startSearch(String description, MultipartFile image, String scope) {
        OfficeUser user = users.currentUser();
        if ("local".equals(scope)) return localSearch.start(user, description, image);
        if (!"shared".equals(scope)) throw new BusinessException("请选择商品库搜索范围");
        if (!visibility.canViewSharedCatalog(user)) {
            throw new AccessDeniedException("公共库已关闭，无法在公共库搜款");
        }
        return smartSearch.start(user, description, image);
    }

    private Page localSearchPage(OfficeUser user, String searchId, int page, int size, String category,
                                  String color, boolean advancedActive) {
        String localCategory = category.startsWith(LOCAL_CATEGORY) ? category.substring(LOCAL_CATEGORY.length()) : "";
        boolean eligible = !category.startsWith(SHARED_CATEGORY) && !advancedActive;
        List<CatalogItem> matches = localSearch.rank(user, searchId, localCategory, color, eligible);
        long localTotal = local.counts(LocalCatalogReader.Scope.forUser(user), "", "", "").total();
        int from = (int) Math.min((page - 1L) * size, matches.size());
        int to = Math.min(from + size, matches.size());
        return new Page(matches.size(), localTotal, localTotal, LocalProductService.canWrite(user), false,
            matches.subList(from, to).stream().map(row -> new Row(row, null)).toList());
    }

    public Facets facets(String search) {
        OfficeUser user = users.currentUser();
        var scope = LocalCatalogReader.Scope.forUser(user);
        List<String> localCategories = scope.canRead() ? local.categories(scope) : List.of();
        List<String> localColors = scope.canRead() ? local.colors(scope) : List.of();
        if (!visibility.canViewSharedCatalog(user)) {
            return new Facets(localCategories, List.of(), localColors, false, CatalogFacetsDto.empty());
        }

        try {
            var hidden = links.hiddenRspuIds();
            List<ProductListItemDto> shared = sharedProducts().stream()
                .filter(row -> visible(row, hidden) && SHARED_STATUS.equals(row.getStatus())).toList();
            List<String> sharedCategories = shared.stream().map(this::categoryPath)
                .filter(value -> !value.isEmpty()).distinct().toList();
            List<String> colors = Stream.concat(localColors.stream(), shared.stream()
                .map(ProductListItemDto::getColorPrimaryName).filter(Objects::nonNull).map(String::strip))
                .filter(value -> !value.isEmpty()).distinct().toList();
            CatalogProductPageRequest scoped = new CatalogProductPageRequest();
            scoped.setSearch(search == null ? "" : search);
            scoped.setStatus(SHARED_STATUS);
            return new Facets(localCategories, sharedCategories, colors, false,
                hidden.isEmpty() ? advancedFilters.facets("full", scoped, false)
                    : advancedFilters.facets("full", scoped, false, hidden));
        } catch (BusinessException | AccessDeniedException error) {
            return new Facets(localCategories, List.of(), localColors, true, CatalogFacetsDto.empty());
        }
    }

    private SharedWindow sharedWindow(long start, int size, long localMatches, String search,
                                      String category, String color, ProductFilter filter) {
        try {
            var hidden = links.hiddenRspuIds();
            if (CatalogKeyword.isStaffDeskQuery(search) || !hidden.isEmpty() || filter != null || !category.isEmpty() || !color.isEmpty()) {
                return filteredSharedWindow(start, size, localMatches, search, category, color, filter, null, "", hidden);
            }

            // Start with the likely downstream page. If the requested window crosses its boundary, read one more page.
            long estimatedStart = start - Math.min(localMatches, (start + 1) / 2);
            CatalogProductPageDto seed = rsdp.pageProducts("full", (int) (estimatedStart / size) + 1, size, search, SHARED_STATUS, null);
            long end = Math.min(start + size, localMatches + seed.total());
            long sharedStart = sharedBefore(Math.min(start, end), localMatches, seed.total());
            long sharedEnd = sharedBefore(end, localMatches, seed.total());
            List<ProductListItemDto> rows = new ArrayList<>();
            for (long offset = sharedStart; offset < sharedEnd;) {
                int sourcePage = (int) (offset / size) + 1;
                List<ProductListItemDto> pageRows = sourcePage == seed.page() ? seed.rows()
                    : rsdp.pageProducts("full", sourcePage, size, search, SHARED_STATUS, null).rows();
                int from = (int) (offset % size);
                int to = Math.min(pageRows.size(), from + (int) (sharedEnd - offset));
                if (to <= from) break;
                rows.addAll(pageRows.subList(from, to));
                offset += to - from;
                if (to < size) break;
            }
            return new SharedWindow(seed.total(), seed.activeTotal(), false, rows);
        } catch (BusinessException | AccessDeniedException error) {
            return SharedWindow.empty(true);
        }
    }

    private SharedWindow filteredSharedWindow(long start, int size, long localMatches, String search,
                                              String category, String color, ProductFilter filter,
                                              OfficeUser user, String searchId, Set<String> hidden) {
        List<CatalogFilterProduct> snapshot = filter == null ? List.of() : rsdp.listFilterProducts("full", false).stream()
            .filter(row -> visible(row.summary(), hidden) && SHARED_STATUS.equals(row.summary().getStatus())).toList();
        List<ProductListItemDto> all = filter == null ? sharedProducts().stream()
            .filter(row -> visible(row, hidden) && SHARED_STATUS.equals(row.getStatus())).toList()
            : snapshot.stream().map(CatalogFilterProduct::summary).toList();
        var eligible = filter == null ? all.stream() : snapshot.stream()
            .filter(row -> ProductFilterSupport.attributes(toSource(row)).matches(filter))
            .map(CatalogFilterProduct::summary);
        String sharedCategory = category.startsWith(SHARED_CATEGORY) ? category.substring(SHARED_CATEGORY.length()) : "";
        List<ProductListItemDto> matches = category.startsWith(LOCAL_CATEGORY) ? List.of() : eligible
            .filter(row -> matchesSharedFilters(row, sharedCategory, color))
            .filter(CatalogKeyword.matches(search))
            .toList();
        if (!searchId.isEmpty()) matches = smartSearch.rank(user, searchId, matches);
        long end = Math.min(start + size, localMatches + matches.size());
        int from = (int) sharedBefore(Math.min(start, end), localMatches, matches.size());
        int to = (int) sharedBefore(end, localMatches, matches.size());
        return new SharedWindow(matches.size(), all.size(), false, matches.subList(from, to));
    }

    private boolean matchesSharedFilters(ProductListItemDto row, String path, String color) {
        return (path.isEmpty() || path.equals(categoryPath(row)))
            && (color.isEmpty() || row.getColorPrimaryName() != null && color.equals(row.getColorPrimaryName().strip()));
    }

    private boolean visible(ProductListItemDto row, Set<String> hidden) {
        return row.getRspuId() == null || !hidden.contains(row.getRspuId());
    }

    private synchronized List<ProductListItemDto> sharedProducts() {
        long now = System.nanoTime();
        if (sharedSnapshot == null || now - sharedSnapshot.expiresAt() >= 0) {
            List<ProductListItemDto> products = List.copyOf(rsdp.listSharedCatalogForBrowse());
            sharedSnapshot = new SharedSnapshot(System.nanoTime() + TimeUnit.SECONDS.toNanos(30), products);
        }
        return sharedSnapshot.products();
    }

    private ProductFilterSupport.Source toSource(CatalogFilterProduct row) {
        var summary = row.summary();
        return new ProductFilterSupport.Source(summary.getProductLevel(), summary.getProductName(),
            summary.getColorPrimaryName(), row.description(),
            row.variants().stream()
                .map(variant -> new ProductFilterSupport.Source.Variant(variant.getMaterialText(), variant.getWidthMm()))
                .toList());
    }

    private String categoryPath(ProductListItemDto row) {
        List<String> path = row.getCategoryPath();
        return path == null ? "" : String.join(" / ", path.stream().map(String::strip).filter(value -> !value.isEmpty()).toList());
    }

    /** The two feeds alternate until one runs out; after that, the rest of the larger feed follows. */
    private long localBefore(long index, long localCount, long sharedCount) {
        long paired = Math.min(localCount, sharedCount);
        if (index <= paired * 2) return (index + 1) / 2;
        return paired + Math.min(index - paired * 2, localCount - paired);
    }

    private long sharedBefore(long index, long localCount, long sharedCount) {
        return index - localBefore(index, localCount, sharedCount);
    }

    private List<Row> merge(List<CatalogItem> localRows, List<ProductListItemDto> sharedRows, long start) {
        List<Row> rows = new ArrayList<>(localRows.size() + sharedRows.size());
        var local = localRows.iterator();
        var shared = sharedRows.iterator();
        boolean localTurn = start % 2 == 0;
        while (local.hasNext() || shared.hasNext()) {
            if (local.hasNext() && (localTurn || !shared.hasNext())) rows.add(new Row(local.next(), null));
            else rows.add(new Row(null, shared.next()));
            localTurn = !localTurn;
        }
        return rows;
    }
}
