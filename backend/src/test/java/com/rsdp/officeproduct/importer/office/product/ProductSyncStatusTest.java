package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import org.junit.jupiter.api.Test;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ProductSyncStatusTest {
    private LocalProductController controller(LocalProductService products, ProductSyncStore store) {
        var config = new ProductSyncProperties();
        config.setWorkspaceId("W");
        return new LocalProductController(products, mock(LocalProductWorkbook.class), mock(LocalProductImportAssistant.class),
            mock(WorkbookPreviewCache.class), mock(LocalProductImportHistory.class), store, config);
    }

    @Test
    void anotherWorkspaceCannotReadSyncStatus() {
        var products = mock(LocalProductService.class);
        var store = mock(ProductSyncStore.class);
        var user = new OfficeUser();
        user.setWorkspaceId("OTHER");
        when(products.requireWriter()).thenReturn(user);
        assertEquals(Map.of("enabled", false), controller(products, store).syncStatus().getData());
        verifyNoInteractions(store);
    }

    @Test
    void callerMustHaveProductWritePermission() {
        var products = mock(LocalProductService.class);
        var store = mock(ProductSyncStore.class);
        when(products.requireWriter()).thenThrow(new AccessDeniedException("当前账号没有商品录入权限"));
        assertThrows(AccessDeniedException.class, () -> controller(products, store).syncStatus());
        verifyNoInteractions(store);
    }

    @Test
    void authorizedWorkspaceReadsStatus() {
        var products = mock(LocalProductService.class);
        var store = mock(ProductSyncStore.class);
        var user = new OfficeUser();
        user.setWorkspaceId("W");
        when(products.requireWriter()).thenReturn(user);
        when(store.status()).thenReturn(Map.of("enabled", true));
        assertEquals(Map.of("enabled", true), controller(products, store).syncStatus().getData());
    }
}
