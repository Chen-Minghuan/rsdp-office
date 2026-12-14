package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.product.LocalOfficeProductCatalog;
import com.rsdp.officeproduct.importer.office.product.LocalProductReference;
import com.rsdp.officeproduct.importer.service.RsdpCatalogGateway;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/** 解析当前工作区可用的商品及报价来源。 */
@Slf4j
@Component
@RequiredArgsConstructor
class QuotationCatalog {

    private static final long FACTORY_PRICE_CACHE_TTL_MS = 120_000L;

    private final RsdpCatalogGateway catalogGateway;
    private final LocalOfficeProductCatalog localCatalog;
    private final OfficeCatalogLinks links;
    private final SharedCatalogService visibility;
    private final Map<String, FactoryPriceCache> factoryPriceCache = new ConcurrentHashMap<>();

    QuotationPricing pricing(String mode, BigDecimal value) {
        return QuotationPricing.of(mode, value, links.usesOfficePrices());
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
    Map<String, ProductPrice> priceProducts(Set<String> productIds) {
        var products = loadProducts(productIds);
        boolean sourcePrices = links.usesOfficePrices();
        var publicPrices = sourcePrices ? publicRetailPrices(products) : Map.<String, BigDecimal>of();
        Map<String, ProductPrice> result = new HashMap<>();
        for (String productId : productIds) {
            result.put(productId, priceProduct(products.get(productId), sourcePrices, publicPrices.get(productId)));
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

    private ProductPrice priceProduct(OfficeProductDto product, boolean sourcePrices, BigDecimal retailPrice) {
        if (product == null || !StringUtils.hasText(product.getRspuId()) || LocalProductReference.isLocal(product.getRspuId())) {
            return new ProductPrice(product, null, null, false);
        }
        if (sourcePrices) {
            return new ProductPrice(product, null, retailPrice, true);
        }
        Map<String, BigDecimal> prices = cachedFactoryPrices(product.getRspuId());
        return new ProductPrice(product, prices.getOrDefault(product.getId(), prices.get("")), null, false);
    }

    private Map<String, BigDecimal> cachedFactoryPrices(String rspuId) {
        FactoryPriceCache cached = factoryPriceCache.get(rspuId);
        if (cached != null && System.currentTimeMillis() - cached.fetchedAt() < FACTORY_PRICE_CACHE_TTL_MS) {
            return cached.prices();
        }
        Map<String, BigDecimal> prices;
        try {
            prices = catalogGateway.getFactoryPrices(rspuId);
        } catch (RuntimeException failure) {
            log.warn("读取商品出厂价失败 rspuId={}：{}", rspuId, failure.getMessage());
            prices = Map.of();
        }
        factoryPriceCache.put(rspuId, new FactoryPriceCache(prices, System.currentTimeMillis()));
        return prices;
    }

    record ProductPrice(OfficeProductDto product, BigDecimal factoryPrice, BigDecimal retailPrice, boolean publicRetail) {
        boolean local() {
            return product != null && LocalProductReference.isLocal(product.getRspuId());
        }

        BigDecimal suggestedUnitPrice(QuotationPricing pricing) {
            if (local()) {
                return pricing.mode() == QuotationPricing.Mode.MARGIN && product.getPrice() != null
                    ? pricing.roundAmount(product.getPrice()) : product.getPrice();
            }
            if (!publicRetail) return pricing.unitPrice(factoryPrice);
            if (!positive(retailPrice)) return null;
            return pricing.mode() == QuotationPricing.Mode.COEFFICIENT ? pricing.unitPrice(retailPrice) : pricing.roundAmount(retailPrice);
        }

        boolean requiresPriceVerification() {
            return local() || publicRetail;
        }

        String productName() {
            return product == null ? "商品不可用" : product.getName();
        }

        String issue() {
            if (product == null) {
                return "商品已下架或不在当前商品目录，需重新选品";
            }
            if (local()) return positive(product.getPrice()) ? null : "本地商品缺参考价，请先在商品资料中补齐";
            if (publicRetail) return positive(retailPrice) ? null : "该商品暂无公共销售价，请在 RSDP 补齐";
            return factoryPrice == null ? "缺出厂价，无法试算" : null;
        }
    }

    private static boolean positive(BigDecimal price) {
        return price != null && price.signum() > 0;
    }

    private record FactoryPriceCache(Map<String, BigDecimal> prices, long fetchedAt) {
    }
}
