package com.rsdp.officeproduct.importer.config;

import lombok.Data;
import lombok.ToString;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@Data
@Component
@ConfigurationProperties(prefix = "rsdp.vision")
public class VisionProperties {

    private Map<String, List<ModelConfig>> models = new LinkedHashMap<>();

    @Data
    public static class ModelConfig {
        private String modelId;
        private String modelName;
        private String modelLabel;
        private String baseUrl;
        @ToString.Exclude
        private String apiKey;
        private boolean enabled = true;
        private boolean useSharedOpenAiGateway;
        private boolean layoutReference;
    }

    /**
     * RSDP AI 图纸识别服务地址。
     * 配置时优先调用该接口；为空时使用图纸识别模型网关。
     */
    private String url;

    @ToString.Exclude
    private String apiKey;
    @ToString.Exclude
    private String openAiApiKey;
    private String openAiBaseUrl;
    private String baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1";
    private String model = "qwen3-vl-max";
    private String drawingModel;
    private int maxImageEdge = 3072;
    private int pdfDpi = 144;
    /** Independently locate labels, then ground closed wall regions; independent from dimension calibration. */
    private boolean refineRoomContours = true;
    /** Maximum extra wait for independent room-label grounding after the primary space response. */
    private long labelGroundingGraceMs = 15_000;
}
