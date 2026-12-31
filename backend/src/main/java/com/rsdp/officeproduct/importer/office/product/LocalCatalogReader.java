package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import com.rsdp.officeproduct.importer.service.CatalogColorWords;
import com.rsdp.officeproduct.importer.service.CatalogKeyword;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.math.BigDecimal;
import java.sql.Types;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;

@Repository
@RequiredArgsConstructor
public class LocalCatalogReader {
    /** 颜色 IN 列表的占位值，不可能出现在真实颜色文本里。 */
    private static final String NO_COLOR_MATCH = "__NO_COLOR_MATCH__";
    private static final String SELECT_VARIANTS = """
        select p.product_id, p.category_code, p.name, v.variant_id, v.display_name, v.width_mm, v.depth_mm,
               v.height_mm, v.size_text, v.color_text, v.material_text, v.reference_price,
               (select i.image_id from office_product_image i where i.workspace_id = p.workspace_id
                 and i.product_id = p.product_id and i.position is not null
                 and (i.variant_id is null or i.variant_id = v.variant_id)
                 order by case when i.variant_id = v.variant_id then 0 else 1 end, i.position, i.image_id limit 1) as image_id
        from office_product_variant v join office_product p using (workspace_id, product_id)
        where
        """ + LocalProductVisibility.predicate("p.workspace_id") + " and v.active and p.shelf_status = 'on'";
    private static final String CATALOG_COLUMNS = """
        p.product_id, p.revision, p.name, p.category_code, p.factory_code, p.factory_model, p.shelf_status, p.product_level,
            (select i.image_id from office_product_image i
             where i.workspace_id = p.workspace_id and i.product_id = p.product_id and i.position is not null
             order by i.position, i.image_id limit 1) as primary_image_id,
            prices.min_reference_price, prices.multiple_variants
        """;
    private static final String CATALOG_FROM = """
        from office_product p cross join lateral (
            select min(v.reference_price) as min_reference_price, count(*) > 1 as multiple_variants
            from office_product_variant v
            where v.workspace_id = p.workspace_id and v.product_id = p.product_id and v.active
        ) prices where
        """ + LocalProductVisibility.predicate("p.workspace_id");
    private static final String CATALOG_ROWS = "select " + CATALOG_COLUMNS + CATALOG_FROM;
    private static final RowMapper<CatalogItem> CATALOG_ITEM = (r, i) ->
        new CatalogItem(r.getString("product_id"), r.getInt("revision"), r.getString("name"),
            r.getString("category_code"), r.getString("factory_code"), r.getString("factory_model"),
            r.getString("primary_image_id"), r.getBigDecimal("min_reference_price"), r.getBoolean("multiple_variants"),
            r.getString("shelf_status"), r.getString("product_level"));
    private static final String MATCH = """
        (:search = '' or strpos(lower(p.name), lower(:search)) > 0
                      or strpos(lower(p.factory_model), lower(:search)) > 0)
        and (:category = '' or p.category_code = :category)
        and (:color = '' or exists (
            select 1 from office_product_variant v where v.workspace_id = p.workspace_id
                and v.product_id = p.product_id and v.active and btrim(v.color_text) in (:colors)))
        """;
    // 普通商品库搜索：编码/型号/分类精确与前缀优先，名称/型号保留连续包含。
    // 短名一两个错字会把 trigram 相似度压到 0.1~0.25，因此按词长放宽阈值：
    // 2-3 字 0.3，4-6 字 0.1；7 字以上保持 0.3，并保留可索引的 % 判定。
    // 扩展对象固定位于 public，查询显式限定，避免独立 schema 连接的 search_path 不含 public 时失效。
    private static final String BROWSE_MATCH = """
        (:search = '' or office_local_search_normalize(p.factory_code) = office_local_search_normalize(:search)
                      or office_local_search_normalize(p.factory_model) = office_local_search_normalize(:search)
                      or office_local_search_normalize(p.name) = office_local_search_normalize(:search)
                      or office_local_search_normalize(p.category_code) = office_local_search_normalize(:search)
                      or starts_with(office_local_search_normalize(p.factory_code), office_local_search_normalize(:search))
                      or starts_with(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search))
                      or starts_with(office_local_search_normalize(p.name), office_local_search_normalize(:search))
                      or starts_with(office_local_search_normalize(p.category_code), office_local_search_normalize(:search))
                      or strpos(office_local_search_normalize(p.name), office_local_search_normalize(:search)) > 0
                      or strpos(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search)) > 0
                      or office_local_search_normalize(p.name) ~ :aliasPattern
                      or office_local_search_normalize(p.category_code) ~ :aliasPattern
                      or (:aliasPattern is null and length(office_local_search_normalize(:search)) between 2 and 6
                          and greatest(public.similarity(office_local_search_normalize(p.name), office_local_search_normalize(:search)),
                                       public.similarity(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search)))
                              >= case when length(office_local_search_normalize(:search)) <= 3 then 0.3 else 0.1 end)
                      or (:aliasPattern is null and length(office_local_search_normalize(:search)) >= 7
                          and (office_local_search_normalize(p.name) operator(public.%) office_local_search_normalize(:search)
                               or office_local_search_normalize(p.factory_model) operator(public.%) office_local_search_normalize(:search))
                          and (public.similarity(office_local_search_normalize(p.name), office_local_search_normalize(:search)) >= 0.3
                               or public.similarity(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search)) >= 0.3)))
        and (:category = '' or p.category_code = :category)
        and (:color = '' or exists (
            select 1 from office_product_variant v where v.workspace_id = p.workspace_id
                and v.product_id = p.product_id and v.active and btrim(v.color_text) in (:colors)))
        """;
    private static final String BROWSE_MATCH_TIER = """
        case when office_local_search_normalize(p.factory_code) = office_local_search_normalize(:search)
                  or office_local_search_normalize(p.factory_model) = office_local_search_normalize(:search)
                  or office_local_search_normalize(p.category_code) = office_local_search_normalize(:search) then 50
             when office_local_search_normalize(p.name) = office_local_search_normalize(:search) then 45
             when starts_with(office_local_search_normalize(p.factory_code), office_local_search_normalize(:search))
                  or starts_with(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search))
                  or starts_with(office_local_search_normalize(p.name), office_local_search_normalize(:search))
                  or starts_with(office_local_search_normalize(p.category_code), office_local_search_normalize(:search)) then 40
             when strpos(office_local_search_normalize(p.name), office_local_search_normalize(:search)) > 0
                  or strpos(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search)) > 0 then 30
             when :aliasPattern is not null then 25
             else 20 end
        """;
    private static final String BROWSE_SIMILARITY = """
        greatest(public.similarity(office_local_search_normalize(p.name), office_local_search_normalize(:search)),
                 public.similarity(office_local_search_normalize(p.factory_model), office_local_search_normalize(:search)))
        """;
    private static final String KEYWORD_RANK = """
        case when :text = '' then 0
             when lower(p.name) = lower(:text) or lower(p.factory_model) = lower(:text) then 2
             when strpos(lower(p.name), lower(:text)) > 0 or strpos(lower(p.factory_model), lower(:text)) > 0 then 1
             else 0 end
        """;
    private static final String IMAGE_DISTANCE = """
        (select min(e.embedding <=> cast(:vector as vector))
         from office_product_image i join office_product_image_embedding e on e.image_id = i.image_id
         where i.workspace_id = p.workspace_id and i.product_id = p.product_id
           and i.position is not null and e.profile = :profile and e.embedding is not null)
        """;
    private final NamedParameterJdbcTemplate jdbc;

