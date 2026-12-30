package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.Locale;
import java.util.concurrent.CancellationException;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.function.Predicate;
import static com.rsdp.officeproduct.importer.service.RenderImageCodec.MAX_IMAGE_BYTES;

@Service
public class RenderPreviewFiles implements AutoCloseable {
    private final RenderProperties properties;
    private final HttpClient downloads;

    @Autowired
    public RenderPreviewFiles(RenderProperties properties) {
        this(properties, HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build());
    }

    RenderPreviewFiles(RenderProperties properties, HttpClient downloads) {
        this.properties = properties;
        this.downloads = downloads;
    }

    @Override public void close() { downloads.close(); }

    public String reference(String id, byte[] bytes) { return save(id + "-reference.png",bytes); }

    public static final class DownloadFailure extends BusinessException {
        private final boolean retryable;

        public DownloadFailure(boolean retryable, String message) {
            super(message);
            this.retryable = retryable;
        }

        public boolean retryable() { return retryable; }
    }

    static boolean allowedImageUrl(String url, Predicate<String> allowedHost) {
        try {
            URI uri = URI.create(url);
            return "https".equals(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                && (uri.getPort() == -1 || uri.getPort() == 443) && allowedHost.test(uri.getHost().toLowerCase(Locale.ROOT));
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    public String download(String id, String url, Predicate<String> allowedHost) {
        try {
            if (!allowedImageUrl(url,allowedHost)) {
                throw new DownloadFailure(false, "生图结果地址无效，请核对下载域名配置");
            }
            byte[] png = RenderImageCodec.toPng(fetchImage(URI.create(url)));
            try { return save(id + ".png", png); }
            catch (BusinessException failure) { throw new DownloadFailure(true, failure.getMessage()); }
        } catch (DownloadFailure failure) { throw failure; }
        catch (BusinessException failure) { throw new DownloadFailure(false, failure.getMessage()); }
        catch (CancellationException canceled) { throw new DownloadFailure(true, "效果图下载中断，请再次查询任务"); }
        catch (RuntimeException invalid) { throw new DownloadFailure(false, "生图结果地址或图片无效"); }
    }

    private byte[] fetchImage(URI uri) {
        var request = HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(45)).GET().build();
        var pending = downloads.sendAsync(request, info -> info.statusCode() == 200
            ? RenderImageHttpClient.boundedBody(MAX_IMAGE_BYTES) : HttpResponse.BodySubscribers.replacing(new byte[0]));
        try {
            var response = pending.get(45, TimeUnit.SECONDS);
            int status = response.statusCode();
            if (status == 200) return response.body();
            boolean retryable = status == 408 || status == 429 || status >= 500 && status < 600;
            throw new DownloadFailure(retryable, retryable ? "效果图暂未下载成功，请再次查询任务，无需重新生成"
                : "效果图链接失效或访问受限（HTTP " + status + "）");
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            throw new DownloadFailure(true, "效果图下载中断，请再次查询任务");
        } catch (ExecutionException | TimeoutException failure) {
            if (failure.getCause() instanceof BusinessException invalid) throw new DownloadFailure(false, invalid.getMessage());
            throw new DownloadFailure(true, "效果图下载超时或连接异常，请再次查询任务");
        } finally { if (!pending.isDone()) pending.cancel(true); }
    }

    public String publishDownload(String token, String previewId) {
        Path root = Path.of(properties.getStorageDirectory()).toAbsolutePath();
        try {
            Files.move(root.resolve(token + ".png"), root.resolve(previewId + ".png"), StandardCopyOption.REPLACE_EXISTING);
            return "/uploads/render-previews/" + previewId + ".png";
        } catch (IOException failure) {
            throw new DownloadFailure(true, "效果图保存失败，请检查生图目录写入权限");
        }
    }

    public void discardDownload(String token) {
        try { Files.deleteIfExists(Path.of(properties.getStorageDirectory()).resolve(token + ".png")); }
        catch (IOException ignored) { }
    }

    /** Keep the supplied PNG intact, including any metadata written by the provider. */
    public String savePngResult(String id, byte[] bytes) {
        RenderImageCodec.validatePng(bytes);
        return save(id+".png",bytes);
    }

    /** Read only a previously saved render asset, for local visual QA. */
    public byte[] read(String url) {
        try {
            if(url==null || !url.matches("/uploads/render-previews/[A-Za-z0-9_.-]+\\.png")) throw new BusinessException("效果图检查资源地址无效");
            Path root=Path.of(properties.getStorageDirectory()).toAbsolutePath().toRealPath();
            Path file=root.resolve(url.substring("/uploads/render-previews/".length())).toRealPath();
            if(!file.startsWith(root) || Files.size(file)>MAX_IMAGE_BYTES) throw new BusinessException("效果图检查资源不可用");
            return Files.readAllBytes(file);
        } catch(BusinessException e) { throw e; }
        catch(Exception e) { throw new BusinessException("效果图检查资源读取失败"); }
    }

    private String save(String filename, byte[] bytes) {
        try {
            Path directory=Path.of(properties.getStorageDirectory()).toAbsolutePath(); Files.createDirectories(directory);
            Path temporary=Files.createTempFile(directory,"render-",".tmp");
            try { Files.write(temporary,bytes); Files.move(temporary,directory.resolve(filename),StandardCopyOption.REPLACE_EXISTING); }
            finally { Files.deleteIfExists(temporary); }
            return "/uploads/render-previews/"+filename;
        } catch (Exception e) { throw new BusinessException("效果图保存失败，请检查生图目录写入权限"); }
    }
}
