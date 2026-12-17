package com.rsdp.officeproduct.importer.config;

import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.space-structure")
public class SpaceStructureProperties {
    @ToString.Exclude
    private String apiKey;
    private String baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
    private String model = "qwen3-vl-plus";
    private int maxFileBytes = 20 * 1024 * 1024;
    private int maxExtractedTextChars = 100_000;
    private int autoPageLimit = 3;
    private int maxSelectablePages = 100;
    private int maxOcrPages = 10;
    private int pdfDpi = 120;
}
