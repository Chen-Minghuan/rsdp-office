package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.BeanUtils;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.function.BiFunction;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/** 解析当前工作区可用的商品及报价来源。 */
@Slf4j
@Component
@RequiredArgsConstructor
class QuotationCatalog {

    private static final int MAX_FLOOR_PRICE_READS = 8;
    private final Semaphore floorPriceReads = new Semaphore(MAX_FLOOR_PRICE_READS);
    private final RsdpCatalogGateway catalogGateway;
    private final LocalOfficeProductCatalog localCatalog;
    private final OfficeCatalogLinks links;
    private final SharedCatalogService visibility;
    private final OfficePricingService pricingService;

    QuotationPricing pricing(OfficeDesignProject project, String mode, BigDecimal value, boolean submitted) {
        var rule = pricingService.rules(Set.of(project.getProjectId())).get(project.getProjectId());
        if (rule == null) return QuotationPricing.of(mode, value, links.usesOfficePrices());
        if (submitted && (!rule.mode().name().equals(mode) || value == null || value.compareTo(rule.coefficient()) != 0)) {
            throw new BusinessException(409, "项目计价方式或数值已变化，请重新试算");
        }
        return new QuotationPricing(rule.mode(), rule.coefficient(), rule.workspaceId());
    }

    void lockForConfirmation(OfficeDesignProject project) {
        pricingService.lockForConfirmation(project.getWorkspaceId(), project.getProjectId());
    }

    /** 同一规格在多个项目中的结果可能不同，仅共用批量读取的出厂价。 */
    BiFunction<String, String, BigDecimal> projectBudgetPrices(String view, Collection<String> projectIds, Set<String> ids) {
        var rules = pricingService.rules(projectIds);
        var legacy = rules.size() < projectIds.size() ? budgetPrices(view, ids) : Map.<String, BigDecimal>of();
        if (rules.isEmpty()) return (project, id) -> legacy.get(id);
        var products = loadProducts(ids);
        Map<String, Map<String, BigDecimal>> costs = new HashMap<>();
        Map<String, Map<String, BigDecimal>> byProduct = new HashMap<>();
        for (var rule : rules.values()) {
            costs.computeIfAbsent(rule.workspaceId(), workspace -> factoryPrices(workspace, products, byProduct));
        }
        return (project, id) -> {
            var rule = rules.get(project);
            return rule == null ? legacy.get(id) : rule.unitPrice(costs.get(rule.workspaceId()).get(id));
        };
    }

    List<OfficeProductDto> selectedForFloor(String floorId, String projectId, boolean external) {
        var selected = pricingService.selectedIds(floorId);
        if (selected.isEmpty()) return List.of();
        var rule = pricingService.rules(Set.of(projectId)).get(projectId);
        if (external && rule == null) return List.of();
        var visible = new LinkedHashMap<String, OfficeProductDto>();
        if (external) {
            localCatalog.selectedForWorkspace(rule.workspaceId(), selected).forEach(row -> visible.put(row.getId(), row));
        } else {
            visible.putAll(localCatalog.byVariantReferences(selected));
        }
        var sharedIds = new HashSet<>(selected);
        sharedIds.removeIf(id -> !StringUtils.hasText(id) || LocalProductReference.isLocal(id));
        if (!sharedIds.isEmpty()) {
            String view = external ? visibility.externalProjectViewMode(rule.workspaceId()) : visibility.resolveViewMode();
            if (!"none".equals(view)) {
                var hidden = external ? links.hiddenForProject(rule.workspaceId()) : links.hiddenRspuIds();
                visible.putAll(catalogGateway.selectedProducts(view, sharedIds, hidden, rule == null,
                    () -> pricingService.selectedParents(floorId)));
            }
        }
        return rule == null ? List.copyOf(visible.values()) : floorPrices(rule, visible, visible, external);
    }

