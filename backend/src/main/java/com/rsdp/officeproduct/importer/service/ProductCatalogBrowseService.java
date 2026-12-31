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
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CompletionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;

@Service
@Slf4j
@RequiredArgsConstructor
public class ProductCatalogBrowseService {
    private static final String LOCAL_CATEGORY = "local:";
    private static final String SHARED_CATEGORY = "shared:";
    /** 商品库只展示在售公共商品；下架可用性校验仍由选品、组合和报价路径各自执行。 */
    private static final String SHARED_STATUS = "active";
    /** 上游主库目录分页大小保守封顶 100，避免用户 pageSize（最大 500）透传给上游触发拒绝；本地窗口仍按用户 size 拼接。 */
    private static final int UPSTREAM_PAGE_SIZE = 100;
    private static final long SHARED_PRODUCTS_TTL_NANOS = Duration.ofSeconds(30).toNanos();
    /** 本地分类/颜色来自本地库，facets 缓存用短 TTL 保证本地改动在 20 秒内可见。 */
    private static final long FACETS_CACHE_TTL_SECONDS = 20;
    private static final int MAX_FACETS_CACHE_ENTRIES = 128;
    private final CurrentUserService users;
    private final SharedCatalogService visibility;
    private final LocalCatalogReader local;
    private final RsdpCatalogGateway rsdp;
    private final CatalogProductFilterService advancedFilters;
    private final CatalogSmartSearchService smartSearch;
    private final LocalCatalogSearchService localSearch;
    private final OfficeCatalogLinks links;
    private volatile SharedSnapshot sharedSnapshot;
    private final AtomicReference<CompletableFuture<SharedSnapshot>> sharedProductsRefresh = new AtomicReference<>();
    private final RenderInputCache<FacetsCacheKey, Facets> facetsCache =
        new RenderInputCache<>(Duration.ofSeconds(FACETS_CACHE_TTL_SECONDS), MAX_FACETS_CACHE_ENTRIES, ignored -> 1);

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
    private record SharedSnapshot(long fetchedAt, List<ProductListItemDto> products) {
        long age() { return System.nanoTime() - fetchedAt; }
    }
    private record FacetsCacheKey(String userId, LocalCatalogReader.Scope scope, boolean publicVisible,
                                  String search, Set<String> hidden, long sharedVersion, long filterSnapshotVersion) {}

