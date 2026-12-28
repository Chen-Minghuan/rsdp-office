package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.rsdp.officeproduct.importer.office.service.RenderProductHotspotService.Box;
import javax.imageio.ImageIO;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

record RenderLocationCrop(int width, int height, int left, int top, int right, int bottom) {
    static RenderLocationCrop of(BufferedImage image, Box region) {
        int width = image.getWidth(), height = image.getHeight();
        return new RenderLocationCrop(width, height, region.left() * width / 1000, region.top() * height / 1000,
            Math.ceilDiv(region.right() * width, 1000), Math.ceilDiv(region.bottom() * height, 1000));
    }

    byte[] png(BufferedImage image) throws IOException {
        var output = new ByteArrayOutputStream();
        ImageIO.write(image.getSubimage(left, top, right - left, bottom - top), "png", output);
        return output.toByteArray();
    }

    ArrayNode map(Box local) {
        return JsonNodeFactory.instance.arrayNode()
            .add(Math.round((left * 1000f + local.left() * (right - left)) / width))
            .add(Math.round((top * 1000f + local.top() * (bottom - top)) / height))
            .add(Math.round((left * 1000f + local.right() * (right - left)) / width))
            .add(Math.round((top * 1000f + local.bottom() * (bottom - top)) / height));
    }
}
