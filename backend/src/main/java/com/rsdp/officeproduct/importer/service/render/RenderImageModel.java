package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import java.util.List;
import java.util.Set;

public interface RenderImageModel extends AutoCloseable {
    interface Factory {
        String format();
        Capabilities supported();
        RenderImageModel create(Settings settings);
    }
    record Option(String id, String label, String format, String alternateFormat, Capabilities capabilities) {}
    record Settings(Option option, String modelName, Connection connection, boolean enabled, String sampleGroup,
                    Set<String> allowedImageHosts) {
        public boolean allowsGatewayImage(String host) {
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
    default RenderGenerationOptions configure(RenderGenerationOptions options, boolean preserve, boolean defaultPrompt,
                                              Boolean promptExtend) {
        requireConfigured();
        var capability = capabilities();
        if (options.seed() != null && !capability.seed()) throw new BusinessException("此模型不支持固定随机种子");
        var extension = capability.promptExtend();
        if (extension == Extension.AUTOMATIC && !options.promptExtend()) throw new BusinessException("此模型始终自动增强提示词");
        if (extension == Extension.NONE && Boolean.TRUE.equals(promptExtend)) {
            throw new BusinessException("此模型不支持 Direct 改写，请使用普通生成入口");
        }
        var mode = preserve || capability.fixedScene() && defaultPrompt
            ? RenderGenerationOptions.PromptMode.CONCISE_V11 : options.promptMode();
        var references = preserve ? RenderGenerationOptions.ReferenceMode.GUIDE_PLAN_PRODUCT : options.referenceMode();
        boolean extend = preserve ? Boolean.TRUE.equals(promptExtend) : extension != Extension.NONE && options.promptExtend();
        return new RenderGenerationOptions(mode, references, extend, options.seed(), options.sampleIndex());
    }
    default void validate(Request request) {
        requireConfigured();
        if (!settings().enabled()) throw new BusinessException("所选效果图模型已停用，请重新选择");
        if (request.references().isEmpty() || request.references().size() > capabilities().maxReferences()) {
            throw new BusinessException("参考图数量不符合当前生图模型限制");
        }
        if (request.options().seed() != null && !capabilities().seed()) throw new BusinessException("此模型不支持固定随机种子");
    }
    Result submit(Request request);
    default int leaseMinutes() { return 10; }
    default void execute(Runnable task) { throw new UnsupportedOperationException(); }
    default Result poll(String taskId) { throw new BusinessException("此协议不支持远程任务查询"); }
    default String download(RenderPreviewFiles files, String id, String url) {
        throw new BusinessException("此协议不支持远程图片下载");
    }
    @Override default void close() {}

    enum Extension { DIRECT, AUTOMATIC, NONE }
    enum Status { PENDING, RUNNING, SUCCEEDED, FAILED, CANCELED, UNKNOWN }
    record Capabilities(boolean fixedScene, boolean decoration, boolean decorProducts, boolean preserveLayout,
                        boolean instanceAudit, Extension promptExtend, boolean seed, boolean background,
                        int maxReferences) {}
    record Request(List<byte[]> references, String prompt, RenderGenerationOptions options) {
        public Request { references = List.copyOf(references); }
    }
    record Result(Status status, String taskId, String requestId, byte[] png, String imageUrl) {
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
