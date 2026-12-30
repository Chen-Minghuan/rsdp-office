package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.FavoriteSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Bundle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Item;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Save;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.SavedItem;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductDto;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Detail;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Summary;
import com.rsdp.officeproduct.importer.office.product.LocalProductModels.Variant;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import org.junit.jupiter.api.Test;

import java.math.BigDecimal;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.*;

class OfficeProductBundleServiceTest {

    private final OfficeProductBundleMapper bundles = mock(OfficeProductBundleMapper.class);
    private final CurrentUserService users = mock(CurrentUserService.class);
    private final OfficeService office = mock(OfficeService.class);
    private final LocalProductService localProducts = mock(LocalProductService.class);
    private final ObjectMapper json = new ObjectMapper();
    private final OfficeProjectAccessService projectAccess = mock(OfficeProjectAccessService.class);
    private final OfficeFavoriteService favoriteFolders = mock(OfficeFavoriteService.class);
    private final OfficeFavoriteTagService favoriteTags = mock(OfficeFavoriteTagService.class);
    private final OfficeProductBundleService service = new OfficeProductBundleService(
        bundles, users, projectAccess, favoriteFolders, favoriteTags, office, localProducts, json);

    @Test
    void saveKeepsInvalidExistingItemsAndValidatesOnlyNewOnes() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        when(office.currentProductVariant("P-OLD", "V1")).thenReturn(null);
        when(office.currentProductVariant("P-NEW", "V1")).thenReturn(product("P-NEW", "新商品", "新规格"));
        when(bundles.update(any())).thenReturn(1);

        Bundle result = service.save("B1", new Save("组合", 1, List.of(item("P-OLD"), item("P-NEW"))));

