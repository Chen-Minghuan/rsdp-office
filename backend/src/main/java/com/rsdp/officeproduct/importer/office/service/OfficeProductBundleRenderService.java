package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Bundle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderState;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.SavedItem;
import com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.service.MiniMaxImageClient;
import com.rsdp.officeproduct.importer.service.QwenImageClient;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.RejectedExecutionException;

/** Real standalone AI render jobs for user-owned free combinations. */
@Service
@RequiredArgsConstructor
@Slf4j
public class OfficeProductBundleRenderService {
    private static final Set<String> ACTIVE = Set.of("PREPARING", "SUBMITTING", "PENDING", "RUNNING", "POLLING");
    private static final Map<String, String> STYLES = Map.of("modern", "现代简约", "natural", "自然原木", "premium", "现代轻奢");
    private static final Map<String, String> ANGLES = Map.of("perspective", "人眼平视透视", "wide", "广角整体视角", "detail", "近景产品视角");
    private static final Map<String, String> LIGHTING = Map.of("daylight", "柔和自然日光", "warm", "温暖室内灯光", "soft", "均匀柔光");

    private final OfficeProductBundleMapper mapper;
    private final OfficeProductBundleService bundles;
    private final RenderProductReferences productReferences;
    private final QwenImageClient qwen;
    private final MiniMaxImageClient miniMax;
    private final RenderPreviewFiles files;
    private final RenderProperties properties;
    private final ObjectMapper json;

    public RenderState get(String bundleId) {
        Bundle bundle = bundles.requireOwned(bundleId);
        String userId = bundles.currentUserId();
        OfficeProductBundleRender row = mapper.findRender(bundleId, userId);
        if (row == null) return empty(bundle);
        if (ACTIVE.contains(row.getStatus()) && row.getCreatedAt() != null
            && row.getCreatedAt().isBefore(LocalDateTime.now().minusHours(23))) {
            fail(row, "任务已超过可查询时限，请核对平台记录后重试");
        } else if (List.of("PREPARING", "SUBMITTING").contains(row.getStatus())) {
            if (row.getUpdatedAt() != null && row.getUpdatedAt().isBefore(LocalDateTime.now().minusMinutes(10))) {
                fail(row, "提交结果未知，请核对生图平台记录后重试，避免重复计费");
            }
        } else if (List.of("PENDING", "RUNNING", "POLLING").contains(row.getStatus())
            && !MiniMaxImageClient.supportsModel(row.getModel())) {
            poll(row);
        }
        return state(row, itemsHash(bundle));
    }

