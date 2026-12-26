package com.rsdp.officeproduct.importer.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.util.Base64;

final class RenderImageCodec {
    static final int MAX_IMAGE_BYTES = 20_000_000;
    private static final long MAX_IMAGE_PIXELS = 20_000_000;

    private RenderImageCodec() {}

    static String pngDataUri(byte[] bytes) {
        return "data:image/png;base64," + Base64.getEncoder().encodeToString(bytes);
    }

    static byte[] toPng(byte[] bytes) {
        try {
            var output = new ByteArrayOutputStream();
            ImageIO.write(read(bytes, false), "png", output);
            if (output.size() > MAX_IMAGE_BYTES) throw new BusinessException("效果图文件超过保存限制");
            return output.toByteArray();
        } catch (IOException error) {
            throw new BusinessException("无法读取生图模型返回的图片");
        }
    }

    static void validatePng(byte[] bytes) {
        try { read(bytes, true); }
        catch (IOException malformed) { throw new BusinessException("生图服务未返回有效 PNG"); }
    }

    private static BufferedImage read(byte[] bytes, boolean requirePng) throws IOException {
        if (bytes.length > MAX_IMAGE_BYTES) throw new BusinessException("效果图文件超过保存限制");
        try (var stream = ImageIO.createImageInputStream(new ByteArrayInputStream(bytes))) {
            if (stream == null) throw new BusinessException("生图服务未返回有效图片");
            var readers = ImageIO.getImageReaders(stream);
            if (!readers.hasNext()) throw new BusinessException("生图服务未返回有效图片");
            var reader = readers.next();
            try {
                if (requirePng && !"png".equalsIgnoreCase(reader.getFormatName())) throw new BusinessException("生图服务未返回有效 PNG");
                reader.setInput(stream);
                if ((long) reader.getWidth(0) * reader.getHeight(0) > MAX_IMAGE_PIXELS) {
                    throw new BusinessException("效果图分辨率超过保存限制");
                }
                return reader.read(0);
            } finally { reader.dispose(); }
        }
    }
}
