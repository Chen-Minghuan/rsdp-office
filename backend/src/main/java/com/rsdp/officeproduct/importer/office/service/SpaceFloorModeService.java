package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignFloor;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignFloorMapper;
import org.springframework.stereotype.Service;
import org.springframework.util.StringUtils;

import java.time.LocalDateTime;

@Service
public class SpaceFloorModeService {
    public static final String UNDECIDED = "UNDECIDED";
    public static final String DOCUMENT_MANUAL = "DOCUMENT_MANUAL";
    public static final String DRAWING_RECOGNITION = "DRAWING_RECOGNITION";

    private final OfficeDesignFloorMapper floorMapper;

    public SpaceFloorModeService(OfficeDesignFloorMapper floorMapper) {
        this.floorMapper = floorMapper;
    }

    public String modeOf(String floorId) {
        OfficeDesignFloor floor = requireFloor(floorId);
        return StringUtils.hasText(floor.getSpaceMode()) ? floor.getSpaceMode() : UNDECIDED;
    }

    public void markDocumentManual(String floorId) {
        mark(floorId, DOCUMENT_MANUAL);
    }

    public void markDrawingRecognition(String floorId) {
        mark(floorId, DRAWING_RECOGNITION);
    }

    /** 清空楼层数据后恢复为未选择，让用户可重新选择文档手画或图纸识别。 */
    public void resetMode(String floorId) {
        OfficeDesignFloor floor = requireFloor(floorId);
        floor.setSpaceMode(UNDECIDED);
        floorMapper.updateSpaceMode(floorId, UNDECIDED, LocalDateTime.now());
    }

    public void requireDrawingAllowed(String floorId) {
        if (DOCUMENT_MANUAL.equals(modeOf(floorId))) {
            throw new BusinessException("当前楼层已选择文档手画空间，不能再上传图纸；如需识别，请清空楼层数据后重选");
        }
    }

    private void mark(String floorId, String targetMode) {
        OfficeDesignFloor floor = requireFloor(floorId);
        if (!StringUtils.hasText(floor.getSpaceMode()) || UNDECIDED.equals(floor.getSpaceMode())) {
            floor.setSpaceMode(targetMode);
            floorMapper.updateSpaceMode(floorId, targetMode, LocalDateTime.now());
        }
    }

    private OfficeDesignFloor requireFloor(String floorId) {
        OfficeDesignFloor floor = StringUtils.hasText(floorId) ? floorMapper.selectById(floorId) : null;
        if (floor == null) throw new BusinessException("楼层不存在，请先创建项目和楼层");
        return floor;
    }
}