    public Page page(int page, int size, String search, String category, String color,
                     CatalogProductPageRequest advanced, String searchId) {
        boolean smart = !searchId.isEmpty();
        boolean localSmart = searchId.startsWith(LocalCatalogSearchService.PREFIX);
        boolean advancedActive = advanced.hasAdvancedFilters();
        if (advancedActive) advanced.validate();
        if (page < 1 || size < 1 || size > 500 || search.length() > 120 || category.length() > 1000 || color.length() > 256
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
            LocalProductService.canWrite(user, users), shared.unavailable(), merge(localRows, shared.rows(), start));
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
            if (!localLabels.isEmpty() && CatalogKeyword.hasAliases(keyword)) {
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
        boolean aliases = CatalogKeyword.hasAliases(term);
        return sharedProducts(false).stream()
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
        return new Page(matches.size(), localTotal, localTotal, LocalProductService.canWrite(user, users), false,
            matches.subList(from, to).stream().map(row -> new Row(row, null)).toList());
    }

    public Facets facets(String search) {
        long started = System.nanoTime();
        OfficeUser user = users.currentUser();
        var scope = LocalCatalogReader.Scope.forUser(user);
        boolean publicVisible = visibility.canViewSharedCatalog(user);
        if (!publicVisible) {
            var result = new Facets(localCategories(scope), List.of(), facetColors(scope, Stream.empty()), false, CatalogFacetsDto.empty());
            logFacetsTiming(started, false, result);
            return result;
        }

        try {
            List<ProductListItemDto> sharedAll = sharedProducts(true);
            var hidden = Set.copyOf(links.hiddenRspuIds());
            String keyword = search == null ? "" : search;
            SharedSnapshot current = sharedSnapshot;
            var key = new FacetsCacheKey(user.getUserId(), scope, true, keyword, hidden,
                current == null ? 0L : current.fetchedAt(), rsdp.filterSnapshotFetchedAt("full"));
            Facets cached = facetsCache.get(key);
            if (cached != null) {
                logFacetsTiming(started, true, cached);
                return cached;
            }

            List<String> localCategories = localCategories(scope);
            List<ProductListItemDto> shared = sharedAll.stream()
                .filter(row -> visible(row, hidden) && SHARED_STATUS.equals(row.getStatus())).toList();
            List<String> sharedCategories = shared.stream().map(this::categoryPath)
                .filter(value -> !value.isEmpty()).distinct().toList();
            List<String> colors = facetColors(scope, shared.stream().map(ProductListItemDto::getColorPrimaryName));
            CatalogProductPageRequest scoped = new CatalogProductPageRequest();
            scoped.setSearch(keyword);
            scoped.setStatus(SHARED_STATUS);
            var result = new Facets(localCategories, sharedCategories, colors, false,
                hidden.isEmpty() ? advancedFilters.facets("full", scoped, false)
                    : advancedFilters.facets("full", scoped, false, hidden));
            // 只缓存公共库正常返回的结果；降级结果直接抛出/返回不落地缓存，恢复后下一次请求即可拿到新数据。
            facetsCache.put(key, result);
            logFacetsTiming(started, false, result);
            return result;
        } catch (BusinessException | AccessDeniedException error) {
            // 公共库不可用的错误态不写入缓存，避免恢复后仍读到 sharedUnavailable=true。
            var unavailable = new Facets(localCategories(scope), List.of(), facetColors(scope, Stream.empty()), true, CatalogFacetsDto.empty());
            logFacetsTiming(started, false, unavailable);
            return unavailable;
        }
    }

    private List<String> localCategories(LocalCatalogReader.Scope scope) {
        return scope.canRead() ? local.categories(scope) : List.of();
    }

    private List<String> facetColors(LocalCatalogReader.Scope scope, Stream<String> sharedColors) {
        Stream<String> localColors = scope.canRead() ? local.colors(scope).stream() : Stream.empty();
        return CatalogColorWords.expand(Stream.concat(localColors, sharedColors).toList());
    }

    private void logFacetsTiming(long started, boolean cacheHit, Facets result) {
        log.info("商品库 facets 计算完成: cacheHit={}, sharedUnavailable={}, 耗时={}ms",
            cacheHit, result.sharedUnavailable(), TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started));
    }

    private SharedWindow sharedWindow(long start, int size, long localMatches, String search,
                                      String category, String color, ProductFilter filter) {
        try {
            var hidden = links.hiddenRspuIds();
            if (CatalogKeyword.hasAliases(search) || !hidden.isEmpty() || filter != null || !category.isEmpty() || !color.isEmpty()) {
                return filteredSharedWindow(start, size, localMatches, search, category, color, filter, null, "", hidden);
            }

            // 按上游页大小（<=100）拉取，再切出本地合并窗口对应的 [sharedStart, sharedEnd)；跨上游页边界时循环补齐。
            long estimatedStart = start - Math.min(localMatches, (start + 1) / 2);
            CatalogProductPageDto seed = rsdp.pageProducts("full",
                (int) (estimatedStart / UPSTREAM_PAGE_SIZE) + 1, UPSTREAM_PAGE_SIZE, search, SHARED_STATUS, null);
            long end = Math.min(start + size, localMatches + seed.total());
            long sharedStart = sharedBefore(Math.min(start, end), localMatches, seed.total());
            long sharedEnd = sharedBefore(end, localMatches, seed.total());
            List<ProductListItemDto> rows = new ArrayList<>();
            for (long offset = sharedStart; offset < sharedEnd;) {
                int sourcePage = (int) (offset / UPSTREAM_PAGE_SIZE) + 1;
                List<ProductListItemDto> pageRows = sourcePage == seed.page() ? seed.rows()
                    : rsdp.pageProducts("full", sourcePage, UPSTREAM_PAGE_SIZE, search, SHARED_STATUS, null).rows();
                int from = (int) (offset % UPSTREAM_PAGE_SIZE);
                int to = Math.min(pageRows.size(), from + (int) (sharedEnd - offset));
                if (to <= from) break;
                rows.addAll(pageRows.subList(from, to));
                offset += to - from;
                if (to < UPSTREAM_PAGE_SIZE) break;
            }
            return new SharedWindow(seed.total(), seed.activeTotal(), false, rows);
        } catch (BusinessException | AccessDeniedException error) {
            return SharedWindow.empty(true);
        }
    }

