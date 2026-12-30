package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.JsonNodeFactory;
import com.rsdp.officeproduct.importer.service.VisionImagePreparer;
import java.util.ArrayList;
import java.util.List;

final class RenderGenerationImages {
    enum ImageRole {
        CLEAN_GUIDE, THREE_SCENE, DECORATED_THREE_SCENE, CLEAN_PLAN, SEMANTIC_PLAN,
        INSTANCE_LAYOUT_GUIDE, FURNITURE_BINDING_GUIDE, PRODUCT_BOARD
    }

    record ImageReference(ImageRole role, int number, int boardIndex) {
        String label() { return "图" + number; }
    }

    private record GenerationImage(ImageReference reference, String url, String sha256, byte[] bytes) {}
    private final List<GenerationImage> images = new ArrayList<>();

    void add(ImageRole role, String url, byte[] bytes) {
        add(new ImageReference(role, images.size() + 1, -1), url, bytes);
    }

    void addBoard(int boardIndex, String url, byte[] bytes) {
        add(new ImageReference(ImageRole.PRODUCT_BOARD, images.size() + 1, boardIndex), url, bytes);
    }

    private void add(ImageReference reference, String url, byte[] bytes) {
        images.add(new GenerationImage(reference, url, VisionImagePreparer.sha256(bytes), bytes));
    }

    List<byte[]> bytes() { return images.stream().map(GenerationImage::bytes).toList(); }
    List<ImageReference> references() { return images.stream().map(GenerationImage::reference).toList(); }

    ArrayNode manifest() {
        var manifest = JsonNodeFactory.instance.arrayNode();
        for (var image : images) {
            manifest.addObject().put("role", image.reference().role().name())
                .put("url", image.url()).put("sha256", image.sha256());
        }
        return manifest;
    }
}
