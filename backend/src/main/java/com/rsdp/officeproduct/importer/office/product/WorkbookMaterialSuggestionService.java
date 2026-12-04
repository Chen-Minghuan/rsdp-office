package com.rsdp.officeproduct.importer.office.product;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class WorkbookMaterialSuggestionService {
    private static final Set<String> VISUAL_MATERIALS = Set.of("板材", "木质材料", "金属", "玻璃", "石材", "皮革类", "织物", "塑料");
    private static final String INSTRUCTIONS = PromptResources.load("prompts/products/workbook-material-recognition.txt");
    private final LocalProductService products;
    private final WorkbookPreviewCache previewCache;
    private final QwenVisionClient qwen;
    private final ObjectMapper json;

    public record Request(UUID previewId, String name, String factoryModel, String description, String imageKey,
                          String categoryCode, String variantName, String sizeText, String color, String materialText) {
        public Request(UUID previewId, String name, String factoryModel, String description, String imageKey) {
            this(previewId, name, factoryModel, description, imageKey, null, null, null, null, null);
        }
    }
    public record Suggestion(String material, String basis, String reason, boolean requiresReview) {}

    public Suggestion suggest(Request request) {
        var actor = products.requireWriter();
        if (request == null || request.name() == null || request.name().isBlank() || request.name().length() > 200
                || request.factoryModel() == null || request.factoryModel().isBlank() || request.factoryModel().length() > 64
                || tooLong(request.description(), WorkbookMaterial.MAX_DESCRIPTION) || tooLong(request.imageKey(), 128)
                || tooLong(request.categoryCode(), 16) || tooLong(request.variantName(), 128)
                || tooLong(request.sizeText(), 160) || tooLong(request.color(), 64) || tooLong(request.materialText(), 128)) {
            throw new BusinessException("请提供当前商品和规格的有效原表资料");
        }
        String explicit = WorkbookMaterial.explicit(request.materialText() == null ? "" : request.materialText());
        if (!explicit.isEmpty()) return new Suggestion(explicit, "SOURCE_TEXT", "原表材质列", false);
        String description = WorkbookMaterial.scopedDescription(request.description() == null ? "" : request.description().strip(),
            request.variantName(), request.sizeText(), request.color());
        var payload = json.createObjectNode().put("name", request.name()).put("factoryModel", request.factoryModel())
            .put("categoryCode", request.categoryCode()).put("variantName", request.variantName()).put("sizeText", request.sizeText())
            .put("color", request.color()).put("description", description);
        // First finish source-text extraction without exposing the image, so visual guesses cannot displace text.
        if (!description.isEmpty()) {
            try {
                var result = parse(qwen.suggestProductImport(INSTRUCTIONS, payload), description, false);
                if (!result.material().isEmpty()) return result;
            } catch (BusinessException error) {
                // A failed text step must not prevent an available image from entering the AI chain.
                if (request.imageKey() == null || request.imageKey().isBlank()) throw error;
            }
        }
        if (request.imageKey() == null || request.imageKey().isBlank()) return unknown();
        if (request.previewId() == null) throw new BusinessException("商品图片预览已失效，请重新选择 Excel");
        var image = previewCache.read(request.previewId(), request.imageKey(), actor);
        return parse(qwen.understandProduct(INSTRUCTIONS, payload.toString(), List.of(png(image.content()))), description, true);
    }

    private Suggestion parse(JsonNode response, String description, boolean image) {
        if (response == null || !response.path("terms").isArray()) throw new BusinessException("AI 没有返回有效材质结果，请重试");
        var terms = new LinkedHashSet<String>();
        boolean estimated = false;
        boolean imageText = false;
        boolean rejected = false;
        for (var value : response.path("terms")) {
            if (terms.size() >= 6) { rejected = true; break; }
            String term = value.path("term").asText("").strip();
            String evidence = value.path("evidence").asText("").strip();
            String source = value.path("source").asText("");
            if (!"CURRENT_VARIANT".equals(value.path("scope").asText())
                    || !"HIGH".equals(value.path("confidence").asText()) || evidence.isEmpty() || evidence.length() > 500) {
                rejected = true; continue;
            }
            if ("SOURCE_TEXT".equals(source) && description.contains(evidence) && WorkbookMaterial.supportedTerm(description, term)
                    && WorkbookMaterial.supportedTerm(evidence, term)) {
                terms.add(WorkbookMaterial.normalizeTerm(term));
            } else if (image && "IMAGE_TEXT".equals(source) && WorkbookMaterial.supportedTerm(evidence, term)) {
                terms.add(WorkbookMaterial.normalizeTerm(term));
                imageText = true;
            } else if (image && "VISUAL".equals(source) && VISUAL_MATERIALS.contains(term)
                    && supportedVisualEvidence(term, evidence)) {
                terms.add(term);
                estimated = true;
            } else rejected = true;
        }
        if (terms.isEmpty()) return unknown();
        String reason = response.path("reason").asText("").strip();
        if (reason.length() > 300) reason = reason.substring(0, 300);
        // Completeness is about supported material classes; this never confirms hidden substrate or supplier specifications.
        return new Suggestion(WorkbookMaterial.join(terms), estimated ? "IMAGE_ESTIMATE" : imageText ? "IMAGE_TEXT" : "SOURCE_TEXT",
            reason, rejected || !response.path("complete").asBoolean(false));
    }

    private boolean supportedVisualEvidence(String term, String evidence) {
        if (evidence.matches(".*(?:不确定|无法确定|不能确定|疑似|可能是).*")) return false;
        if (Set.of("板材", "木质材料").contains(term)) {
            return evidence.matches(".*(?:截面|断面|端面|封边|拼接|层压|木纤维|年轮).*?");
        }
        return true;
    }

    private Suggestion unknown() { return new Suggestion("", "UNKNOWN", "没有足以确定当前规格材质的证据，请补充原表资料。", true); }
    private boolean tooLong(String value, int limit) { return value != null && value.length() > limit; }

    private byte[] png(byte[] bytes) {
        try {
            var image = ImageIO.read(new ByteArrayInputStream(bytes));
            if (image == null) throw new BusinessException("当前商品图片无法识别，请更换图片");
            var output = new ByteArrayOutputStream();
            if (!ImageIO.write(image, "png", output)) throw new BusinessException("当前商品图片无法转换");
            return output.toByteArray();
        } catch (IOException error) {
            throw new BusinessException("当前商品图片读取失败，请重试");
        }
    }
}
