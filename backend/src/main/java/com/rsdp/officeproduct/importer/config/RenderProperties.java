package com.rsdp.officeproduct.importer.config;

import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import java.util.LinkedHashMap;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.render")
public class RenderProperties {
    private Map<String, Provider> providers = new LinkedHashMap<>();
    private String storageDirectory = "uploads/render-previews";
    private ProductAgent productAgent = new ProductAgent();
    private GeometryAudit geometryAudit = new GeometryAudit();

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
    public static class Provider {
        @ToString.Exclude
        private String apiKey;
        private String baseUrl;
        private List<String> models = new ArrayList<>();
        private boolean enabled = true;
        private String alternateFormat;
        private String sampleGroup;
        private Integer maxReferences;
        private Boolean decoration;
        private Boolean decorProducts;
        private Boolean preserveLayout;
        private Boolean instanceAudit;
        private Boolean seed;

        public Connection connection() { return new Connection(baseUrl, apiKey); }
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
