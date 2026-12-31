package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import com.rsdp.officeproduct.importer.service.OfficeDashScopeTransport;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestTemplate;

import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.StringJoiner;

@Component
class LocalProductEmbeddingClient {
    static final String PROFILE = "dashscope-multimodal-v1-1024-jpeg1024-webp";
    private static final String MODEL = "multimodal-embedding-v1";
    private static final int DIMENSIONS = 1024;
    static final int MAX_REFERENCE_BYTES = 10 * 1024 * 1024;
    private final RestTemplate client;
    private final String url;
    private final HttpHeaders headers = new HttpHeaders();

    LocalProductEmbeddingClient(@Value("${rsdp.local-product-vectors.url}") String url,
                                @Value("${rsdp.local-product-vectors.api-key}") String apiKey) {
        var requests = new SimpleClientHttpRequestFactory();
        requests.setConnectTimeout(5_000);
        requests.setReadTimeout(20_000);
        client = apiKey.isBlank() ? null : new RestTemplate(requests);
        this.url = url;
        headers.setBearerAuth(apiKey);
        headers.setContentType(MediaType.APPLICATION_JSON);
    }

    boolean configured() {
        return client != null;
    }

    String text(String value) {
        return embed(Map.of("text", value));
    }

    String image(byte[] bytes) {
        String type = imageType(bytes);
        if ("image/webp".equals(type)) {
            if (bytes.length > 3_000_000) throw new BusinessException("WebP 参考图须不超过 3 MB");
        } else {
            bytes = VisionImagePreparer.catalogEmbeddingJpeg(bytes);
            type = "image/jpeg";
        }
        return embed(Map.of("image", "data:" + type + ";base64," + Base64.getEncoder().encodeToString(bytes)));
    }

    static String imageType(byte[] bytes) {
        if (bytes == null || bytes.length < 12 || bytes.length > MAX_REFERENCE_BYTES) {
            throw new BusinessException("参考图须有效且不超过 10 MB");
        }
        String header = HexFormat.of().formatHex(bytes, 0, 12);
        if (header.startsWith("ffd8ff")) return "image/jpeg";
        if (header.startsWith("89504e470d0a1a0a")) return "image/png";
        if (header.startsWith("52494646") && header.endsWith("57454250")) return "image/webp";
        throw new BusinessException("参考图格式须为 JPG、PNG 或 WebP");
    }

    private String embed(Map<String, String> content) {
        if (client == null) throw new BusinessException("本地商品向量模型未配置");
        JsonNode result;
        try {
            var body = Map.of("model", MODEL, "input", Map.of("contents", List.of(content)));
            result = OfficeMagpie.enabled(url)
                ? new OfficeDashScopeTransport(client, url, headers).embed(body)
                : client.postForObject(url, new HttpEntity<>(body, headers), JsonNode.class);
        } catch (RestClientException error) {
            throw new BusinessException("本地商品向量模型暂不可用");
        }
        JsonNode vector = result == null ? null : result.path("output").path("embeddings").path(0).path("embedding");
        if (vector == null || !vector.isArray() || vector.size() != DIMENSIONS) {
            throw new BusinessException("本地商品向量模型返回维度异常");
        }
        var literal = new StringJoiner(",", "[", "]");
        boolean nonzero = false;
        for (JsonNode component : vector) {
            float value = component.floatValue();
            if (!component.isNumber() || !Float.isFinite(value)) throw new BusinessException("本地商品向量模型返回数值异常");
            nonzero |= value != 0;
            literal.add(Float.toString(value));
        }
        if (!nonzero) throw new BusinessException("本地商品向量模型返回空向量");
        return literal.toString();
    }
}