    public record Counts(long total, long matching) {}
    public record ShelfCounts(long on, long off) {}
    public record Scope(String workspaceId, boolean allWorkspaces, boolean sharedDealers) {
        public Scope(String workspaceId, boolean allWorkspaces) {
            this(workspaceId, allWorkspaces, false);
        }

        public static Scope forUser(OfficeUser user) {
            return user == null ? workspace(null) : new Scope(user.getWorkspaceId(),
                Boolean.TRUE.equals(user.getIsSystemAdmin()), !Boolean.TRUE.equals(user.getIsSystemAdmin()));
        }

        static Scope workspace(String id) {
            return new Scope(id, false);
        }

        public static Scope catalog(String id) {
            return new Scope(id, false, true);
        }

        public boolean canRead() {
            return allWorkspaces || (workspaceId != null && !workspaceId.isBlank());
        }

        MapSqlParameterSource parameters() {
            return new MapSqlParameterSource().addValue("workspace", workspaceId, Types.VARCHAR)
                .addValue("allWorkspaces", allWorkspaces).addValue("sharedDealers", sharedDealers);
        }
    }
    record SelectionVariant(String categoryCode, OfficeProductDto product) {}

    /** 成本只用于项目计价。普通目录与商品规格 DTO 不携带本查询的结果。 */
    Map<String, BigDecimal> factoryPrices(Scope scope, Collection<String> variantIds) {
        if (!scope.canRead() || variantIds.isEmpty()) return Map.of();
        var prices = new HashMap<String, BigDecimal>();
        jdbc.query("""
            select v.variant_id, v.factory_price
            from office_product_variant v join office_product p using (workspace_id, product_id)
            where v.active and p.shelf_status = 'on' and v.factory_price > 0 and v.variant_id in (:variants)
              and
            """ + LocalProductVisibility.predicate("p.workspace_id"),
            scope.parameters().addValue("variants", variantIds),
            row -> { prices.put(LocalProductReference.reference(row.getString(1)), row.getBigDecimal(2)); });
        return prices;
    }

