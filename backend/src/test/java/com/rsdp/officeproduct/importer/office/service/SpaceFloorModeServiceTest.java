package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

class SpaceFloorModeServiceTest {
    private OfficeDesignFloorMapper floorMapper;
    private SpaceFloorModeService service;
    private OfficeDesignFloor floor;

    @BeforeEach
    void setup() {
        floorMapper = mock(OfficeDesignFloorMapper.class);
        service = new SpaceFloorModeService(floorMapper);
        floor = new OfficeDesignFloor();
        floor.setFloorId("OFLR-1");
        floor.setSpaceMode("UNDECIDED");
        when(floorMapper.selectById("OFLR-1")).thenReturn(floor);
        when(floorMapper.updateSpaceMode(eq("OFLR-1"), anyString(), any())).thenAnswer(call -> {
            floor.setSpaceMode(call.getArgument(1));
            return 1;
        });
    }

    @Test
    void marksModesOnlyFromUndecided() {
        service.markDocumentManual("OFLR-1");
        assertEquals("DOCUMENT_MANUAL", floor.getSpaceMode());

        service.markDrawingRecognition("OFLR-1");
        assertEquals("DOCUMENT_MANUAL", floor.getSpaceMode(), "已选模式不被后续标记覆盖");
        verify(floorMapper, times(1)).updateSpaceMode(eq("OFLR-1"), eq("DOCUMENT_MANUAL"), any());
        verify(floorMapper, never()).updateById(any(OfficeDesignFloor.class));
    }

    @Test
    void rejectsDrawingUploadForDocumentManualFloor() {
        floor.setSpaceMode("DOCUMENT_MANUAL");

        BusinessException error = assertThrows(BusinessException.class,
            () -> service.requireDrawingAllowed("OFLR-1"));

        assertTrue(error.getMessage().contains("不能再上传图纸"));
        assertTrue(error.getMessage().contains("清空楼层数据"));
        verify(floorMapper, never()).updateById(any(OfficeDesignFloor.class));
    }

    @Test
    void resetModeRestoresUndecidedAndAllowsDrawingAgain() {
        floor.setSpaceMode("DOCUMENT_MANUAL");

        service.resetMode("OFLR-1");

        assertEquals("UNDECIDED", floor.getSpaceMode());
        verify(floorMapper).updateSpaceMode(eq("OFLR-1"), eq("UNDECIDED"), any());
        service.requireDrawingAllowed("OFLR-1");
    }

    @Test
    void allowsDrawingForUndecidedAndRecognitionFloors() {
        service.requireDrawingAllowed("OFLR-1");
        floor.setSpaceMode("DRAWING_RECOGNITION");
        service.requireDrawingAllowed("OFLR-1");
    }
}
