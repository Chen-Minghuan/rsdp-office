package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest.SceneReference.InstanceProjection;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.service.vision.VisionModel;
import com.rsdp.officeproduct.importer.service.vision.VisionResult;
import com.rsdp.officeproduct.importer.service.QwenVisionClient;
import org.junit.jupiter.api.Test;
import java.util.List;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RenderProductAuditServiceTest {
    private final ObjectMapper json=new ObjectMapper();
    private final QwenVisionClient vision=mock(QwenVisionClient.class);
    private final RenderProductAuditService service=new RenderProductAuditService(vision);
    private final RenderProductHotspotService hotspots = new RenderProductHotspotService(new RenderProperties());
    private RenderFurnitureBindings.Prepared bindings() {
        return new RenderFurnitureBindings.Prepared(List.of(
            new RenderFurnitureBindings.Binding("F1","A","职员桌","空间左侧后侧",0,0,0,"SKU-1","P1"),
            new RenderFurnitureBindings.Binding("F2","B","访客椅","空间右侧前侧",0,0,0,"","")
        ));
    }
    private ObjectNode passRaw() throws Exception {
        return (ObjectNode)json.readTree("""
            {"furnitureCount":{"expected":2,"observed":2,"status":"PASS"},
             "layout":{"status":"PASS","reason":""},"imageQuality":{"status":"PASS","reason":""},
             "composition":{"singleScene":true,"containsReferenceBoard":false,"containsPlan":false,"containsLabels":false,"containsCollage":false,"status":"PASS","reason":""},
             "items":[{"furnitureReferenceId":"F1","productReferenceId":"P1","status":"PASS","reason":""}],"providerRequestId":"req"}
            """);
    }
    @Test void normalizesPassFailAndMissingProductEvidence() throws Exception {
        var raw=passRaw();
        var pass=service.normalize(raw,bindings());assertEquals("PASS",pass.path("status").asText());assertEquals(2,pass.path("furnitureCount").path("expected").asInt());assertEquals("req",pass.path("providerRequestId").asText());
        ((ObjectNode)raw.path("furnitureCount")).put("status","FAIL");
        assertEquals("FAIL",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();raw.putArray("items");
        var missing=service.normalize(raw,bindings());assertEquals("UNCERTAIN",missing.path("status").asText());assertEquals("UNCERTAIN",missing.path("items").get(0).path("status").asText());
    }
    @Test void deterministicChecksRejectContradictoryOrIncompleteAudits() throws Exception {
        var raw=passRaw();((ObjectNode)raw.path("furnitureCount")).put("observed",1);
        assertEquals("FAIL",service.normalize(raw,bindings()).path("status").asText(),"数量矛盾不能被模型的PASS覆盖");
        raw=passRaw();((ObjectNode)raw.path("furnitureCount")).remove("expected");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();((ObjectNode)raw.path("furnitureCount")).put("expected",3);
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();((ObjectNode)raw.path("furnitureCount")).remove("observed");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();raw.remove("composition");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();((ObjectNode)raw.path("composition")).remove("singleScene");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();((ObjectNode)raw.path("composition")).put("singleScene",false);
        assertEquals("FAIL",service.normalize(raw,bindings()).path("status").asText());
        raw=passRaw();((ObjectNode)raw.path("items").get(0)).put("productReferenceId","P2");
        var wrongProduct=service.normalize(raw,bindings());assertEquals("FAIL",wrongProduct.path("status").asText());
        assertEquals("P1",wrongProduct.path("items").get(0).path("productReferenceId").asText());
        assertEquals("P2",wrongProduct.path("items").get(0).path("observedProductReferenceId").asText());
        raw=passRaw();((ObjectNode)raw.path("items").get(0)).remove("productReferenceId");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings()).path("status").asText());
    }

    @Test void automaticCompositionDistinguishesPossibleOcclusionFromExtraFurniture() throws Exception {
        var raw=passRaw();
        var count=(ObjectNode)raw.path("furnitureCount");
        count.put("observed",1).put("status","UNCERTAIN");
        assertEquals("UNCERTAIN",service.normalize(raw,bindings(),null,true).path("furnitureCount").path("status").asText());
        assertEquals("FAIL",service.normalize(raw,bindings()).path("furnitureCount").path("status").asText());
        count.put("observed",3);
        assertEquals("FAIL",service.normalize(raw,bindings(),null,true).path("furnitureCount").path("status").asText());
    }
    @Test void locationDoesNotRequireQualityPassOrProductIdentity() throws Exception {
        var projections = List.of(
            new InstanceProjection("A", "VISIBLE", json.readTree("[50,100,250,500]")),
            new InstanceProjection("B", "NOT_VISIBLE", null));
        var pending = RenderProductHotspotService.prepare(bindings(), projections);
        assertEquals(1, pending.path("totalCount").asInt());
        var raw = passRaw();
        var observation = (ObjectNode) raw.at("/items/0");
        observation.put("identityStatus", "CONFIRMED").put("visibility", "VISIBLE").set("resultBbox1000", json.readTree("[51,110,248,501]"));
        var model = mock(VisionModel.class);
        when(model.settings()).thenReturn(new VisionModel.Settings("studio", "custom", null, "openAI", "https://relay.test", "key", true));
        var models = mock(RenderLocationModelResolver.class);
        when(models.resolve(eq("studio"), any())).thenReturn(model);
        when(model.recognize(any())).thenReturn(new VisionResult(raw, "custom", "req", json.createObjectNode()));
        var locator = new RenderProductLocationService(models, hotspots, new RenderProperties());
        java.util.function.Supplier<ObjectNode> resolve = () -> locator.locate(pending, () -> new byte[]{1}, () -> new byte[]{2}, Long.MAX_VALUE, "studio", json.createObjectNode());
        var verified = resolve.get();
        verify(model).recognize(argThat(request -> request.prompt().contains("resultBbox1000")));
        verifyNoInteractions(vision);
        assertEquals("READY",verified.path("status").asText());
        assertEquals(51, verified.at("/items/0/resultBbox1000/0").asInt());
        assertEquals("PENDING",pending.path("status").asText());
        for (var box : List.of("[0,0,0,0]", "[50,100,250,1001]", "[600,100,100,500]", "[50,100,\"250\",500]")) {
            observation.set("resultBbox1000", json.readTree(box));
            assertEquals("UNAVAILABLE",resolve.get().path("status").asText());
        }
        observation.set("resultBbox1000", json.readTree("[600,100,800,500]"));
        assertEquals("DEVIATION", resolve.get().at("/items/0/projectionStatus").asText());
        assertEquals(1, resolve.get().path("candidateCount").asInt());
        observation.set("resultBbox1000", projections.getFirst().bbox1000());
        observation.put("productReferenceId", "P2").put("status", "FAIL");
        raw.withObject("/composition").put("status", "FAIL");
        assertEquals("LOCATED", resolve.get().at("/items/0/status").asText());
        observation.put("identityStatus", "UNCERTAIN");
        assertEquals("CANDIDATE", resolve.get().at("/items/0/status").asText());
        observation.put("productReferenceId", "P1").put("visibility", "OCCLUDED");
        assertEquals("UNAVAILABLE", resolve.get().path("status").asText());
        observation.put("visibility", "VISIBLE");
        raw.withArray("items").add(observation.deepCopy());
        assertEquals("UNAVAILABLE", resolve.get().path("status").asText());
    }

    @Test void repeatedProductsStaySeparateAndAmbiguousLocationsAreSuppressed() throws Exception {
        var bindings = new RenderFurnitureBindings.Prepared(List.of(this.bindings().items().getFirst(),
            new RenderFurnitureBindings.Binding("F2","B","职员桌","前侧",0,0,0,"SKU-1","P1")));
        var first = new InstanceProjection("A", "VISIBLE", json.readTree("[0,0,200,200]"));
        var second = new InstanceProjection("B", "VISIBLE", json.readTree("[50,0,250,200]"));
        assertThrows(BusinessException.class, () -> RenderProductHotspotService.prepare(bindings,List.of(first,first)));
        assertThrows(BusinessException.class, () -> RenderProductHotspotService.prepare(bindings,List.of(first,new InstanceProjection("X","NOT_VISIBLE",null))));
        assertThrows(BusinessException.class, () -> RenderProductHotspotService.prepare(bindings,List.of(first,new InstanceProjection("B","VISIBLE",json.readTree("[1.5,0,100,300]")))));
        var pending = RenderProductHotspotService.prepare(bindings,List.of(second,first));
        var audit = passRaw();
        var item = (ObjectNode) audit.at("/items/0");
        item.put("identityStatus","CONFIRMED").put("visibility","VISIBLE").set("resultBbox1000",first.bbox1000());
        assertEquals("PARTIAL",hotspots.resolve(pending,audit).path("status").asText());
        var other = item.deepCopy().put("furnitureReferenceId","F2");
        audit.withArray("items").add(other);
        assertEquals("CONFLICT",hotspots.resolve(pending,audit).at("/items/0/reason").asText());
        other.set("resultBbox1000",second.bbox1000());
        assertEquals(2,hotspots.resolve(pending,audit).path("locatedCount").asInt());
    }

    @Test void auditIncludesArchitecturalFactsAndProductVisualProfiles() throws Exception {
        var products=json.createArrayNode();var product=products.addObject().put("productId","SKU-1");product.putArray("candidateImages").addObject().put("imageUrl","/uploads/images/private.png");product.putObject("visualProfile").put("appearancePrompt","保持单侧柜体").putArray("views").addObject().put("imageId","P1-V1");
        var facts=json.createObjectNode().put("openingsKnown",true);facts.putArray("openings").addObject().put("kind","WINDOW");
        var raw=passRaw();raw.putObject("architecture").put("status","FAIL").put("reason","窗缺失");
        when(vision.auditRender(anyString(),anyList())).thenReturn(raw);
        var result=service.audit(new byte[]{1},new byte[]{2},List.of(),bindings(),products,facts);
        assertEquals("FAIL",result.path("status").asText());assertEquals("窗缺失",result.path("architecture").path("reason").asText());
        verify(vision).auditRender(argThat(prompt->prompt.contains("建筑事实") && prompt.contains("保持单侧柜体") && prompt.contains("后续图片作为输入参考资料存在") && prompt.contains("这里的“成品”始终只指图1") && !prompt.contains("candidateImages") && !prompt.contains("private.png") && !prompt.contains("P1-V1")),anyList());
    }
    @Test void auditUsesResultGuideAndProductBoardWithoutRetryingGeneration() throws Exception {
        when(vision.auditRender(anyString(),anyList())).thenReturn(passRaw());
        var result=service.audit(new byte[]{1},new byte[]{2},List.of(new byte[]{3}),bindings(),json.createArrayNode());
        assertEquals("PASS",result.path("status").asText());
        verify(vision,times(1)).auditRender(argThat(prompt->prompt.contains("应沿用图2的机位")
            && prompt.contains("仅看见同款出现在其他位置不能给通过")),argThat(images->images.size()==3));
        assertEquals("UNAVAILABLE",service.unavailable().path("status").asText());
    }
}
