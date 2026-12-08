package com.rsdp.officeproduct.importer.office.product;

import org.junit.jupiter.api.Test;
import java.util.List;
import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static org.mockito.Mockito.*;

class ProductSyncServiceTest {
    @Test
    void oneConflictDoesNotBlockOtherProductsOrDelayTheEntireJob() {
        var config = new ProductSyncProperties();
        config.setEnabled(true);
        var client = mock(ProductSyncClient.class);
        var store = mock(ProductSyncStore.class);
        var service = new ProductSyncService(config, client, store);
        when(store.beginRun()).thenReturn(true);
        when(store.needsSync(anyString(), anyInt())).thenReturn(true);
        when(client.page(1)).thenReturn(new Page(true, List.of(
            new CatalogItem("P1", 1, "第一件", "TB", "", "M1", null, null, false),
            new CatalogItem("P2", 1, "第二件", "TB", "", "M2", null, null, false)), false));
        when(client.snapshot("P1")).thenThrow(new ProductSyncClient.SyncException("LOCAL_MODEL_CONFLICT"));
        service.syncOnce();
        verify(store).failedProduct("P1", "LOCAL_MODEL_CONFLICT");
        verify(client).snapshot("P2");
        verify(store).finishRun(false, "PRODUCTS_PENDING_RETRY");
    }

    @Test
    void disabledAndBackedOffJobsDoNotContactSource() {
        var config = new ProductSyncProperties();
        var client = mock(ProductSyncClient.class);
        var store = mock(ProductSyncStore.class);
        var service = new ProductSyncService(config, client, store);
        service.syncOnce();
        verifyNoInteractions(client, store);
        config.setEnabled(true);
        when(store.beginRun()).thenReturn(false);
        service.syncOnce();
        verifyNoInteractions(client);
    }

    @Test
    void wrongSourceWorkspaceStopsBeforeAnyProductWrite() {
        var config = new ProductSyncProperties();
        config.setEnabled(true);
        var client = mock(ProductSyncClient.class);
        var store = mock(ProductSyncStore.class);
        var service = new ProductSyncService(config, client, store);
        when(store.beginRun()).thenReturn(true);
        doThrow(new ProductSyncClient.SyncException("SOURCE_WORKSPACE_MISMATCH")).when(client).verifyWorkspace();
        service.syncOnce();
        verify(store, never()).apply(any());
        verify(store).finishRun(true, "SOURCE_WORKSPACE_MISMATCH");
        verify(client, never()).page(anyInt());
    }

    @Test
    void sourceServerFailureBacksOffInsteadOfRequestingEveryProduct() {
        var config = new ProductSyncProperties();
        config.setEnabled(true);
        var client = mock(ProductSyncClient.class);
        var store = mock(ProductSyncStore.class);
        var service = new ProductSyncService(config, client, store);
        when(store.beginRun()).thenReturn(true);
        when(store.needsSync(anyString(), anyInt())).thenReturn(true);
        when(client.page(1)).thenReturn(new Page(true, List.of(
            new CatalogItem("P1", 1, "第一件", "TB", "", "M1", null, null, false),
            new CatalogItem("P2", 1, "第二件", "TB", "", "M2", null, null, false)), false));
        when(client.snapshot("P1")).thenThrow(new ProductSyncClient.SyncException("SOURCE_HTTP_503"));
        service.syncOnce();
        verify(store).finishRun(true, "SOURCE_HTTP_503");
        verify(client, never()).snapshot("P2");
    }
}
