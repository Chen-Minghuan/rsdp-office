package com.rsdp.officeproduct.importer.service.prompt;

import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

public final class PromptResources {
    private PromptResources() {}

    public record VersionedPrompt(String body, String version) {}

    public static VersionedPrompt loadVersioned(String path) {
        String body = load(path);
        String firstLine = body.lines().findFirst().orElse("");
        if (!firstLine.matches("<!-- prompt-version: [0-9]+\\.[0-9]+\\.[0-9]+ -->")) {
            throw new IllegalStateException("AI 提示词缺少版本头：" + path);
        }
        String version = firstLine.replace("<!-- prompt-version: ", "").replace(" -->", "");
        return new VersionedPrompt(body, version);
    }

    public static String load(String path) {
        try (var input = new ClassPathResource(path).getInputStream()) {
            String prompt = new String(input.readAllBytes(), StandardCharsets.UTF_8);
            if (prompt.isBlank()) throw new IllegalStateException("AI 提示词资源为空：" + path);
            return prompt;
        } catch (IOException error) {
            throw new IllegalStateException("AI 提示词资源无法加载：" + path, error);
        }
    }
}
