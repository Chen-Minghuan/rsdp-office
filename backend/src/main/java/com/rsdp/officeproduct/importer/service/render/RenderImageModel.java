package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.config.OfficeMagpie;
import java.util.List;
import java.util.Set;

public interface RenderImageModel extends AutoCloseable {
    interface Factory {
        String format();
        ExecutionMode executionMode();
        default boolean supportsDeferredDownload() { return false; }
        default PromptProtocol promptProtocol() { return PromptProtocol.NATIVE; }
        Capabilities supported();
        RenderImageModel create(Settings settings);
    }
    enum ExecutionMode { LOCAL_SYNC, REMOTE_ASYNC }
    enum Purpose {
        SPACE, BUNDLE;
        public String magpieGroup(String variant) {
            return (this == BUNDLE ? "office-bundle-" : "office-render-") + variant;
        }
    }
    record PromptProtocol(boolean textAspect, boolean negativePrompt, int maxCodePoints) {
        public static final PromptProtocol NATIVE = new PromptProtocol(false, false, Integer.MAX_VALUE);
    }
    enum DeliveryType { INLINE_PNG, REMOTE_URL, NONE }
    record Option(String id, String label, String format, String alternateFormat, Capabilities capabilities,
                  ExecutionMode executionMode, boolean supportsDeferredDownload, boolean decorOrientationPlan) {
        public boolean canDeferDownload() {
            return executionMode == ExecutionMode.LOCAL_SYNC && supportsDeferredDownload;
        }
    }
    record Settings(Option option, String modelName, Connection connection, boolean enabled, String sampleGroup,
                    Set<String> allowedImageHosts, PromptProtocol promptProtocol) {
        public boolean allowsGatewayImage(String host) {
            if (OfficeMagpie.enabled(connection.baseUrl())) {
                return "gemini-nano-banana-3".equals(modelName) && "ai2.tokenspace.net.cn".equalsIgnoreCase(host);
            }
            return allowedImageHosts.contains(host) || connection.validHttps()
                && java.net.URI.create(connection.baseUrl()).getHost().equalsIgnoreCase(host);
        }
    }
    Settings settings();
    default Option option() { return settings().option(); }
    default Capabilities capabilities() { return option().capabilities(); }
    String platform();
    boolean available();
    void requireConfigured();
    default void validate(Request request) {
        requireConfigured();
        if (!settings().enabled()) throw new BusinessException("所选效果图模型已停用，请重新选择");
        if (request.references().isEmpty() || request.references().size() > capabilities().maxReferences()) {
            throw new BusinessException("参考图数量不符合当前生图模型限制");
        }
        capabilities().validate(request.options());
    }
    Result submit(Request request);
    default int leaseMinutes() { return 10; }
    default Result poll(String taskId) { throw new BusinessException("此协议不支持远程任务查询"); }
    default Result poll(String taskId, Purpose purpose) { return poll(taskId); }
    default String download(RenderPreviewFiles files, String id, String url) {
        throw new BusinessException("此协议不支持远程图片下载");
    }
    @Override default void close() {}

    enum Extension { DIRECT, AUTOMATIC, NONE }
    enum Status { PENDING, RUNNING, SUCCEEDED, FAILED, CANCELED, UNKNOWN }
    final class GatewayFailure extends BusinessException {
        private final String requestId;
        public GatewayFailure(String message, String requestId) {
            super(message);
            this.requestId = Result.safeRequestId(requestId);
        }
        public String requestId() { return requestId; }
    }
    record Capabilities(boolean fixedScene, boolean decoration, boolean decorProducts, boolean preserveLayout,
                        boolean instanceAudit, Extension promptExtend, boolean seed, int maxReferences) {
        public void validate(GenerationParameters parameters) {
            if (parameters.seed() != null && !seed) throw new BusinessException("此模型不支持固定随机种子");
            if (promptExtend == Extension.AUTOMATIC && !parameters.promptExtend()) {
                throw new BusinessException("此模型始终自动增强提示词");
            }
            if (promptExtend == Extension.NONE && parameters.promptExtend()) {
                throw new BusinessException("此模型不支持 Direct 改写，请使用普通生成入口");
            }
        }
    }
    record GenerationParameters(boolean promptExtend, Long seed) {}
    record Request(List<byte[]> references, String prompt, String negativePrompt, GenerationParameters options, Purpose purpose) {
        public Request {
            references = List.copyOf(references);
            java.util.Objects.requireNonNull(purpose);
        }
        public Request(List<byte[]> references, String prompt, String negativePrompt, GenerationParameters options) {
            this(references, prompt, negativePrompt, options, Purpose.SPACE);
        }
        public Request(List<byte[]> references, String prompt, GenerationParameters options) {
            this(references, prompt, null, options);
        }
    }
    record Result(Status status, String taskId, String requestId, byte[] png, String imageUrl) {
        public Result {
            requestId = safeRequestId(requestId);
        }
        public static String safeRequestId(String value) {
            return value != null && value.matches("[A-Za-z0-9_.:-]{1,128}") ? value : null;
        }
        public DeliveryType deliveryType() {
            if (status != Status.SUCCEEDED) return DeliveryType.NONE;
            if (png != null) return DeliveryType.INLINE_PNG;
            return imageUrl == null || imageUrl.isBlank() ? DeliveryType.NONE : DeliveryType.REMOTE_URL;
        }
        public static Result accepted(String taskId, String requestId) {
            if (taskId == null || !taskId.matches("[A-Za-z0-9_-]{1,128}"))
                throw new BusinessException("生图服务没有返回有效任务，请核对平台请求记录后重试");
            return new Result(Status.PENDING, taskId, requestId, null, null);
        }
        public static Result polled(String status, String requestId, String imageUrl) {
            try { return new Result(Status.valueOf(status), null, requestId, null, imageUrl); }
            catch (IllegalArgumentException invalid) { throw new BusinessException("暂时无法读取生图任务状态，请稍后查询"); }
        }
        public static Result generated(String requestId, byte[] png, String imageUrl) {
            return new Result(Status.SUCCEEDED, null, requestId, png, imageUrl);
        }
    }
}
