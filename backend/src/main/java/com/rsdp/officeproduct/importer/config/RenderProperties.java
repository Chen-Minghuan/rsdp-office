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
    /** @deprecated New render model configuration belongs under providers. Kept for legacy clients and tests. */
    @Deprecated
    @ToString.Exclude
    private String apiKey;
    /** @deprecated New render model configuration belongs under providers. */
    @Deprecated
    private String baseUrl = "https://dashscope.aliyuncs.com/api/v1";
    private MiniMax miniMax = new MiniMax();
    private Ttapi ttapi = new Ttapi();
    private Map<String, Provider> providers = new LinkedHashMap<>();
    private String storageDirectory = "uploads/render-previews";
    private ProductAgent productAgent = new ProductAgent();
    private GeometryAudit geometryAudit = new GeometryAudit();

    public Connection connection(String format) {
        Provider configured = providers.get(format);
        if (configured != null) {
            return configured.connection(format);
        }
        return switch (format) {
            case "qwen" -> new Connection("dashscope", baseUrl, apiKey);
            case "minimax" -> new Connection("minimax", miniMax.getBaseUrl(), miniMax.getApiKey());
            case "ttapi", "gemini", "openAI", "openai" -> new Connection(ttapi.getProtocol(), ttapi.getBaseUrl(), ttapi.getApiKey());
            default -> null;
        };
    }

    public record Connection(String protocol, String baseUrl, String apiKey) {
        public Connection {
            protocol = protocol == null ? "" : protocol.strip().toLowerCase(java.util.Locale.ROOT);
            baseUrl = baseUrl == null ? "" : baseUrl.strip().replaceAll("/+$", "");
            apiKey = apiKey == null ? "" : apiKey.strip();
        }

        @Override public String toString() { return "Connection[protocol=" + protocol + "]"; }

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
        @Deprecated private String protocol;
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

        public Connection connection(String format) {
            String selected = format == null ? protocol : format;
            if (selected == null || selected.isBlank()) selected = "";
            return new Connection(selected, baseUrl, apiKey);
        }
        @Deprecated public Connection connection() { return connection(protocol); }
    }

    @Data
    public static class MiniMax {
        @ToString.Exclude
        private String apiKey;
        private String baseUrl = "https://api.minimax.cn/v1";
    }

    @Data
    public static class Ttapi {
        @ToString.Exclude
        private String apiKey;
        private String baseUrl = "https://ai2.tokenspace.net.cn";
        /** auto: official TTAPI hosts use gemini native jobs, other relays use openAI compatible requests. */
        private String protocol = "auto";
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
