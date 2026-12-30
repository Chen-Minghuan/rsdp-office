package com.rsdp.officeproduct.importer.service.prompt;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class PromptResourcesTest {
    @Test
    void drawingPromptsAreVersionedAndUseTheFiveAgreedSections() {
        List<String> paths = List.of(
            "prompts/vision/space-recognition.md",
            "prompts/vision/room-labels.md",
            "prompts/vision/dimension-recognition.md",
            "prompts/vision/functional-zone-classification.md",
            "prompts/vision/furniture-recognition.md"
        );

        for (String path : paths) {
            PromptResources.VersionedPrompt prompt = PromptResources.loadVersioned(path);
            assertTrue(prompt.version().matches("[0-9]+\\.[0-9]+\\.[0-9]+"), path);
            assertFalse(prompt.body().isBlank(), path);
            for (String heading : List.of("## role", "## task", "## context", "## output", "## constraints")) {
                assertTrue(prompt.body().contains(heading), path + " missing " + heading);
            }
        }
    }
}