    List<SelectionVariant> activeVariants(String workspace, String productId, Collection<String> variantIds) {
        return activeVariants(Scope.workspace(workspace), productId, variantIds);
    }

    List<SelectionVariant> activeVariants(Scope scope, String productId, Collection<String> variantIds) {
        if (variantIds != null && variantIds.isEmpty()) return List.of();
        var parameters = scope.parameters();
        String sql = SELECT_VARIANTS;
        if (productId != null) {
            sql += " and p.product_id = :product";
            parameters.addValue("product", productId);
        }
        if (variantIds != null) {
            sql += " and v.variant_id in (:variants)";
            parameters.addValue("variants", variantIds);
        }
        return jdbc.query(sql + " order by p.product_id, v.position, v.variant_id", parameters, (row, index) -> {
            var product = new OfficeProductDto();
            product.setId(LocalProductReference.reference(row.getString("variant_id")));
            product.setRspuId(LocalProductReference.reference(row.getString("product_id")));
            product.setVariantId(row.getString("variant_id"));
            product.setName(row.getString("name"));
            product.setVariantName(row.getString("display_name"));
            product.setKind("other");
            product.setUses(List.of("OTHER"));
            product.setWidthMm(row.getBigDecimal("width_mm"));
            product.setDepthMm(row.getBigDecimal("depth_mm"));
            product.setHeightMm(row.getBigDecimal("height_mm"));
            product.setWidthCm(product.getWidthMm().movePointLeft(1).intValue());
            product.setDepthCm(product.getDepthMm().movePointLeft(1).intValue());
            product.setColorPrimaryName(row.getString("color_text"));
            product.setDesc(row.getString("material_text"));
            product.setPrice(row.getBigDecimal("reference_price"));
            product.setVariant(String.join(" · ", Stream.of(product.getVariantName(), row.getString("size_text"),
                product.getColorPrimaryName(), product.getDesc()).filter(value -> value != null && !value.isBlank()).toList()));
            String imageId = row.getString("image_id");
            if (imageId != null) product.setImageUrl(LocalProductReference.imagePath(imageId));
            return new SelectionVariant(row.getString("category_code"), product);
        });
    }

    public Counts counts(Scope scope, String search, String category, String color) {
        return jdbc.queryForObject("select count(*), count(*) filter (where " + MATCH + ")"
                + " from office_product p where " + LocalProductVisibility.predicate("p.workspace_id") + " and p.shelf_status = 'on'",
            parameters(scope, search, category, color), (r, i) -> new Counts(r.getLong(1), r.getLong(2)));
    }

    public List<CatalogItem> rows(String workspace, String search, String category, String color, long offset, int limit) {
        return rows(Scope.workspace(workspace), search, category, color, offset, limit);
    }

    public List<CatalogItem> rows(String workspace, String search, String category, String color, String shelf,
                                  long offset, int limit) {
        return rows(Scope.workspace(workspace), search, category, color, shelf, offset, limit);
    }

    List<CatalogItem> rows(Scope scope, String search, String category, String color, long offset, int limit) {
        return rows(scope, search, category, color, LocalProductModels.SHELF_ON, offset, limit);
    }

    List<CatalogItem> rows(Scope scope, String search, String category, String color, String shelf,
                           long offset, int limit) {
        return jdbc.query(CATALOG_ROWS + " and " + BROWSE_MATCH + shelfFilter(shelf)
                + " order by p.updated_at desc, p.product_id limit :limit offset :offset",
            parameters(scope, search, category, color).addValue("shelf", shelf)
                .addValue("offset", offset).addValue("limit", limit),
            CATALOG_ITEM);
    }

    Counts browseCounts(String workspace, String search, String category, String color) {
        return browseCounts(Scope.workspace(workspace), search, category, color);
    }