    /**
     * 返回独立副本，避免修改上游共享目录缓存。公共库按已选规格核价，避免逐款遍历整库。
     * 厂家业务员只读项目归属区可见的已选规格，公共库开关和同款覆盖均按项目核验。
     */
    List<OfficeProductDto> forFloor(String floorId, String projectId, List<OfficeProductDto> catalog,
                                    boolean external, boolean selection) {
        var rule = pricingService.rules(Set.of(projectId)).get(projectId);
        if (rule == null) return external ? List.of() : catalog;
        Set<String> selected = pricingService.selectedIds(floorId);
        Map<String, OfficeProductDto> visible = new LinkedHashMap<>();
        if (external) {
            localCatalog.selectedForWorkspace(rule.workspaceId(), selected).forEach(p -> visible.put(p.getId(), p));
        } else {
            catalog.forEach(p -> visible.put(p.getId(), p));
        }
        // 公共目录超时或分页时只补查当前楼层缺少的已选款，禁止用零售价替代项目价。
        var missing = new HashSet<>(selected);
        missing.removeAll(visible.keySet());
        missing.removeIf(LocalProductReference::isLocal);
        if (!missing.isEmpty()) {
            try {
                String view = external ? visibility.externalProjectViewMode(rule.workspaceId()) : visibility.resolveViewMode();
                if (!"none".equals(view)) {
                    var hidden = external ? links.hiddenForProject(rule.workspaceId()) : links.hiddenRspuIds();
                    visible.putAll(visibleSharedProducts(view, missing, hidden));
                }
            } catch (BusinessException unavailable) {
                log.warn("已选公共规格暂不可用，继续显示本地选品");
            }
        }
        var toPrice = new HashMap<>(visible);
        toPrice.keySet().removeIf(id -> !selection && !LocalProductReference.isLocal(id) && !selected.contains(id));
        return floorPrices(rule, visible, toPrice, external);
    }

    private List<OfficeProductDto> floorPrices(OfficePricingService.Rule rule, Map<String, OfficeProductDto> visible,
                                               Map<String, OfficeProductDto> toPrice, boolean external) {
        var styles = toPrice.values().stream().map(OfficeProductDto::getRspuId)
            .filter(id -> StringUtils.hasText(id) && !LocalProductReference.isLocal(id)).distinct().toList();
        var byProduct = new HashMap<String, Map<String, BigDecimal>>();
        if (!styles.isEmpty()) {
            try (var executor = Executors.newFixedThreadPool(MAX_FLOOR_PRICE_READS, Thread.ofVirtual().factory())) {
                var pending = styles.stream().collect(Collectors.toMap(id -> id,
                    id -> CompletableFuture.supplyAsync(() -> readFloorStyle(id), executor)));
                pending.forEach((id, future) -> byProduct.put(id, future.join()));
            }
        }
        var costs = factoryPrices(rule.workspaceId(), toPrice, byProduct);
        return visible.values().stream().map(original -> {
            var cost = costs.get(original.getId());
            var copy = new OfficeProductDto();
            BeanUtils.copyProperties(original, copy);
            copy.setPrice(external ? cost : rule.unitPrice(cost));
            copy.setProjectPriced(true);
            return copy;
        }).toList();
    }

    private Map<String, BigDecimal> readFloorStyle(String rspuId) {
        try {
            floorPriceReads.acquire();
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new BusinessException("楼层商品核价中断", interrupted);
        }
        try {
            return factoryPricesForProduct(rspuId);
        } finally {
            floorPriceReads.release();
        }
    }

    private Map<String, OfficeProductDto> loadProducts(Set<String> productIds) {
        var products = new HashMap<>(localCatalog.byVariantReferences(productIds));
        var sharedIds = new HashSet<>(productIds);
        sharedIds.removeIf(LocalProductReference::isLocal);
        sharedIds.removeAll(products.keySet());
        if (sharedIds.isEmpty()) return products;
        String view = links.usesOfficePrices() ? visibility.resolveViewMode() : "full";
        if ("none".equals(view)) return products;
        try {
            products.putAll(visibleSharedProducts(view, sharedIds, links.hiddenRspuIds()));
        } catch (BusinessException unavailable) {
            if (products.isEmpty()) throw unavailable;
        }
        return products;
    }

