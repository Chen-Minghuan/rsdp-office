package com.rsdp.officeproduct.importer.service.vision;

import java.util.List;
import java.util.Locale;

public record VisionRequest(String systemPrompt, String prompt, List<byte[]> pngImages, List<String> imageMimeTypes,
                            int maxTokens, double temperature, String reasoningEffort) {
    public VisionRequest {
        systemPrompt = systemPrompt == null ? "" : systemPrompt;
        pngImages = List.copyOf(pngImages);
        imageMimeTypes = imageMimeTypes == null ? List.of() : List.copyOf(imageMimeTypes);
        reasoningEffort = normalizeReasoningEffort(reasoningEffort);
    }

    public static String normalizeReasoningEffort(String value) {
        return value == null || value.isBlank() ? "off" : value.strip().toLowerCase(Locale.ROOT);
    }

    public VisionRequest(String prompt, List<byte[]> pngImages, int maxTokens, double temperature, String reasoningEffort) {
        this("", prompt, pngImages, List.of(), maxTokens, temperature, reasoningEffort);
    }

    @Override public String toString() { return "VisionRequest[images=" + pngImages.size() + ", maxTokens=" + maxTokens + "]"; }
}
