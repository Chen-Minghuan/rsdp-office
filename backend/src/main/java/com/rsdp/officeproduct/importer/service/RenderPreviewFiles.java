package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.http.*;
import java.nio.file.*;
import java.time.Duration;
import java.util.Locale;
import java.util.Set;

@Service
@RequiredArgsConstructor
public class RenderPreviewFiles {
    private static final int MAX_IMAGE_BYTES=20_000_000;
    private static final long MAX_IMAGE_PIXELS=20_000_000;
    private static final Set<String> TTAPI_IMAGE_HOSTS=Set.of("cdn.ttapi.io","cloudflarer2.ttapi.io");
    private final RenderProperties properties;
    private final HttpClient downloads=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).followRedirects(HttpClient.Redirect.NEVER).build();

    public String reference(String id, byte[] bytes) { return save(id + "-reference.png",bytes); }

    public String download(String id, String url) { return download(id,url,false); }

    public String downloadTtapi(String id, String url) { return download(id,url,true); }

    private String download(String id, String url, boolean ttapi) {
        try {
            URI uri=URI.create(url);
            // Only provider-controlled result URLs. The CDN request carries no API credentials.
            String host=uri.getHost()==null?"":uri.getHost().toLowerCase(Locale.ROOT);
            boolean allowed=ttapi?ttapiImageHost(host):host.endsWith(".aliyuncs.com");
            if (!"https".equals(uri.getScheme()) || !allowed || uri.getUserInfo()!=null || (uri.getPort()!=-1 && uri.getPort()!=443)) throw new BusinessException("生图结果地址无效");
            var response=downloads.send(HttpRequest.newBuilder(uri).timeout(Duration.ofSeconds(45)).GET().build(),HttpResponse.BodyHandlers.ofInputStream());
            byte[] bytes;
            try (InputStream in=response.body()) {
                if (response.statusCode()!=200) throw new BusinessException("效果图暂未下载成功，请再次查询任务，无需重新生成");
                bytes=in.readNBytes(MAX_IMAGE_BYTES+1);
            }
            BufferedImage image=readResult(bytes,false);
            var output=new java.io.ByteArrayOutputStream(); ImageIO.write(image,"png",output);
            return save(id+".png",output.toByteArray());
        } catch (BusinessException e) { throw e; }
        catch (InterruptedException e) { Thread.currentThread().interrupt(); throw new BusinessException("效果图下载中断，请再次查询任务"); }
        catch (Exception e) { throw new BusinessException("效果图下载或保存失败，请再次查询任务，无需重新生成"); }
    }

    private boolean ttapiImageHost(String host) {
        if (TTAPI_IMAGE_HOSTS.contains(host)) return true;
        try {
            String configured = properties.getTtapi().getBaseUrl();
            String baseHost = configured == null ? null : URI.create(configured.strip()).getHost();
            return baseHost != null && baseHost.equalsIgnoreCase(host);
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    /** Keep the supplied PNG intact, including any metadata written by the provider. */
    public String savePngResult(String id, byte[] bytes) {
        try { readResult(bytes,true); }
        catch (java.io.IOException malformed) { throw new BusinessException("生图服务未返回有效 PNG"); }
        return save(id+".png",bytes);
    }

    private BufferedImage readResult(byte[] bytes, boolean requirePng) throws java.io.IOException {
        if (bytes.length>MAX_IMAGE_BYTES) throw new BusinessException("效果图文件超过保存限制");
        try (var stream=ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            var readers=ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new BusinessException("生图服务未返回有效图片");
            var reader=readers.next();
            try {
                if (requirePng && !"png".equalsIgnoreCase(reader.getFormatName())) throw new BusinessException("生图服务未返回有效 PNG");
                reader.setInput(stream);
                if ((long)reader.getWidth(0)*reader.getHeight(0)>MAX_IMAGE_PIXELS) throw new BusinessException("效果图分辨率超过保存限制");
                return reader.read(0);
            } finally { reader.dispose(); }
        }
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
