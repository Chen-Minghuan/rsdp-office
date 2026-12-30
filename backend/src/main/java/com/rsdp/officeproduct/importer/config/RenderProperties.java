package com.rsdp.officeproduct.importer.config;

import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.render", ignoreUnknownFields = false)
public class RenderProperties {
    private List<ModelConfig> dashscope = new ArrayList<>();
    private List<ModelConfig> minimax = new ArrayList<>();
    private List<ModelConfig> ttapi = new ArrayList<>();
    @Deprecated
    private List<ModelConfig> gemini = new ArrayList<>();
    private List<ModelConfig> openAi = new ArrayList<>();
    private String storageDirectory = "uploads/render-previews";
    private ProductAgent productAgent = new ProductAgent();
    private GeometryAudit geometryAudit = new GeometryAudit();
    private ProductHotspots productHotspots = new ProductHotspots();
    private Scheduler scheduler = new Scheduler();

    @Data
    public static class Scheduler {
        private int maxConcurrency = 6;
        private int defaultModelConcurrency = 2;
        private int queueCapacity = 10;
        private int queueTimeoutSeconds = 900;
    }

    public record Connection(String baseUrl, String apiKey) {
        public Connection {
            baseUrl = baseUrl == null ? "" : baseUrl.strip().replaceAll("/+$", "");
            apiKey = apiKey == null ? "" : apiKey.strip();
        }

        @Override public String toString() { return "Connection[redacted]"; }

        public boolean validHttps() {
            try {
                var uri = java.net.URI.create(baseUrl);
                return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                    && uri.getQuery() == null && uri.getFragment() == null;
            } catch (IllegalArgumentException invalid) {
                return false;
            }
        }
    }

    @Data
    public static class ModelConfig {
        private String modelId;
        private String modelName;
        private String modelLabel;
        @ToString.Exclude
        private String apiKey;
        private String baseUrl;
        private String defaultBaseUrl;
        private Connection legacyConnection;
        private Set<String> allowedImageHosts = Set.of();
        private boolean enabled = true;
        private String alternateFormat;
        private String sampleGroup;
        private Integer maxReferences;
        private Integer maxConcurrency;
        private Boolean decoration;
        private Boolean decorProducts;
        private Boolean preserveLayout;
        private Boolean instanceAudit;
        private Boolean seed;

        public Connection connection() {
            var selected = new Connection(baseUrl, apiKey);
            if (selected.baseUrl().isEmpty() && selected.apiKey().isEmpty() && legacyConnection != null) {
                selected = legacyConnection;
            }
            return selected.baseUrl().isEmpty() && defaultBaseUrl != null
                ? new Connection(defaultBaseUrl, selected.apiKey()) : selected;
        }
    }

    @Data
    public static class ProductHotspots {
        private String modelId = "";
        private String reasoningEffort = "medium";
        private double minIou = .35;
        private double maxCenterOffset = .35;
        private double minAreaRatio = .4;
        private double maxAreaRatio = 2.5;
        private double duplicateIou = .90;
        private int denseThreshold = 12;
        private int maxRegionRequests = 2;
        private double regionPadding = .15;
    }

    @Data
    public static class GeometryAudit {
        private double centerPassRatio = .04;
        private double centerFailRatio = .10;
        private double iouPass = .45;
        private double iouFail = .20;
        private double minDetectionConfidence = .65;
        private double roomIouPass = .75;
    }

    @Data
    public static class ProductAgent {
        /** Application configuration enables the experiment explicitly; tests remain static by default. */
        private boolean enabled = false;
        /** Avoid a long sequence of first-time visual calls in the synchronous experiment endpoint. */
        private int maxNewProductsPerRender = 4;
        private int maxCachedProfileBytes = 1_000_000;
    }
}
