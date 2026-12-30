package com.rsdp.officeproduct.importer.service.vision;

import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;

public final class VisionFailure extends BusinessException {
    private final ObjectNode report;

    public VisionFailure(String reason, ObjectNode report) {
        super(reason);
        this.report = report.put("reason", reason);
    }

    public ObjectNode report() { return report; }
}
