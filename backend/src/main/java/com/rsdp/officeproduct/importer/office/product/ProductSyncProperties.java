package com.rsdp.officeproduct.importer.office.product;

import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/** Backend-only credentials; this configuration is never returned to the browser. */
@Data
@Component
@ConfigurationProperties(prefix = "rsdp.product-sync")
public class ProductSyncProperties {
    private boolean enabled;
    private String source = "office-test";
    private String baseUrl = "";
    private String username = "";
    @ToString.Exclude
    private String password = "";
    private String workspaceId = "";
    private String localUsername = "";
    private long delayMs = 20_000;
}
