package com.rsdp.officeproduct.importer.service.render;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.office.service.RenderGenerationOptions;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import java.util.List;
import java.util.Set;

@Deprecated
public interface RenderImageModelAdapter extends RenderImageClient {
    interface Factory extends RenderImageClient.Factory {
        Set<String> protocols();
        RenderImageModelAdapter connect(Connection connection);
        @Override default Set<String> formats() { return protocols(); }
        @Override default RenderImageModelAdapter create(Connection connection) { return connect(connection); }
    }

    enum Extension { DIRECT, AUTOMATIC, NONE }
    enum Status { PENDING, RUNNING, SUCCEEDED, FAILED, CANCELED, UNKNOWN }

    record Capabilities(boolean fixedScene, boolean decoration, boolean decorProducts, boolean preserveLayout,
                        boolean instanceAudit, Extension promptExtend, boolean seed, boolean background,
                        int maxReferences) {}

    record Request(String model, List<byte[]> references, String prompt, RenderGenerationOptions options) {
        public Request { references = List.copyOf(references); }
    }

    record Result(Status status, String taskId, String requestId, byte[] png, String imageUrl) {
        public static Result accepted(String taskId, String requestId) {
            if (taskId == null || !taskId.matches("[A-Za-z0-9_-]{1,128}")) {
                throw new BusinessException("生图服务没有返回有效任务，请核对平台请求记录后重试");
            }
            return new Result(Status.PENDING, taskId, requestId, null, null);
        }

        public static Result polled(String status, String requestId, String imageUrl) {
            try {
                return new Result(Status.valueOf(status), null, requestId, null, imageUrl);
            } catch (IllegalArgumentException invalid) {
                throw new BusinessException("暂时无法读取生图任务状态，请稍后查询");
            }
        }

        public static Result generated(String requestId, byte[] png, String imageUrl) {
            return new Result(Status.SUCCEEDED, null, requestId, png, imageUrl);
        }
    }

    default String format() { return "legacy"; }
    String platform();
    Capabilities capabilities();
    boolean available();
    void requireConfigured(String model);
    Result submit(Request request);

    default int leaseMinutes() { return 10; }
    default void execute(Runnable task) { throw new UnsupportedOperationException(); }
    default Result poll(String taskId, String baseUrl) { throw new BusinessException("此协议不支持远程任务查询"); }
    default String download(RenderPreviewFiles files, String id, String url) {
        throw new BusinessException("此协议不支持远程图片下载");
    }
    @Override default void close() {}
}