    public RenderState create(String bundleId, RenderSave request) {
        Bundle bundle = bundles.requireOwned(bundleId);
        validate(bundle, request);
        String userId = bundles.currentUserId();
        String style = request.style().strip().toLowerCase();
        String angle = request.angle().strip().toLowerCase();
        String lighting = request.lighting().strip().toLowerCase();
        String promptText = request.prompt() == null ? "" : request.prompt().strip();
        String model = model();
        boolean useMiniMax = MiniMaxImageClient.supportsModel(model);
        // Validate local provider configuration before visual understanding or any billable call.
        if (useMiniMax) miniMax.requireConfigured();
        else qwen.requireConfigured(model);

        String contentHash = hash(bundle, request, style, angle, lighting, promptText, model);
        OfficeProductBundleRender previous = mapper.findRender(bundleId, userId);
        if (previous != null && request.clientChangeId().equals(previous.getClientChangeId())) {
            if (!contentHash.equals(previous.getContentHash())) throw new BusinessException("相同请求标识不能提交不同的组合渲染内容");
            return get(bundleId);
        }
        if (previous != null && ACTIVE.contains(previous.getStatus())) throw new BusinessException("该组合正在生成效果图，请等待当前任务完成");

        OfficeProductBundleRender row = new OfficeProductBundleRender();
        row.setRenderId("BPRE-" + UUID.randomUUID());
        row.setBundleId(bundleId);
        row.setUserId(userId);
        row.setClientChangeId(request.clientChangeId());
        row.setContentHash(contentHash);
        row.setItemsHash(itemsHash(bundle));
        row.setBundleRevision(bundle.revision());
        row.setInstructions(promptText);
        row.setStyle(style);
        row.setAngle(angle);
        row.setLighting(lighting);
        row.setModel(model);
        row.setProviderBaseUrl(useMiniMax ? miniMax.base() : qwen.base());
        if (mapper.reserveRender(row) != 1) {
            // 与相同幂等键的请求同时到达时，reserve 的冲突方回读并恢复原任务，
            // 不把正常的并发重试当成新任务，更不会再次调用收费接口。
            OfficeProductBundleRender current = mapper.findRender(bundleId, userId);
            if (current != null && request.clientChangeId().equals(current.getClientChangeId())) {
                if (!contentHash.equals(current.getContentHash())) {
                    throw new BusinessException("相同请求标识不能提交不同的组合渲染内容");
                }
                return get(bundleId);
            }
            throw new BusinessException("该组合已有新生成任务，请刷新后查看");
        }
        try {
            var prepared = productReferences.prepareStandalone(referenceScene(bundle));
            if (prepared.images().isEmpty()) throw new BusinessException("组合商品没有可用参考图");
            if (bundles.requireOwned(bundleId).revision() != row.getBundleRevision()) {
                throw new BusinessException("组合商品已变化，请重新打开设置后生成");
            }
            String prompt = compilePrompt(request, style, angle, lighting, promptText, prepared.prompt());
            row.setPrompt(prompt);
            row.setManifestJson(json.writeValueAsString(Map.of("version", "free-combination-v1", "products", prepared.manifest())));
            row.setStatus("SUBMITTING");
            // 准备阶段可能超过租约，或已被新任务替换。只有数据库中的同一 PREPARING
            // 记录能进入收费提交，更新失败时绝不继续调用 provider。
            if (mapper.markSubmitting(row) != 1) throw new BusinessException("生成任务已变化，请刷新后重试");
            if (useMiniMax) return startMiniMax(row, prepared.images());
            JsonNode result;
            try {
                result = qwen.submit(model, prepared.images(), prompt, RenderGenerationOptions.baseline());
            } catch (Exception submissionError) {
                throw new BusinessException("提交结果未知，请核对生图平台记录后再决定是否重试，避免重复计费", submissionError);
            }
            String taskId = result.path("output").path("task_id").asText();
            if (!taskId.matches("[A-Za-z0-9_-]{1,128}")) throw new BusinessException("生图服务没有返回有效任务，请核对百炼请求记录后重试");
            row.setProviderTaskId(taskId);
            row.setProviderRequestId(result.path("request_id").asText(null));
            row.setStatus("PENDING");
            update(row);
            return state(row, itemsHash(bundle));
        } catch (BusinessException error) {
            fail(row, error.getMessage());
            return state(row, itemsHash(bundle));
        } catch (Exception error) {
            log.warn("Could not prepare bundle render {} ({})", row.getRenderId(), error.getClass().getSimpleName());
            fail(row, "组合效果图准备失败，请稍后重试");
            return state(row, itemsHash(bundle));
        }
    }

    public RenderState clear(String bundleId) {
        Bundle bundle = bundles.requireOwned(bundleId);
        String userId = bundles.currentUserId();
        OfficeProductBundleRender row = mapper.findRender(bundleId, userId);
        if (row == null) return empty(bundle);
        if (ACTIVE.contains(row.getStatus())) throw new BusinessException("生成中的效果图不能清除");
        mapper.clearRender(bundleId, userId);
        return state(mapper.findRender(bundleId, userId), itemsHash(bundle));
    }

    public byte[] image(String bundleId) {
        bundles.requireOwned(bundleId);
        OfficeProductBundleRender row = mapper.findRender(bundleId, bundles.currentUserId());
        if (row == null || !"SUCCEEDED".equals(row.getStatus()) || row.getImageUrl() == null) {
            throw new BusinessException(404, "组合效果图不存在");
        }
        return files.read(row.getImageUrl());
    }

