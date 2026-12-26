package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import java.io.InputStream;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.Locale;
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

    public String download(String id, String url, Predicate<String> allowedHost) {
        try {
            URI uri=URI.create(url);
            // Only provider-controlled result URLs. The CDN request carries no API credentials.
            String host=uri.getHost()==null?"":uri.getHost().toLowerCase(Locale.ROOT);
            if (!"https".equals(uri.getScheme()) || host.isEmpty() || !allowedHost.test(host) || uri.getUserInfo()!=null || (uri.getPort()!=-1 && uri.getPort()!=443)) throw new BusinessException("生图结果地址无效");
            var response=downloads.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(45)).GET().build(),HttpResponse.BodyHandlers.ofInputStream());
            byte[] bytes;
            try (InputStream in=response.body()) {
                if (response.statusCode()!=200) throw new BusinessException("效果图暂未下载成功，请再次查询任务，无需重新生成");
                bytes=in.readNBytes(MAX_IMAGE_BYTES+1);
            }
            return save(id+".png",RenderImageCodec.toPng(bytes));
        } catch (BusinessException e) { throw e; }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new BusinessException("效果图下载中断，请再次查询任务"); }
        catch (Exception e) { throw new BusinessException("效果图下载或保存失败，请再次查询任务，无需重新生成"); }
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
