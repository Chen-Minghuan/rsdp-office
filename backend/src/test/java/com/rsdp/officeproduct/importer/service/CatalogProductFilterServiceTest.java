package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.dto.request.CatalogProductPageRequest;
import com.rsdp.officeproduct.importer.dto.response.ProductDetailDto;
import com.rsdp.officeproduct.importer.dto.response.ProductListItemDto;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class CatalogProductFilterServiceTest {

    private final RsdpCatalogGateway gateway = mock(RsdpCatalogGateway.class);
    private final CatalogProductFilterService service = new CatalogProductFilterService(gateway);

    @Test
    void filtersBeforePaginationAndCountsStorageWithoutOverlap() {
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(managerDesk(), fileCabinet(), unknownWorkstation()));
        var request = new CatalogProductPageRequest();
        request.setSize(1);
        request.setStorageTypes(List.of("SUPPORT_CABINET"));

        var page = service.pageProducts("full", request, false);

        assertEquals(1, page.total());
        assertEquals("P1", page.rows().getFirst().getRspuId());
        assertEquals(2, page.facets().groups().get("storageTypes").stream()
            .mapToLong(option -> option.count()).sum());
        assertTrue(page.facets().groups().get("storageTypes").stream()
            .noneMatch(option -> option.code().equals("UNSPECIFIED")));
        assertTrue(page.facets().groups().get("widthRanges").stream()
            .noneMatch(option -> option.code().equals("UNSPECIFIED")));
        assertEquals(2, page.facets().groups().get("widthRanges").stream()
            .filter(option -> option.code().equals("R1200_1600"))
            .mapToLong(option -> option.count()).sum());
        assertEquals(3, page.catalogTotal());
        assertEquals(2, page.activeTotal());
    }

    @Test
    void matchesMaterialAndWidthOnTheSameVariant() {
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(managerDesk(), fileCabinet(), unknownWorkstation()));
        var request = new CatalogProductPageRequest();
        request.setMaterials(List.of("PB"));
        request.setWidthRanges(List.of("R1200_1600"));

        var page = service.pageProducts("full", request, false);

        assertEquals(1, page.total());
        assertEquals("P2", page.rows().getFirst().getRspuId());
    }

    @Test
    void searchesProductsWithMissingCodes() {
        var product = managerDesk();
        product.summary().setRspuCode(null);
        product.summary().setExternalCode(null);
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(product));
        var request = new CatalogProductPageRequest();
        request.setSearch("主管");

        var page = service.pageProducts("full", request, false);

        assertEquals(1, page.total());
        assertEquals("P1", page.rows().getFirst().getRspuId());
    }

    @Test
    void rejectsInvalidWidthRange() {
        var request = new CatalogProductPageRequest();
        request.setWidthRanges(List.of("1200"));
        assertThrows(BusinessException.class, request::validate);
        request.setWidthRanges(List.of("R1200_1600", "UNSPECIFIED"));
        assertDoesNotThrow(request::validate);
    }

    @Test
    void exposesExtendedFacetDictionariesAndZeroCountFeatures() {
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(managerDesk(), fileCabinet(), unknownWorkstation()));
        var request = new CatalogProductPageRequest();

        var facets = service.pageProducts("full", request, false).facets();

        var spaceTypes = facets.groups().get("spaceTypes");
        assertEquals(List.of("STAFF", "MANAGER", "SENIOR_MANAGER", "PRESIDENT", "MEETING", "NEGOTIATION",
                "RECEPTION", "PANTRY", "LIVING", "DINING", "STUDY", "BEDROOM", "COMMERCIAL", "MEDICAL", "VILLA", "SPECIAL"),
            spaceTypes.stream().map(option -> option.code()).toList());
        assertEquals(List.of("客厅", "餐厅", "书房", "卧室", "商业空间", "医疗空间", "别墅豪宅", "特殊功能空间"),
            spaceTypes.subList(8, 16).stream().map(option -> option.label()).toList());

        var productTypes = facets.groups().get("productTypes");
        assertEquals(List.of("桌类", "柜类", "椅子", "沙发", "文件柜", "台柜", "茶几边几", "床"),
            productTypes.stream().map(option -> option.label()).toList());
        assertEquals(List.of("FILE_CABINET", "COUNTER", "COFFEE_TABLE", "BED"),
            productTypes.subList(4, 8).stream().map(option -> option.code()).toList());
        assertEquals(1, productTypes.stream().filter(option -> option.code().equals("FILE_CABINET"))
            .mapToLong(option -> option.count()).sum());

        var features = facets.groups().get("features");
        assertEquals(List.of("CABLE_HOLE", "UPHOLSTERED_SEAT", "NAP", "TABLE_TOP", "LEISURE",
            "MODULAR", "TUCK_UNDER_DESK", "FOLDABLE", "SPACE_SAVING"),
            features.stream().map(option -> option.code()).toList());
        assertEquals(List.of("带穿线孔", "软包坐卧", "可午休", "桌几台面", "休闲放松",
            "模块组合", "可推入桌底", "可折叠伸缩", "省空间"),
            features.stream().map(option -> option.label()).toList());
        assertEquals(1, features.stream().filter(option -> option.code().equals("CABLE_HOLE"))
            .mapToLong(option -> option.count()).sum());
        var nap = features.stream().filter(option -> option.code().equals("NAP")).findFirst().orElseThrow();
        assertEquals(0, nap.count());
        assertTrue(nap.disabled());
    }

    @Test
    void filtersByFeaturesWithOrSemanticsAndCountsFromBaseRows() {
        var sofa = product("P4", "休闲真皮沙发", "棕色", "", "头层牛皮", "2100");
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(managerDesk(), fileCabinet(), sofa));

        var request = new CatalogProductPageRequest();
        assertFalse(request.hasAdvancedFilters());
        request.setFeatures(List.of("NAP"));
        request.validate();
        assertTrue(request.hasAdvancedFilters());

        var single = service.pageProducts("full", request, false);
        assertEquals(1, single.total());
        assertEquals("P4", single.rows().getFirst().getRspuId());
        assertEquals(1, single.facets().groups().get("features").stream()
            .filter(option -> option.code().equals("TABLE_TOP")).mapToLong(option -> option.count()).sum());
        assertEquals(1, single.facets().groups().get("features").stream()
            .filter(option -> option.code().equals("CABLE_HOLE")).mapToLong(option -> option.count()).sum());

        request.setFeatures(List.of("NAP", "CABLE_HOLE"));
        assertEquals(2, service.pageProducts("full", request, false).total());
    }

    @Test
    void mergesDerivedMaterialsWithVariantMaterialTextInFacetsAndFilters() {
        var sofa = product("P4", "真皮沙发", "棕色", "", "头层牛皮", "2100");
        var fauxLeather = product("P5", "仿皮办公椅", "灰色", "", "西皮", "600");
        when(gateway.listFilterProducts("full", false)).thenReturn(List.of(managerDesk(), sofa, fauxLeather));

        var request = new CatalogProductPageRequest();
        var page = service.pageProducts("full", request, false);
        var materialOptions = page.facets().groups().get("materials");
        assertTrue(materialOptions.stream().anyMatch(option -> option.code().equals("真皮")
            && option.label().equals("真皮") && option.count() == 1));
        assertTrue(materialOptions.stream().anyMatch(option -> option.code().equals("头层牛皮")));
        assertTrue(materialOptions.stream().noneMatch(option -> option.code().equals("仿皮")));

        request.setMaterials(List.of("真皮"));
        request.validate();
        var filtered = service.pageProducts("full", request, false);
        assertEquals(1, filtered.total());
        assertEquals("P4", filtered.rows().getFirst().getRspuId());

        request.setMaterials(List.of("PB"));
        assertEquals("P1", service.pageProducts("full", request, false).rows().getFirst().getRspuId());
    }

    @Test
    void validatesExtendedFilterCodesAndRelaxedPageSizeLimit() {
        var request = new CatalogProductPageRequest();
        request.setSize(500);
        request.setSpaceTypes(List.of("LIVING", "DINING", "STUDY", "BEDROOM",
            "COMMERCIAL", "MEDICAL", "VILLA", "SPECIAL", "UNSPECIFIED"));
        request.setProductTypes(List.of("FILE_CABINET", "COUNTER", "COFFEE_TABLE", "BED", "UNCLASSIFIED"));
        request.setFeatures(List.of("CABLE_HOLE", "UPHOLSTERED_SEAT", "NAP", "TABLE_TOP", "LEISURE",
            "MODULAR", "TUCK_UNDER_DESK", "FOLDABLE", "SPACE_SAVING"));
        assertDoesNotThrow(request::validate);

        request.setSize(501);
        assertThrows(BusinessException.class, request::validate);
        request.setSize(500);
        request.setFeatures(List.of("INVALID_FEATURE"));
        assertThrows(BusinessException.class, request::validate);
    }

    private CatalogFilterProduct managerDesk() {
        return product("P1", "1.4米主管台", "蜜芽胡桃+雅士白", "支撑柜带抽屉，钢脚", "PB", "1200");
    }

    private CatalogFilterProduct fileCabinet() {
        return product("P2", "2米文件柜", "纳柯", "高柜", "PB", "1400");
    }

    private CatalogFilterProduct unknownWorkstation() {
        var product = product("P3", "1.2米双人位", "雅士白", "", "WO", "1400");
        product.summary().setStatus("discontinued");
        return product;
    }

    private CatalogFilterProduct product(String id, String name, String color, String description,
                                         String material, String width) {
        var summary = new ProductListItemDto();
        summary.setRspuId(id);
        summary.setProductName(name);
        summary.setProductLevel("B");
        summary.setColorPrimaryName(color);
        summary.setStatus("active");
        var variant = new ProductDetailDto.Variant();
        variant.setVariantId(id + "-V1");
        variant.setMaterialText(material);
        variant.setWidthMm(new BigDecimal(width));
        variant.setProductLevel("B");
        variant.setStatus("active");
        return new CatalogFilterProduct(summary, description, List.of(variant));
    }
}
