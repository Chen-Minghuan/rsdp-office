package com.rsdp.officeproduct.importer.service.prompt;

import java.io.IOException;
import java.io.StringReader;
import java.util.Properties;

/** UTF-8 prompt fragments with named keys and positional parameters. */
public final class PromptBundle {
    private final Properties prompts = new Properties();

    public PromptBundle(String path) {
        try {
            prompts.load(new StringReader(PromptResources.load(path)));
        } catch (IOException error) {
            throw new IllegalStateException("AI 提示词资源无法解析：" + path, error);
        }
    }

    public String get(String key, Object... parameters) {
        String template = prompts.getProperty(key);
        if (template == null || template.isBlank()) throw new IllegalStateException("AI 提示词资源缺少配置项：" + key);
        return parameters.length == 0 ? template : template.formatted(parameters);
    }
}