    private RenderState startMiniMax(OfficeProductBundleRender row, List<byte[]> images) {
        RenderState reserved = state(row, row.getItemsHash());
        try {
            miniMax.execute(() -> {
                try {
                    var result = miniMax.generate(row.getModel(), images, row.getPrompt());
                    row.setProviderRequestId(result.requestId());
                    row.setImageUrl(files.savePngResult(row.getRenderId(), result.png()));
                    row.setStatus("SUCCEEDED");
                } catch (BusinessException error) {
                    row.setStatus("FAILED");
                    row.setErrorMessage(error.getMessage());
                } catch (RuntimeException error) {
                    log.warn("MiniMax bundle render {} failed ({})", row.getRenderId(), error.getClass().getSimpleName());
                    row.setStatus("FAILED");
                    row.setErrorMessage("MiniMax 效果图处理失败，请核对平台记录后重试");
                }
                update(row);
            });
        } catch (RejectedExecutionException busy) {
            fail(row, "MiniMax 生成任务较多，请稍后重新生成");
        }
        return reserved;
    }

    private void poll(OfficeProductBundleRender row) {
        JsonNode result = qwen.poll(row.getProviderTaskId(), row.getProviderBaseUrl());
        JsonNode output = result.path("output");
        String status = output.path("task_status").asText("PENDING");
        row.setProviderRequestId(result.path("request_id").asText(row.getProviderRequestId()));
        if ("SUCCEEDED".equals(status)) {
            String url = null;
            for (JsonNode choice : output.path("choices")) for (JsonNode part : choice.path("message").path("content")) {
                if (part.hasNonNull("image")) url = part.path("image").asText();
            }
            if (url == null) throw new BusinessException("生图服务未返回图片，请稍后再次查询，无需重新生成");
            row.setImageUrl(files.download(row.getRenderId(), url));
            row.setStatus("SUCCEEDED");
            row.setErrorMessage(null);
        } else if ("FAILED".equals(status) || "CANCELED".equals(status)) {
            row.setStatus("FAILED");
            row.setErrorMessage("生图服务生成失败，请检查提示词和商品参考图后重试");
        } else {
            row.setStatus(Set.of("PENDING", "RUNNING").contains(status) ? status : "RUNNING");
        }
        update(row);
    }

    private ObjectNode referenceScene(Bundle bundle) {
        ObjectNode scene = JsonNodeFactory.instance.objectNode();
        var zone = scene.putObject("zone").put("name", bundle.name());
        var polygon = zone.putArray("polygon");
        for (int[] point : List.of(new int[]{0, 0}, new int[]{10000, 0}, new int[]{10000, 10000}, new int[]{0, 10000})) {
            polygon.addArray().add(point[0]).add(point[1]);
        }
        var furniture = scene.putArray("furniture");
        int index = 0;
        for (SavedItem item : bundle.items()) {
            for (int copy = 0; copy < item.quantity(); copy++) {
                index++;
                var node = furniture.addObject();
                node.put("id", "BUNDLE-F" + index).put("label", item.name() == null ? "办公家具" : item.name())
                    .put("productId", item.variantId()).put("x", index * 10).put("y", index * 10)
                    .put("w", 800).put("h", 800).put("rotation", 0);
                var product = node.putObject("productSelection").putObject("product");
                product.put("id", item.variantId()).put("rspuId", item.rspuId())
                    .put("name", item.name() == null ? item.rspuId() : item.name())
                    .put("variant", item.variant() == null ? "" : item.variant())
                    .put("imageUrl", item.imageUrl() == null ? "" : item.imageUrl());
            }
        }
        return scene;
    }

    private String compilePrompt(RenderSave request, String style, String angle, String lighting, String instructions, String products) {
        return "生成一张真实、完整的办公空间室内效果图，不是商品拼贴图。根据商品组合自然合理摆位，保持商品数量、外观和结构，不增加其他大型家具。"
            + "空间风格：" + STYLES.get(style) + "；视角：" + ANGLES.get(angle) + "；光线：" + LIGHTING.get(lighting) + "。"
            + (instructions.isEmpty() ? "" : "用户补充要求：" + instructions + "。") + products;
    }