        assertEquals(2, result.items().size());
        assertEquals("旧茶几", result.items().get(0).name(), "失效旧条目保留原展示信息");
        assertEquals("新商品", result.items().get(1).name());
        assertFalse(result.items().get(0).available());
        assertNull(result.items().get(0).unitPrice());
        assertTrue(result.items().get(1).available());
        assertNull(result.items().get(1).unitPrice());
    }

    @Test
    void saveRejectsInvalidNewItem() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        when(office.currentProductVariant("P-BAD", "V1")).thenReturn(null);

        assertThrows(BusinessException.class,
            () -> service.save("B1", new Save("组合", 1, List.of(item("P-BAD")))));
    }

    @Test
    void saveRefreshesValidExistingItem() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        var current = product("P-OLD", "最新名称", "最新规格");
        current.setPrice(new BigDecimal("588.00"));
        when(office.currentProductVariant("P-OLD", "V1")).thenReturn(current);
        when(bundles.update(any())).thenReturn(1);

        Bundle result = service.save("B1", new Save("组合", 1, List.of(item("P-OLD"))));

        assertEquals("最新名称", result.items().get(0).name());
        assertEquals(current.getPrice(), result.items().getFirst().unitPrice());
    }

    @Test
    void localPriceTracksTheSelectedVariantWithoutPersistingIt() throws Exception {
        authenticate();
        String localId = "OFFICE-LOCAL-L1";
        String snapshot = savedItemJson(localId, "V1", "旧名称", "旧规格");
        previousRow("B1", 1, snapshot);
        when(bundles.list("U1")).thenReturn(List.of(new OfficeProductBundleMapper.Row("B1", "U1", "组合", 1, snapshot)));
        when(bundles.update(any())).thenReturn(1);
        var summary = new Summary("L1", 2, "矮柜", "FC", "F", "M");
        var cheaper = new Variant("V2", "小规格", null, null, null, null, null, null, new BigDecimal("3300.00"));
        var selected = new Variant("V1", "1800×400×800", null, null, null, null, null, null, new BigDecimal("4461.00"));
        var repriced = new Variant("V1", selected.name(), null, null, null, null, null, null, new BigDecimal("4500.00"));
        when(localProducts.detail("L1")).thenReturn(
            new Detail(summary, List.of(cheaper, selected), List.of(), false),
            new Detail(summary, List.of(cheaper, repriced), List.of(), false));

        assertEquals(selected.referencePrice(), service.list().getFirst().items().getFirst().unitPrice());
        var saved = service.save("B1", new Save("组合", 1, List.of(item(localId)))).items().getFirst();
        assertEquals(repriced.referencePrice(), saved.unitPrice());
        var write = org.mockito.ArgumentCaptor.forClass(OfficeProductBundleMapper.Row.class);
        verify(bundles).update(write.capture());
        assertFalse(json.readTree(write.getValue().itemsJson()).get(0).has("unitPrice"));
    }

    @Test
    void saveRejectsStaleRevision() throws Exception {
        authenticate();
        previousRow("B1", 2, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        when(office.currentProductVariant("P-OLD", "V1")).thenReturn(product("P-OLD", "名称", "规格"));
        when(bundles.update(any())).thenReturn(0);

        assertThrows(BusinessException.class,
            () -> service.save("B1", new Save("组合", 1, List.of(item("P-OLD")))));
    }

    @Test void renameAndListCannotRevealAnotherWorkspaceSnapshot() throws Exception {
        authenticate();
        String localId = "OFFICE-LOCAL-LOCAL-A";
        String secret = savedItemJson(localId, "V1", "工作区A保密商品", "保密材质");
        previousRow("B1", 1, secret);
        when(bundles.list("U1")).thenReturn(List.of(new OfficeProductBundleMapper.Row("B1", "U1", "组合", 1, secret)));
        when(localProducts.detail("LOCAL-A")).thenThrow(new BusinessException(404, "商品不存在"));
        when(bundles.update(any())).thenReturn(1);
        var listed = service.list().getFirst().items().getFirst();
        var renamed = service.save("B1", new Save("改名", 1, List.of(item(localId)))).items().getFirst();
        for (var result : List.of(listed, renamed)) {
            assertEquals(localId, result.rspuId());
            assertNull(result.name()); assertNull(result.variant()); assertNull(result.imageUrl());
            assertNull(result.unitPrice());
            assertFalse(result.available());
        }
        var write = org.mockito.ArgumentCaptor.forClass(OfficeProductBundleMapper.Row.class);
        verify(bundles).update(write.capture());
        assertFalse(write.getValue().itemsJson().contains("保密"));
        assertThrows(BusinessException.class, () -> service.save("NEW", new Save("新组合", 0, List.of(item(localId)))));
    }

    @Test void unavailableVisibleLocalVariantKeepsAuthorizedNameAndExplicitFlag() throws Exception {
        authenticate();
        String localId = "OFFICE-LOCAL-L1";
        previousRow("B1", 1, savedItemJson(localId, "V1", "旧名称", "旧规格"));
        when(localProducts.detail("L1")).thenReturn(new com.rsdp.officeproduct.importer.office.product.LocalProductModels.Detail(
            new com.rsdp.officeproduct.importer.office.product.LocalProductModels.Summary("L1", 2, "当前可见商品", "C", "F", "M"),
            List.of(), List.of(), false));
        when(bundles.update(any())).thenReturn(1);
        var item = service.save("B1", new Save("组合", 1, List.of(new Item(localId, "V1", 2)))).items().getFirst();
        assertFalse(item.available());
        assertEquals("当前可见商品", item.name());
        assertEquals("旧规格", item.variant());
        assertEquals(2, item.quantity());
    }

    @Test void listRechecksLegacySnapshotsAndDeduplicatesReferencedVariants() throws Exception {
        authenticate();
        String legacy = "[{\"rspuId\":\"OLD\",\"variantId\":\"V1\",\"quantity\":1,\"name\":\"旧商品\",\"variant\":\"旧规格\",\"imageUrl\":null}]";
        when(bundles.list("U1")).thenReturn(List.of(
            new OfficeProductBundleMapper.Row("B1", "U1", "一组", 1, legacy),
            new OfficeProductBundleMapper.Row("B2", "U1", "二组", 1, legacy)));
        when(office.currentProductVariant("OLD", "V1")).thenReturn(null);
        var result = service.list();
        assertFalse(result.getFirst().items().getFirst().available());
        assertEquals("旧商品", result.getFirst().items().getFirst().name());
        verify(office, times(1)).currentProductVariant("OLD", "V1");
        verify(bundles, never()).update(any());
    }

    @Test void accessDeniedExistingLocalItemIsRedactedButNewOneStillRejected() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("OFFICE-LOCAL-L1", "V1", "旧名称", "旧规格"));
        when(localProducts.detail("L1")).thenThrow(new com.rsdp.officeproduct.importer.common.AccessDeniedException("未分配工作区"));
        when(bundles.update(any())).thenReturn(1);
        var result = service.save("B1", new Save("改名", 1, List.of(item("OFFICE-LOCAL-L1")))).items().getFirst();
        assertNull(result.name()); assertFalse(result.available());
        assertThrows(com.rsdp.officeproduct.importer.common.AccessDeniedException.class,
            () -> service.save("NEW", new Save("新增", 0, List.of(item("OFFICE-LOCAL-L1")))));
    }

    @Test
    void favoritesPersistIndependentlyAndSurviveOrdinarySave() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        when(office.currentProductVariant("P-OLD", "V1")).thenReturn(product("P-OLD", "名称", "规格"));
        when(bundles.update(any())).thenReturn(1);
        when(bundles.listFavorites("U1")).thenReturn(List.of(
            new OfficeProductBundleMapper.FavoriteRow("B1", "PERSONAL", ""),
            new OfficeProductBundleMapper.FavoriteRow("B1", "PROJECT", "PROJECT-A")));

        var personal = service.setFavorite("B1", new FavoriteSave("PERSONAL", null, true));
        assertTrue(personal.selected());
        verify(bundles).addFavorite("B1", "U1", "PERSONAL", "");
        verifyNoInteractions(projectAccess);

        var project = service.setFavorite("B1", new FavoriteSave("PROJECT", "PROJECT-A", true));
        assertEquals("PROJECT-A", project.projectId());
        verify(projectAccess).requireMember("PROJECT-A");
        verify(bundles).addFavorite("B1", "U1", "PROJECT", "PROJECT-A");

        var saved = service.save("B1", new Save("改名", 1, List.of(item("P-OLD"))));
        assertTrue(saved.personalFavorite());
        assertEquals(List.of("PROJECT-A"), saved.projectFavoriteIds());
        assertEquals(2, saved.revision(), "收藏不额外消耗组合 revision");
    }

    @Test
    void listReturnsFavoriteStateAndRejectsAnotherUsersBundle() throws Exception {
        authenticate();
        previousRow("B1", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"));
        when(bundles.list("U1")).thenReturn(List.of(new OfficeProductBundleMapper.Row(
            "B1", "U1", "组合", 1, savedItemJson("P-OLD", "V1", "旧茶几", "旧规格"))));
        when(bundles.listFavorites("U1")).thenReturn(List.of(
            new OfficeProductBundleMapper.FavoriteRow("B1", "PERSONAL", ""),
            new OfficeProductBundleMapper.FavoriteRow("B1", "PROJECT", "PROJECT-A"),
            new OfficeProductBundleMapper.FavoriteRow("B1", "PROJECT", "PROJECT-B")));
        var listed = service.list().getFirst();
        assertTrue(listed.personalFavorite());
        assertEquals(List.of("PROJECT-A", "PROJECT-B"), listed.projectFavoriteIds());

        when(bundles.findById("OTHER", "U1")).thenReturn(null);
        assertThrows(BusinessException.class,
            () -> service.setFavorite("OTHER", new FavoriteSave("PERSONAL", null, true)));
        verify(bundles, never()).addFavorite(eq("OTHER"), anyString(), anyString(), anyString());
    }

    @Test
    void bundleFavoriteFoldersUseSharedOwnershipValidationAndCancelCleanly() {
        authenticate();
        previousRow("B1", 1, "[]");
        when(favoriteFolders.requireOwnedFolderIds(List.of("F1"))).thenReturn(List.of("F1"));

        assertEquals(List.of("F1"), service.saveFavoriteFolders("B1", List.of("F1")));
        verify(bundles).addFavorite("B1", "U1", "PERSONAL", "");
        verify(bundles).addFavoriteFolder("B1", "U1", "F1");

        when(favoriteFolders.requireOwnedFolderIds(List.of())).thenReturn(List.of());
        assertEquals(List.of(), service.saveFavoriteFolders("B1", List.of()));
        verify(bundles).removeFavorite("B1", "U1", "PERSONAL", "");
        verify(bundles, times(2)).deleteFavoriteFolders("B1", "U1");
        verify(favoriteTags).remove(OfficeFavoriteTagService.BUNDLE, "B1");
    }

    @Test
    void removingPersonalFavoriteAndDeletingBundleCleanIndependentTags() {
        authenticate();
        previousRow("B1", 1, "[]");
        service.setFavorite("B1", new FavoriteSave("PERSONAL", null, false));
        verify(favoriteTags).remove(OfficeFavoriteTagService.BUNDLE, "B1");

        when(bundles.delete("B1", "U1", 1)).thenReturn(1);
        service.delete("B1", 1);
        verify(favoriteTags, times(2)).remove(OfficeFavoriteTagService.BUNDLE, "B1");
    }

    private void authenticate() {
        when(users.authEnabled()).thenReturn(true);
        OfficeUser user = new OfficeUser();
        user.setUserId("U1");
        when(users.currentUser()).thenReturn(user);
    }

    private void previousRow(String bundleId, int revision, String itemsJson) {
        when(bundles.findById(bundleId, "U1"))
            .thenReturn(new OfficeProductBundleMapper.Row(bundleId, "U1", "组合", revision, itemsJson));
    }

    private String savedItemJson(String rspuId, String variantId, String name, String variant) throws Exception {
        return json.writeValueAsString(List.of(new SavedItem(rspuId, variantId, 1, name, variant, null, true, null)));
    }

    private Item item(String rspuId) {
        return new Item(rspuId, "V1", 1);
    }

    private OfficeProductDto product(String rspuId, String name, String variant) {
        OfficeProductDto product = new OfficeProductDto();
        product.setRspuId(rspuId);
        product.setName(name);
        product.setVariant(variant);
        return product;
    }
}