    public Counts browseCounts(Scope scope, String search, String category, String color) {
        return jdbc.queryForObject("select count(*), count(*) filter (where " + BROWSE_MATCH + ")"
                + " from office_product p where " + LocalProductVisibility.predicate("p.workspace_id") + " and p.shelf_status = 'on'",
            parameters(scope, search, category, color), (r, i) -> new Counts(r.getLong(1), r.getLong(2)));
    }

    List<CatalogItem> browseRows(String workspace, String search, String category, String color, long offset, int limit) {
        return browseRows(Scope.workspace(workspace), search, category, color, offset, limit);
    }

    public List<CatalogItem> browseRows(Scope scope, String search, String category, String color, long offset, int limit) {
        String sql = "with ranked as materialized (select " + CATALOG_COLUMNS + ", p.updated_at, "
            + BROWSE_MATCH_TIER + " as match_tier, " + BROWSE_SIMILARITY + " as similarity_score "
            + CATALOG_FROM + " and p.shelf_status = 'on' and " + BROWSE_MATCH + """
            ) select * from ranked
            order by case when :search = '' then 0 else match_tier end desc,
                case when :search = '' then 0 else similarity_score end desc,
                updated_at desc, product_id limit :limit offset :offset
            """;
        return jdbc.query(sql, parameters(scope, search, category, color).addValue("offset", offset).addValue("limit", limit),
            CATALOG_ITEM);
    }

    /** 普通商品库的本地联想词：名称、型号、厂内编码，按精确/前缀/相似度和更新时间稳定取前 N 条。 */
    List<String> suggestions(String workspace, String search, String category, String color, int limit) {
        return suggestions(Scope.workspace(workspace), search, category, color, limit);
    }

    public List<String> suggestions(Scope scope, String search, String category, String color, int limit) {
        return jdbc.queryForList("""
            with scoped as (
                select labels.label, p.updated_at
                from office_product p
                cross join lateral (values (p.name), (p.factory_model), (p.factory_code)) as labels(label)
                where %s and p.shelf_status = 'on'
                  and (:category = '' or p.category_code = :category)
                  and (:color = '' or exists (
                      select 1 from office_product_variant v where v.workspace_id = p.workspace_id
                          and v.product_id = p.product_id and v.active and btrim(v.color_text) in (:colors)))
            ), q as (select office_local_search_normalize(:search) as value)
            select min(label) as label
            from scoped, q
            where label is not null and btrim(label) <> ''
              and (q.value = ''
                   or office_local_search_normalize(label) = q.value
                   or starts_with(office_local_search_normalize(label), q.value)
                   or strpos(office_local_search_normalize(label), q.value) > 0
                   or office_local_search_normalize(label) ~ :aliasPattern
                   or (:aliasPattern is null and length(q.value) between 2 and 6
                       and public.similarity(office_local_search_normalize(label), q.value)
                           >= case when length(q.value) <= 3 then 0.3 else 0.1 end)
                   or (:aliasPattern is null and length(q.value) >= 7
                       and office_local_search_normalize(label) operator(public.%) q.value
                       and public.similarity(office_local_search_normalize(label), q.value) >= 0.3))
            group by office_local_search_normalize(label), q.value
            order by case when q.value <> '' and office_local_search_normalize(label) = q.value then 0
                          when q.value <> '' and starts_with(office_local_search_normalize(label), q.value) then 1
                          when q.value <> '' and strpos(office_local_search_normalize(label), q.value) > 0 then 2
                          else 3 end,
                     case when q.value = '' then 0 else length(min(label)) end,
                     max(updated_at) desc,
                     min(label)
            limit :limit
            """.replace("%s", LocalProductVisibility.predicate("p.workspace_id")),
            parameters(scope, search, category, color).addValue("limit", limit), String.class);
    }

    List<CatalogItem> findByIds(Scope scope, Collection<String> ids) {
        return jdbc.query(CATALOG_ROWS + " and p.shelf_status = 'on' and p.product_id in (:ids)",
            scope.parameters().addValue("ids", ids), CATALOG_ITEM);
    }

    public ShelfCounts shelfCounts(String workspace) {
        return shelfCounts(Scope.workspace(workspace));
    }

    public ShelfCounts shelfCounts(Scope scope) {
        return jdbc.queryForObject("""
            select count(*) filter (where shelf_status = 'on') as on_count,
                   count(*) filter (where shelf_status = 'off') as off_count
            from office_product p where %s
            """.formatted(LocalProductVisibility.predicate("p.workspace_id")), scope.parameters(),
            (r, i) -> new ShelfCounts(r.getLong("on_count"), r.getLong("off_count")));
    }

