package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class RenderInstanceAuditServiceTest {
    private final ObjectMapper json = new ObjectMapper();
    private final QwenVisionClient vision = mock(QwenVisionClient.class);
    private final RenderInstanceAuditService audit = new RenderInstanceAuditService(vision);

    @Test void aCabinetOrMergedSurfaceCannotCompleteTheThirdDesk() throws Exception {
        var scene = scene();
        var raw = observations("COMPLETE", "COMPLETE", "PARTIAL");
        assertEquals("FAIL",audit.normalize(raw,scene,false).path("status").asText());
        assertEquals(2,audit.normalize(raw,scene,false).path("completeDesks").asInt());
        ((ObjectNode)raw.path("observations").get(2)).put("state","MERGED");
        assertEquals("FAIL",audit.normalize(raw,scene,false).path("status").asText());
        ((ObjectNode)raw.path("observations").get(2)).put("kind","STORAGE").put("state","COMPLETE");
        assertEquals("FAIL",audit.normalize(raw,scene,false).path("status").asText());
    }

    @Test void distinguishesDistinctDesksFromOcclusionAndDuplicateEvidence() throws Exception {
        var scene = scene();
        assertEquals("PASS",audit.normalize(observations("COMPLETE","COMPLETE","COMPLETE"),scene,false).path("status").asText());
        assertEquals("UNCERTAIN",audit.normalize(observations("COMPLETE","COMPLETE","OCCLUDED"),scene,false).path("status").asText());
        ObjectNode raw=observations("COMPLETE","COMPLETE","COMPLETE");
        raw.withArray("observations").set(2,raw.path("observations").get(1).deepCopy());
        assertEquals("UNCERTAIN",audit.normalize(raw,scene,false).path("status").asText());
    }

    @Test void visualObservationSeesOnlyTheFinishedImage() throws Exception {
        byte[] pixels = new byte[]{1};
        when(vision.auditRender(anyString(),eq(List.of(pixels)))).thenReturn(observations("COMPLETE","COMPLETE","COMPLETE"));
        assertEquals("PASS",audit.audit(pixels,scene(),false).path("status").asText());
        verify(vision).auditRender(anyString(),eq(List.of(pixels)));
    }

    private ObjectNode observations(String... states) {
        var raw=json.createObjectNode();var rows=raw.putArray("observations");
        for(int i=0;i<states.length;i++) {
            var item=rows.addObject().put("kind","DESK").put("state",states[i]);
            item.putArray("bbox").add(i*250).add(40).add(i*250+100).add(150);
            item.putArray("anchor").add(i*250+50).add(70);
        }
        return raw;
    }

    private ObjectNode scene() throws Exception {
        return (ObjectNode)json.readTree("""
            {"zone":{"polygon":[[0,0],[5000,0],[5000,3000],[0,3000]]},"furniture":[
             {"id":"D1","label":"职员桌","x":0,"y":500,"w":1200,"h":600},
             {"id":"D2","label":"职员桌","x":1200,"y":500,"w":1200,"h":600},
             {"id":"D3","label":"职员桌","x":2400,"y":500,"w":1200,"h":600}]}
            """);
    }
}
