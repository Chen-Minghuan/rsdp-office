package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.Bundle;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderSave;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.RenderState;
import com.rsdp.officeproduct.importer.office.dto.OfficeProductBundleDtos.SavedItem;
import com.rsdp.officeproduct.importer.office.entity.OfficeProductBundleRender;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProductBundleMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles.DownloadFailure;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.ExecutionMode;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Extension;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Purpose;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Status;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelResolver;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler;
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
import java.util.concurrent.TimeUnit;

/** Real standalone AI render jobs for user-owned free combinations. */
@Service
@RequiredArgsConstructor
@Slf4j
public class OfficeProductBundleRenderService {
    private static final String DOWNLOAD_PENDING = "DOWNLOAD_PENDING";
    private static final String DOWNLOADING = "DOWNLOADING";
    private static final Set<String> ACTIVE = Set.of("PREPARING", "SUBMITTING", "PENDING", "RUNNING", "POLLING", DOWNLOAD_PENDING, DOWNLOADING);
    private static final String DOWNLOAD_WAIT = "效果图已生成，图片暂未下载成功，将重试下载";

    private static final Map<String, String> STYLES = Map.of("modern", "现代简约", "natural", "自然原木", "premium", "现代轻奢");
    private static final Map<String, String> ANGLES = Map.of("perspective", "人眼平视透视", "wide", "广角整体视角", "detail", "近景产品视角");
    private static final Map<String, String> LIGHTING = Map.of("daylight", "柔和自然日光", "warm", "温暖室内灯光", "soft", "均匀柔光");
    private static final String PRODUCT_BOARD = "\n商品外观约束：图1为带P编号的所选商品外观参考板，不提供房间设计或固定摆位。"
        + "参考板中的商品组按从左到右、从上到下排列；每件商品可能包含多视角照片，所有视角属于同一个商品，不得按照片数增加家具。"
        + "按照片保留各商品的轮廓、部件结构、颜色和材质，不得用通用家具替换所选款式。不要把参考板、编号、商品文字或照片背景绘入成品。\n";

    private final OfficeProductBundleMapper mapper;
    private final OfficeProductBundleService bundles;
    private final RenderProductReferences productReferences;
    private final RenderImageModelResolver models;
    private final RenderTaskScheduler scheduler;
    private final RenderPreviewFiles files;
    private final ObjectMapper json;

    public RenderImageModelResolver.Options modelOptions() { return models.options(); }

    public RenderState get(String bundleId) {
        Bundle bundle = bundles.requireOwned(bundleId);
        String userId = bundles.currentUserId();
        OfficeProductBundleRender row = mapper.findRender(bundleId, userId);
        if (row == null) return empty(bundle);
        String status = row.getStatus();
        if (ACTIVE.contains(status) && row.getCreatedAt() != null
            && row.getCreatedAt().isBefore(LocalDateTime.now().minusHours(23))) {
            row = failed(row, status, "任务已超过可查询时限，请核对平台记录后重试");
        } else if (List.of("PREPARING", "SUBMITTING").contains(status)) {
            long leaseMinutes = Math.max(1, models.leaseMinutes(row.getModel()));
            if (row.getUpdatedAt() != null && row.getUpdatedAt().isBefore(LocalDateTime.now().minusMinutes(leaseMinutes))) {
                row = failed(row, status, "PREPARING".equals(status) ? "生图任务等待超时，尚未提交，请重新生成"
                    : "提交结果未知，请核对生图平台记录后重试，避免重复计费");
            }
        } else if (List.of("PENDING", "RUNNING", "POLLING").contains(status)) {
            row = poll(row);
        } else if (DOWNLOAD_PENDING.equals(status) || DOWNLOADING.equals(status)) {
            row = resumeDownload(row, null);
        }
        return stateOrEmpty(row, bundle);
    }

