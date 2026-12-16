package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.dto.response.ProductDetailDto;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.office.service.CurrentUserService;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogAccess;
import com.rsdp.officeproduct.importer.office.service.OfficeCatalogLinks;
import com.rsdp.officeproduct.importer.office.service.SharedCatalogService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.time.LocalDateTime;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/** 商品记录时间戳随本地商品维护权限返回。 */
class ProductQueryServiceRecordsVisibilityTest {
    private static final LocalDateTime CREATED = LocalDateTime.of(2026, 11, 20, 9, 30);
    private static final LocalDateTime UPDATED = LocalDateTime.of(2026, 11, 26, 15, 0);

    private final ObjectMapper json = new ObjectMapper().findAndRegisterModules();
    private final RsdpCatalogGateway gateway = mock(RsdpCatalogGateway.class);
    private final SharedCatalogService shared = mock(SharedCatalogService.class);
    private final OfficeCatalogAccess access = mock(OfficeCatalogAccess.class);
    private final CurrentUserService users = mock(CurrentUserService.class);
    private final ProductQueryService service = new ProductQueryService(gateway,
        mock(CatalogProductFilterService.class), shared, access, mock(LocalProductService.class), users,
        mock(OfficeCatalogLinks.class));

    @ParameterizedTest
    @CsvSource({
        "DEALER,     false, false, true",
        "DATA_ENTRY, true,  false, true",
        "USER,       true,  false, false",
        "USER,       true,  true,  true",
        "USER,       false, false, false",
        "ADMIN,      false, false, false",
    })
    void sharesRecordsWithAuthorizedWriters(String role, boolean productEntry, boolean factoryEntry, boolean visible) {
        OfficeUser user = new OfficeUser();
        user.setWorkspaceId("WORKSPACE");
        user.setRole(role);
        user.setProductEntryEnabled(productEntry);
        when(users.currentUser()).thenReturn(user);
        when(users.hasFactoryProductEntry(user)).thenReturn(factoryEntry);
        when(access.capabilities()).thenReturn(new OfficeCatalogAccess.Capabilities(false));
        when(shared.resolveViewMode()).thenReturn("full");
        when(gateway.inView("RSPU-1", "full")).thenReturn(true);
        when(gateway.getProductDetail("RSPU-1")).thenReturn(detail());

        ProductDetailDto result = service.getProduct("RSPU-1");

        assertThat(result.getCreatedAt()).isEqualTo(visible ? CREATED : null);
        assertThat(result.getUpdatedAt()).isEqualTo(visible ? UPDATED : null);
        assertThat(result.getDeletedAt()).isEqualTo(visible ? UPDATED : null);
        assertThat(result.getVariants()).singleElement().satisfies(variant -> {
            assertThat(variant.getCreatedAt()).isEqualTo(visible ? CREATED : null);
            assertThat(variant.getUpdatedAt()).isEqualTo(visible ? UPDATED : null);
        });
        assertThat(result.getImages()).singleElement().satisfies(image ->
            assertThat(image.getCreatedAt()).isEqualTo(visible ? CREATED : null));
        if (!visible) {
            var body = json.valueToTree(result);
            assertThat(body.at("/variants/0/createdAt").isMissingNode() || body.at("/variants/0/createdAt").isNull()).isTrue();
            assertThat(body.at("/variants/0/updatedAt").isMissingNode() || body.at("/variants/0/updatedAt").isNull()).isTrue();
            assertThat(body.at("/images/0/createdAt").isMissingNode() || body.at("/images/0/createdAt").isNull()).isTrue();
        }
        assertThat(result.getProductName()).isEqualTo("茶水柜");
    }

    @Test
    void hidesRecordsWhenNoWorkspaceAccountIsSignedIn() {
        when(users.currentUser()).thenReturn(null);
        when(access.capabilities()).thenReturn(new OfficeCatalogAccess.Capabilities(false));
        when(shared.resolveViewMode()).thenReturn("full");
        when(gateway.inView("RSPU-1", "full")).thenReturn(true);
        when(gateway.getProductDetail("RSPU-1")).thenReturn(detail());

        assertThat(service.getProduct("RSPU-1").getCreatedAt()).isNull();
    }

    private ProductDetailDto detail() {
        ProductDetailDto dto = new ProductDetailDto();
        dto.setRspuId("RSPU-1");
        dto.setProductName("茶水柜");
        dto.setCreatedAt(CREATED);
        dto.setUpdatedAt(UPDATED);
        dto.setDeletedAt(UPDATED);

        var variant = new ProductDetailDto.Variant();
        variant.setVariantId("VAR-1");
        variant.setCreatedAt(CREATED);
        variant.setUpdatedAt(UPDATED);
        dto.getVariants().add(variant);

        var image = new ProductDetailDto.Image();
        image.setImageId("IMG-1");
        image.setCreatedAt(CREATED);
        dto.getImages().add(image);
        return dto;
    }
}