    private String model() {
        String configured = properties.getModel();
        if (qwen.available()) return QwenImageClient.supportsModel(configured) ? configured : "qwen-image-3.0";
        if (miniMax.available()) return MiniMaxImageClient.supportsModel(configured) ? configured : "MiniMax-H3-Image";
        return QwenImageClient.supportsModel(configured) ? configured : "qwen-image-3.0";
    }

    private String itemsHash(Bundle bundle) {
        try {
            var items = bundle.items().stream().map(item -> List.of(item.rspuId(), item.variantId(), item.quantity())).toList();
            return VisionImagePreparer.sha256(json.writeValueAsString(items).getBytes(StandardCharsets.UTF_8));
        } catch (Exception error) {
            throw new BusinessException("无法核对组合商品版本");
        }
    }

    private String hash(Bundle bundle, RenderSave request, String style, String angle, String lighting, String prompt, String model) {
        try {
            Map<String, Object> content = new LinkedHashMap<>();
            content.put("bundleId", bundle.bundleId());
            content.put("revision", bundle.revision());
            content.put("items", bundle.items().stream().map(item -> List.of(item.rspuId(), item.variantId(), item.quantity())).toList());
            content.put("style", style); content.put("angle", angle); content.put("lighting", lighting);
            content.put("prompt", prompt); content.put("model", model);
            return VisionImagePreparer.sha256(json.writeValueAsString(content).getBytes(StandardCharsets.UTF_8));
        } catch (Exception error) {
            throw new BusinessException("无法准备组合渲染请求");
        }
    }

    private void validate(Bundle bundle, RenderSave request) {
        if (request == null || request.clientChangeId() == null || !request.clientChangeId().matches("[A-Za-z0-9_-]{1,64}"))
            throw new BusinessException("组合渲染请求标识无效");
        if (request.bundleRevision() != bundle.revision()) throw new BusinessException("组合已变化，请重新读取后生成");
        if (bundle.items().isEmpty() || bundle.items().size() > 5) throw new BusinessException("请先加入1至5种有效商品");
        if (bundle.items().stream().anyMatch(item -> !item.available())) throw new BusinessException("请先移除组合中的失效商品");
        if (request.prompt() != null && request.prompt().length() > 500) throw new BusinessException("提示词最多500字");
        if (request.style() == null || !STYLES.containsKey(request.style().strip().toLowerCase())
            || request.angle() == null || !ANGLES.containsKey(request.angle().strip().toLowerCase())
            || request.lighting() == null || !LIGHTING.containsKey(request.lighting().strip().toLowerCase()))
            throw new BusinessException("组合渲染设置无效");
    }

    private RenderState empty(Bundle bundle) {
        return new RenderState("", bundle.bundleId(), bundle.revision(), "EMPTY", "", "", "modern", "perspective", "daylight", null, null, false, null);
    }

    private RenderState state(OfficeProductBundleRender row, String currentItemsHash) {
        String image = "SUCCEEDED".equals(row.getStatus()) && row.getImageUrl() != null
            ? "/api/v1/office/product-bundles/" + row.getBundleId() + "/render/image?renderId=" + row.getRenderId() : null;
        return new RenderState(row.getRenderId(), row.getBundleId(), row.getBundleRevision(), row.getStatus(), row.getClientChangeId(),
            row.getInstructions(), row.getStyle(), row.getAngle(), row.getLighting(), image, row.getErrorMessage(),
            !java.util.Objects.equals(row.getItemsHash(), currentItemsHash), row.getUpdatedAt());
    }

    private void fail(OfficeProductBundleRender row, String message) {
        row.setStatus("FAILED");
        row.setErrorMessage(message);
        update(row);
    }

    private void update(OfficeProductBundleRender row) {
        mapper.updateRender(row);
    }
}
