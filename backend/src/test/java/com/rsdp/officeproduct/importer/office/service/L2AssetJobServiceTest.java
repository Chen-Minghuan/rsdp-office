package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.dto.L2AssetJobDto;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.test.util.ReflectionTestUtils;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class L2AssetJobServiceTest {
    @ParameterizedTest
    @ValueSource(strings = {"pending", "running", "pipeline_valid", "approved"})
    void reusableStatusesDoNotStartAnotherGeneration(String status) {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        L2AssetJobDto current = new L2AssetJobDto();
        current.setProductId("P1");
        current.setStatus(status);
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(current));

        L2AssetJobService service = spy(new L2AssetJobService(jdbc));
        doReturn(L2AssetJobService.GENERATOR_VERSION).when(service).currentVersion("P1");
        if ("pipeline_valid".equals(status) || "approved".equals(status)) doReturn(true).when(service).hasCurrentAsset("P1");
        assertSame(current, service.enqueue("P1"));

        verify(jdbc).query(anyString(), any(RowMapper.class), any(Object[].class));
        verifyNoMoreInteractions(jdbc);
        service.shutdown();
    }

    @Test
    void previousGeneratorVersionRegeneratesSuccessfulAsset() {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        L2AssetJobDto current = new L2AssetJobDto();
        current.setProductId("P1");
        current.setStatus("pipeline_valid");
        when(jdbc.query(anyString(), any(RowMapper.class), any(Object[].class))).thenReturn(List.of(current));
        L2AssetJobService service = spy(new L2AssetJobService(jdbc));
        doReturn(L2AssetJobService.GENERATOR_VERSION - 1).when(service).currentVersion("P1");
        try {
            service.enqueue("P1");
            verify(jdbc).update(startsWith("insert into office_l2_asset_job"), eq("P1"), eq(L2AssetJobService.GENERATOR_VERSION));
        } finally {
            service.shutdown();
        }
    }

    @Test
    void assetReuseRequiresActualGlbFile() throws Exception {
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        L2AssetJobService service = new L2AssetJobService(jdbc);
        try {
            Path root = (Path) ReflectionTestUtils.getField(service, "assetRoot");
            Path directory = root.resolve("K1");
            Files.createDirectories(directory);
            Files.writeString(directory.resolve("asset.json"), "{\"productId\":\"P1\",\"key\":\"K1\",\"generatorVersion\":" + L2AssetJobService.GENERATOR_VERSION + "}");
            assertFalse(service.hasAsset("P1"), "只有元数据、缺少 GLB 时不能复用成功状态");
            Files.write(directory.resolve("K1.glb"), new byte[]{1});
            assertTrue(service.hasAsset("P1"), "元数据和实际 GLB 都存在时才复用");
        } finally {
            service.shutdown();
        }
    }
}
