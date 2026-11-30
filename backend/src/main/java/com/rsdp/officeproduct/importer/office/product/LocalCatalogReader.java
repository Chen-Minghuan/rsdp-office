package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.service.CatalogSmartSearchService;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;

import java.util.Collection;
import java.util.List;
import java.util.stream.Stream;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.CatalogItem;

@Repository
@RequiredArgsConstructor
public class LocalCatalogReader {
    private static final String SELECT_VARIANTS = """
        select p.product_id, p.category_code, p.name, v.variant_id, v.display_name, v.width_mm, v.depth_mm,
               v.height_mm, v.size_text, v.color_text, v.material_text, v.reference_price,
               (select i.image_id from office_product_image i where i.workspace_id = p.workspace_id
                 and i.product_id = p.product_id and i.position is not null
                 and (i.variant_id is null or i.variant_id = v.variant_id)
                 order by case when i.variant_id = v.variant_id then 0 else 1 end, i.position, i.image_id limit 1) as image_id
        from office_product_variant v join office_product p using (workspace_id, product_id)
        where p.workspace_id = :workspace and v.active
        """;
    private static final String CATALOG_COLUMNS = """
        p.product_id, p.revision, p.name, p.category_code, p.factory_code, p.factory_model,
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
        ) prices where p.workspace_id = :workspace
        """;
    private static final String CATALOG_ROWS = "select " + CATALOG_COLUMNS + CATALOG_FROM;
    private static final RowMapper<CatalogItem> CATALOG_ITEM = (r, i) ->
        new CatalogItem(r.getString("product_id"), r.getInt("revision"), r.getString("name"),
            r.getString("category_code"), r.getString("factory_code"), r.getString("factory_model"),
            r.getString("primary_image_id"), r.getBigDecimal("min_reference_price"), r.getBoolean("multiple_variants"));
    private static final String MATCH = """
        (:search = '' or strpos(lower(p.name), lower(:search)) > 0
                      or strpos(lower(p.factory_model), lower(:search)) > 0)
        and (:category = '' or p.category_code = :category)
        and (:color = '' or exists (
            select 1 from office_product_variant v where v.workspace_id = p.workspace_id
                and v.product_id = p.product_id and v.active and btrim(v.color_text) = :color))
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
    record SelectionVariant(String categoryCode, OfficeProductDto product) {}

    List<SelectionVariant> activeVariants(String workspace, String productId, Collection<String> variantIds) {
        if (variantIds != null && variantIds.isEmpty()) return List.of();
        var parameters = new MapSqlParameterSource("workspace", workspace);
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

    public Counts counts(String workspace, String search, String category, String color) {
        return jdbc.queryForObject("select count(*), count(*) filter (where " + MATCH + ")"
                + " from office_product p where p.workspace_id = :workspace",
            parameters(workspace, search, category, color), (r, i) -> new Counts(r.getLong(1), r.getLong(2)));
    }

    public List<CatalogItem> rows(String workspace, String search, String category, String color, long offset, int limit) {
        return jdbc.query(CATALOG_ROWS + " and " + MATCH + " order by p.updated_at desc, p.product_id limit :limit offset :offset",
            parameters(workspace, search, category, color).addValue("offset", offset).addValue("limit", limit),
            CATALOG_ITEM);
    }

    public List<CatalogItem> findByIds(String workspace, Collection<String> ids) {
        return jdbc.query(CATALOG_ROWS + " and p.product_id in (:ids)",
            new MapSqlParameterSource("workspace", workspace).addValue("ids", ids), CATALOG_ITEM);
    }

    boolean hasIndexedImages(String workspace) {
        return hasIndexedImages(workspace, null);
    }

    boolean hasIndexedImages(String workspace, List<String> ids) {
        var parameters = new MapSqlParameterSource("workspace", workspace).addValue("profile", LocalProductEmbeddingClient.PROFILE);
        String filter = ids == null ? "" : " and i.product_id in (:ids)";
        if (ids != null) parameters.addValue("ids", ids);
        return Boolean.TRUE.equals(jdbc.queryForObject("""
            select exists (
                select 1 from office_product_image i join office_product_image_embedding e on e.image_id = i.image_id
                where i.workspace_id = :workspace and i.position is not null and e.profile = :profile and e.embedding is not null
            """ + filter + ")", parameters, Boolean.class));
    }

    List<CatalogItem> rankImages(String workspace, String text, String vector, String category, String color) {
        var parameters = parameters(workspace, "", category, color).addValue("text", text)
            .addValue("vector", vector).addValue("profile", LocalProductEmbeddingClient.PROFILE);
        return jdbc.query("with ranked as materialized (select " + CATALOG_COLUMNS + ", " + KEYWORD_RANK + " as keyword_rank, "
            + IMAGE_DISTANCE + " as distance " + CATALOG_FROM + " and " + MATCH + """
            ) select * from ranked where keyword_rank > 0 or distance is not null
            order by keyword_rank desc, distance nulls last, product_id limit 60
            """, parameters, CATALOG_ITEM);
    }

    List<CatalogSmartSearchService.Hit> scoreCandidates(String workspace, List<String> ids, String text, String vector) {
        var parameters = new MapSqlParameterSource("workspace", workspace).addValue("ids", ids).addValue("text", text)
            .addValue("vector", vector).addValue("profile", LocalProductEmbeddingClient.PROFILE);
        String distance = vector == null ? "cast(null as double precision)" : IMAGE_DISTANCE;
        String sql = "with scores as materialized (select p.product_id, " + KEYWORD_RANK + " as keyword_rank, " + distance + """
             as distance from office_product p where p.workspace_id = :workspace and p.product_id in (:ids))
             select * from scores where keyword_rank > 0 or distance is not null
             """;
        return jdbc.query(sql, parameters, (r, i) -> new CatalogSmartSearchService.Hit(
            LocalProductReference.reference(r.getString("product_id")), r.getInt("keyword_rank"), r.getObject("distance", Double.class)));
    }

    public List<String> categories(String workspace) {
        return jdbc.queryForList("select distinct category_code from office_product where workspace_id = :workspace",
            new MapSqlParameterSource("workspace", workspace), String.class);
    }

    public List<String> colors(String workspace) {
        return jdbc.queryForList("""
            select distinct btrim(color_text) from office_product_variant
            where workspace_id = :workspace and active and btrim(color_text) <> ''
            """, new MapSqlParameterSource("workspace", workspace), String.class);
    }

    private MapSqlParameterSource parameters(String workspace, String search, String category, String color) {
        return new MapSqlParameterSource("workspace", workspace).addValue("search", search)
            .addValue("category", category).addValue("color", color);
    }
}