    private SharedWindow filteredSharedWindow(long start, int size, long localMatches, String search,
                                              String category, String color, ProductFilter filter,
                                              OfficeUser user, String searchId, Set<String> hidden) {
        List<CatalogFilterProduct> snapshot;
        List<ProductListItemDto> all;
        try {
            snapshot = filter == null ? List.of() : rsdp.listFilterProductsForBrowse("full").stream()
                .filter(row -> visible(row.summary(), hidden) && SHARED_STATUS.equals(row.summary().getStatus())).toList();
            all = filter == null ? sharedProducts(false).stream()
                .filter(row -> visible(row, hidden) && SHARED_STATUS.equals(row.getStatus())).toList()
                : snapshot.stream().map(CatalogFilterProduct::summary).toList();
        } catch (BusinessException | AccessDeniedException error) {
            return SharedWindow.empty(true);
        }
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
        // 颜色按拆词匹配：复合写法（如「胡桃色 黑色」）的商品，选其中任意一个颜色词都命中。
        return (path.isEmpty() || path.equals(categoryPath(row)))
            && (color.isEmpty() || CatalogColorWords.matches(row.getColorPrimaryName(), color));
    }

    private boolean visible(ProductListItemDto row, Set<String> hidden) {
        return row.getRspuId() == null || !hidden.contains(row.getRspuId());
    }

    private List<ProductListItemDto> sharedProducts(boolean forFacets) {
        SharedSnapshot cached = sharedSnapshot;
        long maxAge = RsdpCatalogGateway.BROWSE_SNAPSHOT_MAX_AGE.toNanos();
        if (cached != null) {
            long age = cached.age();
            if (age < SHARED_PRODUCTS_TTL_NANOS) return cached.products();
            if (forFacets || age < maxAge) {
                requestSharedProductsRefresh(true);
                return cached.products();
            }
        }
        try {
            var refreshed = requestSharedProductsRefresh(false).join();
            if (!forFacets && refreshed.age() >= maxAge) throw new BusinessException("公共库暂时无法加载");
            return refreshed.products();
        } catch (CompletionException failure) {
            if (failure.getCause() instanceof RuntimeException cause) throw cause;
            if (failure.getCause() instanceof Error cause) throw cause;
            throw failure;
        }
    }

    private CompletableFuture<SharedSnapshot> requestSharedProductsRefresh(boolean background) {
        var refresh = new CompletableFuture<SharedSnapshot>();
        var active = sharedProductsRefresh.compareAndExchange(null, refresh);
        if (active != null) return active;
        Runnable rebuild = () -> {
            try {
                var cached = sharedSnapshot;
                refresh.complete(cached != null && cached.age() < SHARED_PRODUCTS_TTL_NANOS ? cached : loadSharedProducts());
            } catch (RuntimeException | Error failure) {
                refresh.completeExceptionally(failure);
                if (background) log.warn("公共商品浏览快照后台刷新失败: 原因={}", failure.toString());
            } finally {
                sharedProductsRefresh.set(null);
            }
        };
        if (background) Thread.startVirtualThread(rebuild);
        else rebuild.run();
        return refresh;
    }

    private SharedSnapshot loadSharedProducts() {
        long started = System.nanoTime();
        List<ProductListItemDto> products = List.copyOf(rsdp.listSharedCatalogForBrowse());
        long finished = System.nanoTime();
        var snapshot = new SharedSnapshot(started, products);
        sharedSnapshot = snapshot;
        log.info("公共商品浏览快照加载完成: 商品数={}, 耗时={}ms",
            products.size(), TimeUnit.NANOSECONDS.toMillis(finished - started));
        return snapshot;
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
