package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import org.springframework.util.StringUtils;

import java.math.BigDecimal;
import java.math.RoundingMode;

/** 已校验的报价口径及参数。 */
record QuotationPricing(Mode mode, BigDecimal value, String workspaceId) {
    boolean managed() { return workspaceId != null; }

    static BigDecimal projectUnitPrice(BigDecimal factoryPrice, BigDecimal coefficient, Mode mode) {
        if (factoryPrice == null) return null;
        // 经销区两种方式均直接舍入到分，避免先舍入到角或先将毛利率换算成近似倍数。
        BigDecimal unit = mode == Mode.MARGIN
            ? factoryPrice.divide(BigDecimal.ONE.subtract(coefficient), 2, RoundingMode.HALF_UP)
            : money(factoryPrice.multiply(coefficient));
        return unit.signum() > 0 ? unit : null;
    }

    static QuotationPricing of(String mode, BigDecimal value, boolean usesCatalogSalePrice) {
        Mode pricingMode = Mode.parse(mode);
        BigDecimal input = usesCatalogSalePrice && pricingMode == Mode.COEFFICIENT && value == null
            ? BigDecimal.ONE : value;
        return new QuotationPricing(pricingMode, pricingMode.normalize(input), null);
    }

    BigDecimal unitPrice(BigDecimal factoryPrice) {
        return managed() ? projectUnitPrice(factoryPrice, value, mode) : mode.calculate(factoryPrice, value);
    }

    BigDecimal roundAmount(BigDecimal amount) {
        return !managed() && mode == Mode.MARGIN ? amount.setScale(MARGIN_AMOUNT_SCALE, RoundingMode.HALF_UP) : money(amount);
    }

    private static final int MARGIN_AMOUNT_SCALE = 1;

    static BigDecimal money(BigDecimal amount) {
        return amount.setScale(2, RoundingMode.HALF_UP);
    }

    static BigDecimal subtotal(BigDecimal unitPrice, int quantity) {
        return unitPrice.multiply(BigDecimal.valueOf(quantity));
    }

    enum Mode {
        COEFFICIENT {
            @Override
            BigDecimal normalize(BigDecimal value) {
                BigDecimal coefficient = value == null ? new BigDecimal("1.20") : value;
                if (coefficient.compareTo(MIN_ROUNDABLE_VALUE) < 0 || coefficient.compareTo(MAX_COEFFICIENT) > 0) {
                    throw new BusinessException("系数按四位小数取整后须大于 0，且输入值不超过 100");
                }
                return coefficient.setScale(PRICING_VALUE_SCALE, RoundingMode.HALF_UP);
            }

            @Override
            BigDecimal calculate(BigDecimal factoryPrice, BigDecimal coefficient) {
                return money(factoryPrice.multiply(coefficient));
            }
        },
        MARGIN {
            @Override
            BigDecimal normalize(BigDecimal value) {
                BigDecimal margin = value == null ? new BigDecimal("0.35") : value;
                if (margin.compareTo(MIN_ROUNDABLE_VALUE) < 0 || margin.compareTo(MAX_ROUNDABLE_MARGIN) >= 0) {
                    throw new BusinessException("毛利率按四位小数取整后须大于 0 且小于 1（如 0.35 表示 35%）");
                }
                return margin.setScale(PRICING_VALUE_SCALE, RoundingMode.HALF_UP);
            }

            @Override
            BigDecimal calculate(BigDecimal factoryPrice, BigDecimal margin) {
                return factoryPrice.divide(BigDecimal.ONE.subtract(margin), MARGIN_AMOUNT_SCALE, RoundingMode.HALF_UP);
            }
        };

        private static final BigDecimal MAX_COEFFICIENT = new BigDecimal("100");

        /** 与 office_quotation.pricing_value numeric(12,4) 对齐：试算、落库、匹配统一 4 位小数。 */
        private static final int PRICING_VALUE_SCALE = 4;
        private static final BigDecimal MIN_ROUNDABLE_VALUE = BigDecimal.valueOf(5, PRICING_VALUE_SCALE + 1);
        private static final BigDecimal MAX_ROUNDABLE_MARGIN = BigDecimal.ONE.subtract(MIN_ROUNDABLE_VALUE);

        private static Mode parse(String mode) {
            if (!StringUtils.hasText(mode) || "COEFFICIENT".equalsIgnoreCase(mode.trim())) {
                return COEFFICIENT;
            }
            if ("MARGIN".equalsIgnoreCase(mode.trim())) {
                return MARGIN;
            }
            throw new BusinessException("报价口径只能是 COEFFICIENT 或 MARGIN");
        }

        abstract BigDecimal normalize(BigDecimal value);

        abstract BigDecimal calculate(BigDecimal factoryPrice, BigDecimal value);
    }
}
