package com.rsdp.officeproduct.importer.config;

import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.open-ai-gateway")
public class OpenAiGatewayProperties {
    private String baseUrl;
    @ToString.Exclude
    private String apiKey;
    private String defaultBaseUrl;

    public Connection connection() {
        return new Connection(baseUrl, apiKey).withDefaultBaseUrl(defaultBaseUrl);
    }

    public Connection resolve(Connection override) {
        return override.baseUrl().isEmpty() && override.apiKey().isEmpty() ? connection() : override;
    }
}
