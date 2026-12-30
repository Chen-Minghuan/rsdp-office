package com.rsdp.officeproduct.importer.service.vision;

import com.fasterxml.jackson.databind.node.ObjectNode;

public record VisionResult(ObjectNode content, String model, String providerRequestId, ObjectNode diagnostics) {
    @Override public String toString() { return diagnostics.toString(); }
}
