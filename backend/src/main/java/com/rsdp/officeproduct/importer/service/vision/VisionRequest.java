package com.rsdp.officeproduct.importer.service.vision;

import java.util.List;
import java.util.Locale;

public record VisionRequest(String prompt, List<byte[]> pngImages, int maxTokens, double temperature, String reasoningEffort) {
    public VisionRequest {
        pngImages = List.copyOf(pngImages);
        reasoningEffort = normalizeReasoningEffort(reasoningEffort);
    }

    public static String normalizeReasoningEffort(String value) {
        return value == null || value.isBlank() ? "off" : value.strip().toLowerCase(Locale.ROOT);
    }

    @Override public String toString() { return "VisionRequest[images=" + pngImages.size() + ", maxTokens=" + maxTokens + "]"; }
}
