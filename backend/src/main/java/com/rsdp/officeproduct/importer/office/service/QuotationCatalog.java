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

    Map<String, OfficeProductDto> loadProducts(Set<String> productIds) {
        var products = localVariants(productIds);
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
        var local = localVariants(productIds);
        var prices = new HashMap<String, BigDecimal>();
        local.forEach((id, product) -> {
            if (positive(product.getPrice())) prices.put(id, product.getPrice());
        });
        var sharedIds = new HashSet<>(productIds);
        sharedIds.removeIf(LocalProductReference::isLocal);
        sharedIds.removeAll(local.keySet());
        if (sharedIds.isEmpty() || "none".equals(view)) return prices;
        if (links.usesOfficePrices()) {
            try {
                visibleSharedProducts(view, sharedIds, links.hiddenRspuIds()).forEach((id, product) -> {
                    var amount = links.variantPrice(product.getRspuId(), id);
                    if (positive(amount)) prices.put(id, amount);
                });
            } catch (BusinessException unavailable) {
                if (local.isEmpty()) throw unavailable;
            }
            return prices;
        }
        var hidden = links.hiddenRspuIds();
        if (!hidden.isEmpty()) sharedIds.retainAll(visibleSharedProducts(view, sharedIds, hidden).keySet());
        if (!sharedIds.isEmpty()) {
            catalogGateway.retailPrices(view, sharedIds).forEach((id, price) -> {
                if (sharedIds.contains(id)) prices.put(id, price);
            });
        }
        return prices;
    }

    private Map<String, OfficeProductDto> localVariants(Set<String> ids) {
        return new HashMap<>(localCatalog.byVariantReferences(ids));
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
    Map<String, ProductPrice> priceProducts(Set<String> productIds, Map<String, OfficeProductDto> products) {
        Map<String, ProductPrice> result = new HashMap<>();
        for (String productId : productIds) {
            result.put(productId, priceProduct(products.get(productId)));
        }
        return result;
    }

    ProductPrice priceProduct(OfficeProductDto product) {
        if (product == null || !StringUtils.hasText(product.getRspuId()) || LocalProductReference.isLocal(product.getRspuId())) {
            return new ProductPrice(product, null, null, false);
        }
        if (links.usesOfficePrices()) {
            return new ProductPrice(product, null, links.variantPrice(product.getRspuId(), product.getId()), true);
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

    record ProductPrice(OfficeProductDto product, BigDecimal factoryPrice, BigDecimal displayPrice, boolean workspaceDisplay) {
        boolean local() {
            return product != null && LocalProductReference.isLocal(product.getRspuId());
        }

        BigDecimal suggestedUnitPrice(QuotationPricing pricing) {
            if (local()) return product.getPrice();
            return workspaceDisplay ? displayPrice : pricing.unitPrice(factoryPrice);
        }

        boolean requiresPriceVerification() {
            return local() || workspaceDisplay;
        }

        String productName() {
            return product == null ? "商品不可用" : product.getName();
        }

        String issue() {
            if (product == null) {
                return "商品已下架或不在当前商品目录，需重新选品";
            }
            if (local()) return positive(product.getPrice()) ? null : "本地商品缺参考价，请先在商品资料中补齐";
            if (workspaceDisplay) return positive(displayPrice) ? null : "该规格暂无授权给本工作区的展示价";
            return factoryPrice == null ? "缺出厂价，无法试算" : null;
        }
    }

    private static boolean positive(BigDecimal price) {
        return price != null && price.signum() > 0;
    }

    private record FactoryPriceCache(Map<String, BigDecimal> prices, long fetchedAt) {
    }
}