    boolean hasIndexedImages(String workspace, List<String> ids) {
        return hasIndexedImages(Scope.catalog(workspace), ids);
    }

    boolean hasIndexedImages(Scope scope, List<String> ids) {
        var parameters = scope.parameters().addValue("profile", LocalProductEmbeddingClient.PROFILE);
        String filter = ids == null ? "" : " and i.product_id in (:ids)";
        if (ids != null) parameters.addValue("ids", ids);
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists (
                select 1 from office_product_image i join office_product_image_embedding e on e.image_id = i.image_id
                where %s
                  and i.position is not null and e.profile = :profile and e.embedding is not null
            """.formatted(LocalProductVisibility.predicate("i.workspace_id")) + filter + ")", parameters, Boolean.class));
    }

    List<CatalogItem> rankImages(Scope scope, String text, String vector, String category, String color) {
        var parameters = parameters(scope, "", category, color).addValue("text", text)
            .addValue("vector", vector).addValue("profile", LocalProductEmbeddingClient.PROFILE);
        return jdbc.query("with ranked as materialized (select " + CATALOG_COLUMNS + ", " + KEYWORD_RANK + " as keyword_rank, "
            + IMAGE_DISTANCE + " as distance " + CATALOG_FROM + " and p.shelf_status = 'on' and " + MATCH + """
            ) select * from ranked where keyword_rank > 0 or distance is not null
            order by keyword_rank desc, distance nulls last, product_id limit 60
            """, parameters, CATALOG_ITEM);
    }

    List<CatalogSmartSearchService.Hit> scoreCandidates(String workspace, List<String> ids, String text, String vector) {
        var parameters = Scope.catalog(workspace).parameters().addValue("ids", ids).addValue("text", text)
            .addValue("vector", vector).addValue("profile", LocalProductEmbeddingClient.PROFILE);
        String distance = vector == null ? "cast(null as double precision)" : IMAGE_DISTANCE;
        String sql = "with scores as materialized (select p.product_id, " + KEYWORD_RANK + " as keyword_rank, " + distance + """
             as distance from office_product p where %s and p.shelf_status = 'on' and p.product_id in (:ids))
             select * from scores where keyword_rank > 0 or distance is not null
             """.formatted(LocalProductVisibility.predicate("p.workspace_id"));
        return jdbc.query(sql, parameters, (r, i) -> new CatalogSmartSearchService.Hit(
            LocalProductReference.reference(r.getString("product_id")), r.getInt("keyword_rank"), r.getObject("distance", Double.class)));
    }

    public List<String> categories(Scope scope) {
        return jdbc.queryForList("select distinct category_code from office_product p where " + LocalProductVisibility.predicate("p.workspace_id"),
            scope.parameters(), String.class);
    }

    public List<String> colors(Scope scope) {
        return jdbc.queryForList("""
            select distinct btrim(color_text) from office_product_variant v
            where %s and active and btrim(color_text) <> ''
            """.formatted(LocalProductVisibility.predicate("v.workspace_id")), scope.parameters(), String.class);
    }

    public Set<String> originWorkspaces(Scope scope) {
        return Set.copyOf(jdbc.queryForList("select candidate.workspace_id from office_workspace candidate where "
            + LocalProductVisibility.predicate("candidate.workspace_id"), scope.parameters(), String.class));
    }

    private MapSqlParameterSource parameters(Scope scope, String search, String category, String color) {
        return scope.parameters().addValue("search", search)
            .addValue("aliasPattern", CatalogKeyword.aliasPattern(search), Types.VARCHAR)
            .addValue("category", category).addValue("color", color)
            .addValue("colors", rawColorsMatching(scope, color));
    }

    /**
     * 颜色筛选按拆词后的单色进行：先在本工作区现有颜色文本里挑出包含该颜色词的原始写法，
     * 再下推成 IN 精确匹配，复合写法（如「胡桃色 黑色」）的商品因此能被其中任意一个颜色词命中。
     */
    private List<String> rawColorsMatching(Scope scope, String color) {
        if (color == null || color.isBlank()) return List.of(NO_COLOR_MATCH);
        List<String> raws = CatalogColorWords.rawsContaining(colors(scope), color);
        // IN 列表不能为空：未选颜色或没有匹配写法时给不可能命中的占位值，空条件仍由 :color = '' 短路。
        return raws.isEmpty() ? List.of(NO_COLOR_MATCH) : raws;
    }

    private String shelfFilter(String shelf) {
        return shelf == null || shelf.isBlank() ? "" : " and p.shelf_status = :shelf";
    }
}