    Map<String, BigDecimal> budgetPrices(String view, Set<String> productIds) {
        return budgetPrices(view, productIds, localCatalog.byVariantReferences(productIds), links::hiddenRspuIds);
    }

    /** 巡查预算使用已授权项目的本地规格、公共库开关和同款覆盖规则。 */
    Map<String, BigDecimal> budgetPricesForProject(String workspaceId, Set<String> productIds) {
        String view = visibility.projectViewMode(workspaceId);
        return budgetPrices(view, productIds, localCatalog.byVariantReferences(workspaceId, productIds),
            () -> links.hiddenForProject(workspaceId));
    }

    private Map<String, BigDecimal> budgetPrices(String view, Set<String> productIds,
                                                 Map<String, OfficeProductDto> local, Supplier<Set<String>> hiddenRspus) {
        var prices = new HashMap<String, BigDecimal>();
        local.forEach((id, product) -> {
            if (positive(product.getPrice())) prices.put(id, product.getPrice());
        });
        var sharedIds = new HashSet<>(productIds);
        sharedIds.removeIf(LocalProductReference::isLocal);
        sharedIds.removeAll(local.keySet());
        if (sharedIds.isEmpty() || "none".equals(view)) return prices;
        try {
            var hidden = hiddenRspus.get();
            if (!hidden.isEmpty()) sharedIds.retainAll(visibleSharedProducts(view, sharedIds, hidden).keySet());
            if (!sharedIds.isEmpty()) {
                catalogGateway.retailPrices(view, sharedIds).forEach((id, price) -> {
                    if (sharedIds.contains(id) && positive(price)) prices.put(id, price);
                });
            }
        } catch (BusinessException unavailable) {
            if (local.isEmpty()) throw unavailable;
        }
        return prices;
    }

    private Map<String, OfficeProductDto> visibleSharedProducts(String view, Set<String> ids, Set<String> hidden) {
        var result = new HashMap<String, OfficeProductDto>();
        var shared = "managed".equals(view) ? catalogGateway.listOfficeProducts(view) : catalogGateway.quotationProducts(ids).values();
        shared.forEach(product -> {
            if (ids.contains(product.getId()) && (hidden.isEmpty()
                    || (product.getRspuId() != null && !hidden.contains(product.getRspuId())))) {
                result.put(product.getId(), product);
            }
        });
        return result;
    }

    /** 各行按自己的规格和来源计价。 */
    Map<String, ProductPrice> priceProducts(Set<String> productIds, QuotationPricing pricing) {
        var products = loadProducts(productIds);
        if (pricing.managed()) {
            var costs = factoryPrices(pricing.workspaceId(), products, new HashMap<>());
            Map<String, ProductPrice> result = new HashMap<>();
            productIds.forEach(id -> result.put(id, new ProductPrice(products.get(id), costs.get(id), null, false, true)));
            return result;
        }
        boolean sourcePrices = links.usesOfficePrices();
        var publicPrices = sourcePrices ? publicRetailPrices(products) : Map.<String, BigDecimal>of();
        Map<String, ProductPrice> result = new HashMap<>();
        Map<String, Map<String, BigDecimal>> byProduct = new HashMap<>();
        for (String productId : productIds) {
            result.put(productId, priceProduct(products.get(productId), sourcePrices, publicPrices.get(productId), byProduct));
        }
        return result;
    }

    private Map<String, BigDecimal> publicRetailPrices(Map<String, OfficeProductDto> products) {
        var ids = products.entrySet().stream().filter(entry -> StringUtils.hasText(entry.getValue().getRspuId())
            && !LocalProductReference.isLocal(entry.getValue().getRspuId()))
            .map(Map.Entry::getKey).collect(Collectors.toSet());
        if (ids.isEmpty()) return Map.of();
        try {
            return catalogGateway.currentRetailPrices(visibility.resolveViewMode(), ids);
        } catch (BusinessException unavailable) {
            if (ids.size() == products.size()) throw unavailable;
            return Map.of();
        }
    }

