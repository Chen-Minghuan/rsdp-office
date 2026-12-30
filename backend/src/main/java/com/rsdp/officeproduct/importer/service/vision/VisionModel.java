package com.rsdp.officeproduct.importer.service.vision;

import java.net.URI;
import java.util.Objects;

public interface VisionModel {
    record Settings(String id, String modelName, String label, String protocol, String baseUrl, String apiKey, boolean enabled) {
        public Settings {
            modelName = Objects.toString(modelName, "").strip();
            if (modelName.isEmpty()) throw new IllegalArgumentException("识图模型必须配置 model-name");
            id = id == null || id.isBlank() ? modelName : id.strip();
            if (!id.matches("[A-Za-z0-9_.:/-]{1,64}")) throw new IllegalArgumentException("识图模型 ID 无效");
            label = label == null || label.isBlank() ? modelName : label.strip();
            baseUrl = Objects.toString(baseUrl, "").strip().replaceAll("/+$", "");
            apiKey = Objects.toString(apiKey, "").strip();
        }

        boolean available() {
            if (!enabled || apiKey.isBlank()) return false;
            try {
                var uri = URI.create(baseUrl);
                return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && uri.getQuery() == null && uri.getFragment() == null;
            } catch (IllegalArgumentException invalid) {
                return false;
            }
        }

        @Override public String toString() { return "VisionModel[" + protocol + ":" + id + "]"; }
    }

    interface Factory {
        String protocol();
        VisionModel create(Settings settings);
    }

    Settings settings();
    default String id() { return settings().id(); }
    VisionResult recognize(VisionRequest request);
}
