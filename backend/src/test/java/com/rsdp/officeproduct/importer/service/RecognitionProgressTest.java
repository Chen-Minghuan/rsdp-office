package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;

import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RecognitionProgressTest {
    @Test
    void dimensionSupplementDoesNotReopenOrReplaceMainDone() {
        ObjectMapper json = new ObjectMapper();
        List<ObjectNode> published = new ArrayList<>();
        RecognitionProgress progress = new RecognitionProgress(json, published::add);
        progress.stage("DONE");

        progress.supplement("dimensions", "READY", System.nanoTime());

        ObjectNode snapshot = published.get(published.size() - 1);
        assertEquals("DONE", snapshot.path("stage").asText());
        assertEquals("READY", snapshot.path("supplement").path("dimensions").path("status").asText());
        assertEquals(2, published.size());
    }
}
