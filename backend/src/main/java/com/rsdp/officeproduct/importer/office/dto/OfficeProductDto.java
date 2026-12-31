package com.rsdp.officeproduct.importer.office.dto;

import com.fasterxml.jackson.annotation.JsonIgnore;
import lombok.Data;

import java.math.BigDecimal;
import java.util.List;

@Data
public class OfficeProductDto {

    private String id;
    private String rspuId;
    private String variantId;
    private BigDecimal widthMm;
    private BigDecimal depthMm;
    private BigDecimal heightMm;
    private String name;
    /** 商品级等级（S/A/B/C），来自主库 RSPU；本地商品没有该字段。 */
    private String productLevel;
    /** 商品级主色原文；当前变体颜色为空时以此为准。 */
    private String colorPrimaryName;
    private List<String> categoryPath;
    @JsonIgnore
    private List<String> furnitureTags;
    @JsonIgnore
    private String variantName;
    private String desc;
    private String variant;
    private BigDecimal price;
    /** 项目上下文中缺少价格时不能回退到目录售价。 */
    @com.fasterxml.jackson.annotation.JsonInclude(com.fasterxml.jackson.annotation.JsonInclude.Include.NON_DEFAULT)
    private boolean projectPriced;
    private String kind;
    private List<String> uses;
    private Integer widthCm;
    private Integer depthCm;
    private String imageUrl;
}