    private ProductPrice priceProduct(OfficeProductDto product, boolean sourcePrices, BigDecimal retailPrice,
                                      Map<String, Map<String, BigDecimal>> byProduct) {
        if (product == null || !StringUtils.hasText(product.getRspuId()) || LocalProductReference.isLocal(product.getRspuId())) {
            return new ProductPrice(product, null, null, false);
        }
        if (sourcePrices) {
            return new ProductPrice(product, null, retailPrice, true);
        }
        Map<String, BigDecimal> prices = byProduct.computeIfAbsent(product.getRspuId(), this::factoryPricesForProduct);
        return new ProductPrice(product, prices.get(product.getId()), null, false);
    }

    /** 本地只读专职录入的出厂价。公共款式只取上游已授权的工厂报价，不以零售价推算成本。 */
    private Map<String, BigDecimal> factoryPrices(String workspaceId, Map<String, OfficeProductDto> products,
                                                  Map<String, Map<String, BigDecimal>> byProduct) {
        var result = new HashMap<>(localCatalog.factoryPrices(workspaceId, products.keySet()));
        products.forEach((id, product) -> {
            String rspuId = product.getRspuId();
            if (!StringUtils.hasText(rspuId) || LocalProductReference.isLocal(rspuId)) return;
            var prices = byProduct.computeIfAbsent(rspuId, this::factoryPricesForProduct);
            var price = prices.get(id);
            if (positive(price)) result.put(id, price);
        });
        return result;
    }

    /** 只在一次核价内按款式去重。停用、撤权或跨日后，下一次请求必须重新核价。 */
    private Map<String, BigDecimal> factoryPricesForProduct(String rspuId) {
        try {
            return catalogGateway.getFactoryPrices(rspuId);
        } catch (RuntimeException failure) {
            log.warn("读取商品出厂价失败 rspuId={}：{}", rspuId, failure.getMessage());
            return Map.of();
        }
    }

    record ProductPrice(OfficeProductDto product, BigDecimal factoryPrice, BigDecimal retailPrice,
                        boolean publicRetail, boolean managed) {
        ProductPrice(OfficeProductDto product, BigDecimal factoryPrice, BigDecimal retailPrice, boolean publicRetail) {
            this(product, factoryPrice, retailPrice, publicRetail, false);
        }

        boolean local() {
            return product != null && LocalProductReference.isLocal(product.getRspuId());
        }

        BigDecimal suggestedUnitPrice(QuotationPricing pricing) {
            if (managed) return positive(factoryPrice) ? pricing.unitPrice(factoryPrice) : null;
            if (local()) {
                return pricing.mode() == QuotationPricing.Mode.MARGIN && product.getPrice() != null
                    ? pricing.roundAmount(product.getPrice()) : product.getPrice();
            }
            if (!publicRetail) return pricing.unitPrice(factoryPrice);
            if (!positive(retailPrice)) return null;
            return pricing.mode() == QuotationPricing.Mode.COEFFICIENT ? pricing.unitPrice(retailPrice) : pricing.roundAmount(retailPrice);
        }

        boolean requiresPriceVerification() {
            return managed || local() || publicRetail;
        }

        String productName() {
            return product == null ? "商品不可用" : product.getName();
        }

        String issue(QuotationPricing pricing) {
            if (product == null) {
                return "商品已下架或不在当前商品目录，需重新选品";
            }
            if (managed) {
                if (!positive(factoryPrice)) {
                    return local() ? "缺出厂价，请补齐后重新试算" : "缺出厂价，请核对 RSDP 报价权限、状态、有效期和币种";
                }
                return pricing.unitPrice(factoryPrice) == null ? "项目单价舍入后为零，请核对出厂价和系数" : null;
            }
            if (local()) return positive(product.getPrice()) ? null : "本地商品缺参考价，请先在商品资料中补齐";
            if (publicRetail) return positive(retailPrice) ? null : "该商品暂无公共销售价，请在 RSDP 补齐";
            return factoryPrice == null ? "缺出厂价，无法试算" : null;
        }
    }

    private static boolean positive(BigDecimal price) {
        return price != null && price.signum() > 0;
    }
}