    public RenderState create(String bundleId, RenderSave request) {
        Bundle bundle = bundles.requireOwned(bundleId);
        validate(bundle, request);
        String userId = bundles.currentUserId();
        String style = request.style().strip().toLowerCase();
        String angle = request.angle().strip().toLowerCase();
        String lighting = request.lighting().strip().toLowerCase();
        String promptText = request.prompt() == null ? "" : request.prompt().strip();
        String model = models.requestedId(request.model());
        RenderImageModel client = models.resolve(model);
        // Validate provider configuration before visual understanding or any billable call.
        client.requireConfigured();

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
        row.setProviderBaseUrl(client.settings().connection().baseUrl());
        row.setStatus("PREPARING");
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
            String prompt = compilePrompt(style, angle, lighting, promptText);
            var protocol = client.settings().promptProtocol();
            if (protocol.textAspect()) prompt += "\n" + RenderPromptCompiler.resource("openai-aspect");
            if (prompt.codePointCount(0, prompt.length()) > protocol.maxCodePoints()) {
                throw new BusinessException("生图提示词超出当前模型长度限制");
            }
            var parameters = new GenerationParameters(client.capabilities().promptExtend() != Extension.NONE, null);
            String negativePrompt = protocol.negativePrompt() ? RenderPromptCompiler.resource("negative") : null;
            var input = new RenderImageModel.Request(prepared.images(), prompt, negativePrompt, parameters, Purpose.BUNDLE);
            client.validate(input);
            row.setPrompt(prompt);
            ObjectNode manifest = json.createObjectNode();
            manifest.put("version", "free-combination-v1");
            manifest.set("products", prepared.manifest());
            manifest.putObject("modelRoute")
                .put("format", client.option().format())
                .put("modelName", client.settings().modelName());
            row.setManifestJson(json.writeValueAsString(manifest));
            if (client.option().executionMode() == ExecutionMode.LOCAL_SYNC) return startLocal(row, client, input);
            if (!claimSubmission(row)) return stateOrEmpty(failed(row, "PREPARING", "组合商品或生成任务已变化，请重新生成"), bundle);
            return submitRemote(row, client, input, bundle);
        } catch (BusinessException error) {
            return stateOrEmpty(failed(row, row.getStatus(), error.getMessage()), bundle);
        } catch (Exception error) {
            log.warn("Could not prepare bundle render {} ({})", row.getRenderId(), error.getClass().getSimpleName());
            return stateOrEmpty(failed(row, row.getStatus(), "组合效果图准备失败，请稍后重试"), bundle);
        }
    }

    public RenderState clear(String bundleId) {
        Bundle bundle = bundles.requireOwned(bundleId);
        String userId = bundles.currentUserId();
        OfficeProductBundleRender row = mapper.findRender(bundleId, userId);
        if (row == null) return empty(bundle);
        if (ACTIVE.contains(row.getStatus())) throw new BusinessException("生成中的效果图不能清除");
        mapper.clearRender(bundleId, userId);
        return stateOrEmpty(mapper.findRender(bundleId, userId), bundle);
    }

    public byte[] image(String bundleId) {
        bundles.requireOwned(bundleId);
        OfficeProductBundleRender row = mapper.findRender(bundleId, bundles.currentUserId());
        if (row == null || !"SUCCEEDED".equals(row.getStatus()) || row.getImageUrl() == null) {
            throw new BusinessException(404, "组合效果图不存在");
        }
        return files.read(row.getImageUrl());
    }

    private RenderState submitRemote(OfficeProductBundleRender row, RenderImageModel client,
                                     RenderImageModel.Request input, Bundle bundle) {
        RenderImageModel.Result result;
        try {
            result = client.submit(input);
            if (result == null || result.status() == null) throw new BusinessException("生图服务没有返回有效任务状态");
        } catch (Exception submissionError) {
            throw new BusinessException("提交结果未知，请核对生图平台记录后再决定是否重试，避免重复计费", submissionError);
        }
        return stateOrEmpty(saveProviderResult(row, "SUBMITTING", client, result), bundle);
    }

    private boolean claimSubmission(OfficeProductBundleRender row) {
        if (mapper.markSubmitting(row) != 1) return false;
        row.setStatus("SUBMITTING");
        advanced(row);
        return true;
    }

    private RenderState startLocal(OfficeProductBundleRender row, RenderImageModel client, RenderImageModel.Request input) {
        RenderState reserved = state(row, row.getItemsHash());
        long deadline = System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(client.leaseMinutes());
        boolean queued = scheduler.schedule(row.getModel(), row.getRenderId(), deadline, () -> executeLocal(row, client, input), reason -> {
            String message = switch (reason) {
                case FULL -> "生图任务较多，请稍后重新生成";
                case TIMEOUT -> "生图任务等待超时，尚未提交，请重新生成";
                case STOPPED -> "生图服务正在停止，请稍后重试";
            };
            failed(row, "PREPARING", message);
        });
        return queued ? reserved : state(row, row.getItemsHash());
    }

    private void executeLocal(OfficeProductBundleRender row, RenderImageModel client, RenderImageModel.Request input) {
        if (!claimSubmission(row)) {
            failed(row, "PREPARING", "组合商品或生成任务已变化，请重新生成");
            return;
        }
        try {
            var result = client.submit(input);
            if (result == null || result.status() == null) throw new BusinessException("生图服务没有返回有效任务状态");
            if (!Set.of(Status.SUCCEEDED, Status.FAILED, Status.CANCELED).contains(result.status())) {
                throw new BusinessException("生图结果未知，请核对平台记录后再决定是否重试，避免重复计费");
            }
            saveProviderResult(row, "SUBMITTING", client, result);
        } catch (BusinessException error) {
            failed(row, "SUBMITTING", error.getMessage());
        } catch (RuntimeException error) {
            log.warn("Local bundle render {} failed ({})", row.getRenderId(), error.getClass().getSimpleName());
            failed(row, "SUBMITTING", "效果图处理失败，请核对平台记录后重试");
        }
    }

    private OfficeProductBundleRender poll(OfficeProductBundleRender row) {
        String expected = row.getStatus();
        try {
            var route = modelRoute(row);
            if (models.hasRetiredProtocol(route)) {
                return failed(row, expected, "原生图协议已停用，请选择当前可用模型重新生成");
            }
            var client = models.polling(row.getModel(), row.getProviderBaseUrl(), route);
            return saveProviderResult(row, expected, client, client.poll(row.getProviderTaskId(), Purpose.BUNDLE));
        } catch (BusinessException error) {
            throw error;
        } catch (Exception error) {
            throw new BusinessException("暂时无法读取组合生图任务，请稍后查询，无需重新生成", error);
        }
    }

    private JsonNode modelRoute(OfficeProductBundleRender row) throws java.io.IOException {
        return row.getManifestJson() == null ? json.createObjectNode() : json.readTree(row.getManifestJson()).path("modelRoute");
    }

    private OfficeProductBundleRender saveProviderResult(OfficeProductBundleRender row, String expected, RenderImageModel client,
                                                         RenderImageModel.Result result) {
        applyResult(row, client, result);
        if (!update(row, expected)) return mapper.findRender(row.getBundleId(), row.getUserId());
        return DOWNLOAD_PENDING.equals(row.getStatus()) ? resumeDownload(row, client) : row;
    }

    private OfficeProductBundleRender resumeDownload(OfficeProductBundleRender row, RenderImageModel submittedClient) {
        String expected = row.getStatus();
        LocalDateTime now = LocalDateTime.now();
        if (row.getNextDownloadAt() != null && now.isBefore(row.getNextDownloadAt())
            || DOWNLOADING.equals(expected) && row.getUpdatedAt() != null && now.isBefore(row.getUpdatedAt().plusMinutes(2))) return row;
        row.setStatus(DOWNLOADING);
        row.setNextDownloadAt(null);
        if (!update(row, expected)) return mapper.findRender(row.getBundleId(), row.getUserId());
        String attemptId = row.getRenderId() + "-d" + row.getStateVersion();
        try {
            RenderImageModel client = submittedClient;
            if (client == null) {
                var route = modelRoute(row);
                if (models.hasRetiredProtocol(route)) {
                    return failed(row, DOWNLOADING, "原生图协议已停用，请选择当前可用模型重新生成");
                }
                client = row.getProviderTaskId() == null
                    ? models.download(row.getModel(), row.getProviderBaseUrl(), route)
                    : models.polling(row.getModel(), row.getProviderBaseUrl(), route);
            }
            row.setImageUrl(client.download(files, attemptId, row.getProviderImageUrl()));
            row.setStatus("SUCCEEDED");
            row.setErrorMessage(null);
            if (update(row, DOWNLOADING)) return row;
            files.discardDownload(attemptId);
            return mapper.findRender(row.getBundleId(), row.getUserId());
        } catch (DownloadFailure failure) {
            if (!failure.retryable()) return failed(row, DOWNLOADING, failure.getMessage());
        } catch (Exception failure) {
            log.warn("Bundle image download {} unavailable ({})", row.getRenderId(), failure.getClass().getSimpleName());
        }
        row.setStatus(DOWNLOAD_PENDING);
        row.setNextDownloadAt(LocalDateTime.now().plusSeconds(3));
        row.setErrorMessage(DOWNLOAD_WAIT);
        return update(row, DOWNLOADING) ? row : mapper.findRender(row.getBundleId(), row.getUserId());
    }

    private void applyResult(OfficeProductBundleRender row, RenderImageModel client, RenderImageModel.Result result) {
        if (result == null || result.status() == null) throw new BusinessException("暂时无法读取生图任务状态，请稍后查询");
        if (result.requestId() != null) row.setProviderRequestId(result.requestId());
        if (result.taskId() != null) row.setProviderTaskId(result.taskId());
        switch (result.status()) {
            case PENDING, RUNNING -> {
                row.setStatus(result.status().name());
                row.setErrorMessage(null);
            }
            case SUCCEEDED -> {
                if (result.png() != null) {
                    row.setImageUrl(files.savePngResult(row.getRenderId(), result.png()));
                    row.setStatus("SUCCEEDED");
                } else if (result.imageUrl() != null && !result.imageUrl().isBlank()) {
                    row.setProviderImageUrl(result.imageUrl());
                    row.setStatus(DOWNLOAD_PENDING);
                } else throw new BusinessException("生图服务未返回图片，请稍后再次查询，无需重新生成");
                row.setErrorMessage(null);
            }
            case FAILED, CANCELED -> {
                row.setStatus("FAILED");
                row.setErrorMessage("生图服务生成失败，请检查提示词和商品参考图后重试");
            }
            case UNKNOWN -> {
                if (client.option().executionMode() != ExecutionMode.REMOTE_ASYNC) {
                    throw new BusinessException("生图结果未知，请核对平台记录后再决定是否重试，避免重复计费");
                }
                row.setStatus("RUNNING");
                row.setErrorMessage("生图平台状态暂时未知，请稍后查询，无需重新生成");
            }
        }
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

    private String compilePrompt(String style, String angle, String lighting, String instructions) {
        return "生成一张真实、完整的办公空间室内效果图，不是商品拼贴图。根据商品组合自然合理摆位，保持商品数量、外观和结构，不增加其他大型家具。"
            + "空间风格：" + STYLES.get(style) + "；视角：" + ANGLES.get(angle) + "；光线：" + LIGHTING.get(lighting) + "。"
            + (instructions.isEmpty() ? "" : "用户补充要求：" + instructions + "。") + PRODUCT_BOARD;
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

    private RenderState stateOrEmpty(OfficeProductBundleRender row, Bundle bundle) {
        return row == null ? empty(bundle) : state(row, itemsHash(bundle));
    }

    private OfficeProductBundleRender failed(OfficeProductBundleRender row, String expected, String message) {
        row.setStatus("FAILED");
        row.setErrorMessage(message);
        return update(row, expected) ? row : mapper.findRender(row.getBundleId(), row.getUserId());
    }

    private boolean update(OfficeProductBundleRender row, String expectedStatus) {
        if (mapper.updateRender(row, expectedStatus) != 1) return false;
        advanced(row);
        return true;
    }

    private static void advanced(OfficeProductBundleRender row) {
        row.setStateVersion(row.getStateVersion() + 1);
        row.setUpdatedAt(LocalDateTime.now());
    }
}
