package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.*;
import com.rsdp.officeproduct.importer.service.*;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionOperations;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.time.LocalDateTime;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class RenderPreviewServiceTest {
    private final ObjectMapper json=new ObjectMapper().findAndRegisterModules();
    private final OfficeService office=mock(OfficeService.class);
    private final RenderProductReferences products=mock(RenderProductReferences.class);
    private final RenderProductAuditService productAudit=mock(RenderProductAuditService.class);
    private final RenderGeometryAuditService geometryAudit=mock(RenderGeometryAuditService.class);
    private final RenderInstanceAuditService instanceAudit=mock(RenderInstanceAuditService.class);
    private final RenderLayoutContext physicalContext=new RenderLayoutContext(mock(FloorPlanService.class));
    private final OfficeWorkspaceLockMapper projects=mock(OfficeWorkspaceLockMapper.class);
    private final RenderPreviewMapper mapper=mock(RenderPreviewMapper.class);
    private final QwenImageClient provider=mock(QwenImageClient.class);
    private final MiniMaxImageClient miniMax=mock(MiniMaxImageClient.class);
    private final TtapiImageClient ttapi=mock(TtapiImageClient.class);
    private final RenderPreviewFiles files=mock(RenderPreviewFiles.class);
    private final RenderProperties properties=new RenderProperties();
    private final Map<String,RenderPreview> records=new HashMap<>();
    private final OfficeProposalConfirmationService confirmations=mock(OfficeProposalConfirmationService.class);
    private final OfficeProjectAccessService access=mock(OfficeProjectAccessService.class);
    private final TransactionOperations transactions=mock(TransactionOperations.class);
    private final RenderPreviewService service=new RenderPreviewService(office,products,productAudit,geometryAudit,instanceAudit,physicalContext,projects,mapper,provider,miniMax,ttapi,files,properties,json,
        confirmations,access,transactions);
    private CanvasDto canvas;
    private ArrayNode objects;

    @BeforeEach void setup() throws Exception {
        when(transactions.execute(any())).thenAnswer(call->((TransactionCallback<Object>)call.getArgument(0)).doInTransaction(null));
        objects=(ArrayNode)json.readTree("""
            [{"id":"ROOM","kind":"zone","name":"L形办公室","reviewUnit":"mm","evidenceKind":"MANUAL",
              "polygon":[[-6000,-4000],[0,-4000],[0,-2000],[-2000,-2000],[-2000,0],[-6000,0]]},
             {"id":"F1","kind":"furniture","zoneId":"ROOM","label":"办公桌","x":-5500,"y":-3500,"w":1200,"h":600,"rotation":90,"productId":""}]
            """);
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(RenderProductReferences.Prepared.empty());
        canvas=new CanvasDto(); canvas.setRevision(3); sync();
        when(office.getCanvas("PROJECT")).thenAnswer(call->canvas);
        when(projects.lockWorkspace("PROJECT")).thenReturn(1);
        when(provider.base()).thenReturn(properties.getBaseUrl());
        when(ttapi.base()).thenReturn(properties.getTtapi().getBaseUrl());
        when(provider.submit(eq("qwen-image-3.0"),anyList(),anyString(),any())).thenReturn(json.readTree("{\"output\":{\"task_id\":\"task-1\"},\"request_id\":\"req-1\"}"));
        when(files.reference(anyString(),any())).thenReturn("/uploads/render-previews/reference.png");
        when(files.download(anyString(),anyString())).thenReturn("/uploads/render-previews/result.png");
        when(files.read(anyString())).thenReturn(new byte[]{1,2,3});
        when(productAudit.audit(any(),any(),anyList(),any(),any(),any(),anyBoolean())).thenReturn(json.createObjectNode().put("status","PASS"));
        when(productAudit.unavailable()).thenReturn(json.createObjectNode().put("status","UNAVAILABLE"));
        when(geometryAudit.audit(any(),any(),any(),any())).thenReturn(json.createObjectNode().put("status","PASS"));
        when(geometryAudit.unavailable()).thenReturn(json.createObjectNode().put("status","UNAVAILABLE"));
        when(mapper.insert(any())).thenAnswer(call->{ RenderPreview r=call.getArgument(0); records.put(r.getPreviewId(),r); return 1; });
        when(mapper.byChange(eq("PROJECT"),anyString())).thenAnswer(call->records.values().stream().filter(r->r.getClientChangeId().equals(call.getArgument(1))).findFirst().orElse(null));
        when(mapper.lock(eq("PROJECT"),anyString())).thenAnswer(call->records.get(call.getArgument(1)));
        when(mapper.updateSnapshot(any())).thenReturn(1);
    }
    private void sync() { canvas.setObjects(json.convertValue(objects,new com.fasterxml.jackson.core.type.TypeReference<List<Object>>(){})); }
    @Test void readsSpacingFromSavedLayoutWithoutSubmittingARender() {
        var response = service.layoutSpacing("PROJECT", "ROOM", null);
        assertEquals("F1", response.path("snapshot").path("furniture").get(0).path("id").asText());
        var module = response.path("spacing").path("modules").get(0);
        assertEquals("F1", module.path("furnitureId").asText());
        assertFalse(module.has("nearest"));
        verifyNoInteractions(provider, mapper, products);
    }

    @Test void adminReadsActiveRenderWithoutAdvancingItsStatus() {
        var pending = new RenderPreview();
        pending.setPreviewId("PREVIEW");
        pending.setProjectId("PROJECT");
        pending.setZoneId("ROOM");
        pending.setStatus("RUNNING");
        pending.setSnapshotJson(RenderPreviewScene.snapshot(objects, "ROOM").toString());
        when(access.isSystemAdminView()).thenReturn(true);
        when(mapper.findByFloorAndId("PROJECT", "PREVIEW")).thenReturn(pending);

        var response = service.get("PROJECT", "PREVIEW");

        assertEquals("RUNNING", response.path("status").asText());
        assertEquals("RUNNING", pending.getStatus());
        assertEquals("ROOM", response.path("snapshot").path("zone").path("id").asText());
        verify(access).requireFloorAccess("PROJECT");
        verify(mapper).findByFloorAndId("PROJECT", "PREVIEW");
        verifyNoMoreInteractions(mapper);
        verifyNoInteractions(transactions, provider, miniMax, ttapi, files, productAudit, geometryAudit);
    }
    private RenderPreviewRequest request() {
        RenderPreviewRequest r=new RenderPreviewRequest(); r.setClientChangeId("CHANGE-1"); r.setZoneId("ROOM"); r.setCanvasRevision(3);
        r.setExpectedSnapshot(RenderPreviewScene.snapshot(objects,"ROOM")); r.setStyle("现代简约"); r.setView("ISOMETRIC"); r.setInstructions(""); return r;
    }

    @Test void generatesWithoutProductsAndMakesRepeatedRequestsIdempotent() {
        var first=service.create("PROJECT",request());
        var repeated=service.create("PROJECT",request());
        assertEquals(first.path("previewId"),repeated.path("previewId")); assertEquals("CONCEPT_PREVIEW",first.path("purpose").asText());
        assertFalse(first.path("stale").asBoolean()); assertFalse(first.has("snapshotJson")); assertFalse(first.has("prompt"));
        assertEquals(6,first.path("snapshot").path("zone").path("polygon").size());
        verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),argThat(prompt->!prompt.contains("图3为带P编号")),any());
        var changed=request(); changed.setStyle("工业风"); assertThrows(BusinessException.class,()->service.create("PROJECT",changed));
    }

    @Test void automaticCompositionKeepsSceneConstraintsAndSkipsFixedProjectionAudit() throws Exception {
        var automatic=request();
        automatic.setView("AUTO");automatic.setStyle(null);automatic.setInstructions("柔和自然光");
        var created=service.create("PROJECT",automatic);
        String id=created.path("previewId").asText();
        assertEquals("AUTO",created.path("view").asText());
        assertEquals("自动风格",created.path("style").asText());
        assertEquals(id,service.create("PROJECT",automatic).path("previewId").asText());
        verify(provider).submit(eq("qwen-image-3.0"),argThat(images->images.size()==2),argThat(prompt->
            prompt.contains("自行选择装修风格")&&prompt.contains("室内摄影机位")&&prompt.contains("柔和自然光")
                &&prompt.contains("家具数量")&&prompt.contains("worldGroundPolygon")
                &&!prompt.contains("决定最终相机")&&!prompt.contains("guidePolygon1000")),any());

        when(provider.poll(anyString(),anyString())).thenReturn(json.readTree("""
            {"output":{"task_status":"SUCCEEDED","choices":[{"message":{"content":[{"image":"https://result.oss-cn-beijing.aliyuncs.com/image.png"}]}}]}}
            """));
        var done=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",done.path("status").asText());
        assertEquals("PASS",done.path("qualityAudit").path("status").asText());
        assertFalse(done.has("geometryAudit"));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(true));
        verifyNoInteractions(geometryAudit);
    }

    @Test void miniMaxUsesSameSnapshotAndSavesTheImageFromExactlyOneBackgroundCall() {
        properties.setModel("MiniMax-H3-Image");
        when(miniMax.base()).thenReturn("https://api.minimax.cn/v1");
        byte[] png={1,2,3};
        when(miniMax.generate(eq("MiniMax-H3-Image"),anyList(),anyString()))
            .thenReturn(new MiniMaxImageClient.GeneratedImage("h3-request",png));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/h3.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request());
        String id=created.path("previewId").textValue();
        assertEquals("SUBMITTING",created.path("status").textValue());
        assertEquals("MiniMax-H3-Image",created.path("model").textValue());
        assertEquals("automatic",created.path("generationExperiment").path("promptExtendMode").textValue());
        assertEquals(id,service.create("PROJECT",request()).path("previewId").textValue());
        assertEquals("SUBMITTING",service.get("PROJECT",id).path("status").textValue());
        verify(miniMax).execute(task.capture());
        verify(miniMax,never()).generate(anyString(),anyList(),anyString());

        task.getValue().run();
        var saved=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",saved.path("status").textValue());
        assertEquals("h3-request",saved.path("providerRequestId").textValue());
        assertEquals("/uploads/render-previews/h3.png",saved.path("imageUrl").textValue());
        assertEquals(created.path("snapshot"),saved.path("snapshot"));
        assertEquals("PASS",saved.path("geometryAudit").path("status").textValue());
        verify(miniMax).generate(eq("MiniMax-H3-Image"),argThat(images->images.size()==2),anyString());
        verifyNoInteractions(provider);
    }

    @Test void qwenPreserveLayoutUsesCapturedGeometryAndStoresTheIndependentAudit() throws Exception {
        var request=request();request.setView("AUTO");request.setPreserveLayout(true);
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        var scene=request.getExpectedSnapshot();
        var frame=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene)).guideFrame();
        byte[] png=RenderSceneGuide.png(scene,"ISOMETRIC");
        request.setSceneReference(new RenderPreviewRequest.SceneReference("data:image/png;base64,"+Base64.getEncoder().encodeToString(png),
            new RenderPreviewRequest.Frame(RenderSpatialControl.IMAGE_WIDTH-frame.tx(),frame.ty(),frame.scale())));
        when(provider.poll(anyString(),anyString())).thenReturn(json.readTree("""
            {"output":{"task_status":"SUCCEEDED","choices":[{"message":{"content":[{"image":"https://result.oss-cn-beijing.aliyuncs.com/image.png"}]}}]}}
            """));
        when(instanceAudit.audit(any(),any(),eq(true))).thenReturn(json.createObjectNode().put("status","FAIL"));

        var created=service.create("PROJECT",request);
        assertTrue(created.path("preserveLayout").asBoolean());
        assertEquals("INSTANCE_LAYOUT_GUIDE",created.at("/productReferences/generationImages/1/role").asText());
        verify(provider).submit(eq("qwen-image-3.0"),argThat(images->Arrays.equals(png,images.getFirst())),
            argThat(prompt->prompt.contains("各自的桌腿")&&prompt.contains("沿用图1的机位")),argThat(options->!options.promptExtend()));
        var done=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",done.path("status").asText());
        assertEquals("FAIL",done.at("/instanceAudit/status").asText());
        assertEquals("/uploads/render-previews/reference.png",done.path("layoutSafeImageUrl").asText());
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(false));
        verify(instanceAudit).audit(any(),any(),eq(true));
    }

    @Test void miniMaxRejectsUnsupportedSeedAndReportsBusyWithoutCallingTheVendor() {
        properties.setModel("MiniMax-H3-Image");
        var seeded=request();seeded.setSeed(123L);
        assertThrows(BusinessException.class,()->service.create("PROJECT",seeded));
        assertTrue(records.isEmpty());

        doThrow(new java.util.concurrent.RejectedExecutionException()).when(miniMax).execute(any());
        var failed=service.create("PROJECT",request());
        assertEquals("FAILED",failed.path("status").textValue());
        assertTrue(failed.path("errorMessage").asText().contains("稍后重新生成"));
        verify(miniMax,never()).generate(anyString(),anyList(),anyString());
    }

    @Test void miniMaxUsesTheSharedWhiteModelImageAndBindsItToTheRequest() {
        properties.setModel("MiniMax-H3-Image");
        var request=request();request.setView("AUTO");
        var scene=request.getExpectedSnapshot();
        var spatial=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene));
        var frame=spatial.guideFrame();
        var projection=new RenderPreviewRequest.Frame(RenderSpatialControl.IMAGE_WIDTH-frame.tx(),frame.ty(),frame.scale());
        byte[] png=RenderSceneGuide.png(scene,"ISOMETRIC");
        request.setSceneReference(new RenderPreviewRequest.SceneReference("data:image/png;base64,"+Base64.getEncoder().encodeToString(png),projection));
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        when(miniMax.generate(anyString(),anyList(),anyString())).thenReturn(new MiniMaxImageClient.GeneratedImage("req-three",png));
        when(files.savePngResult(anyString(),any())).thenReturn("/uploads/render-previews/three.png");

        var created=service.create("PROJECT",request);
        assertEquals("sharedThreeScene",created.path("sourceType").asText());
        var references=created.path("productReferences");
        assertEquals("THREE_SCENE",references.path("generationImages").get(0).path("role").asText());
        assertTrue(references.path("spatialControl").path("frames").path("guide").path("flipX").asBoolean());
        assertEquals(created.path("previewId"),service.create("PROJECT",request).path("previewId"));
        request.setSceneReference(null);
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verify(miniMax).execute(task.capture());task.getValue().run();
        verify(miniMax).generate(eq("MiniMax-H3-Image"),argThat(images->images.size()==2&&Arrays.equals(png,images.getFirst())),anyString());
    }

    @Test void switchingTheModelStillLetsAnIdenticalRequestRecoverAnExistingQwenTask() {
        var first=service.create("PROJECT",request());
        properties.setModel("MiniMax-H3-Image");
        assertEquals(first.path("previewId"),service.create("PROJECT",request()).path("previewId"));
        verify(provider).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
        verifyNoInteractions(miniMax);
    }

    @Test void selectedModelOverridesTheDefaultAndCannotChangeOnTheSameRequestId() {
        properties.setModel("MiniMax-H3-Image");
        var selected=request();selected.setModel("qwen-image-3.0");
        var qwen=service.create("PROJECT",selected);
        assertEquals("qwen-image-3.0",qwen.path("model").textValue());
        assertEquals(qwen.path("previewId"),service.create("PROJECT",selected).path("previewId"));
        verify(provider).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
        selected.setModel("MiniMax-H3-Image");
        assertThrows(BusinessException.class,()->service.create("PROJECT",selected));
        verifyNoInteractions(miniMax);

        selected.setClientChangeId("CHANGE-H3");
        var h3=service.create("PROJECT",selected);
        assertEquals("MiniMax-H3-Image",h3.path("model").textValue());
        verify(miniMax).execute(any());
    }

    @Test void modelListOnlyOffersConfiguredProvidersAndFallsBackFromAnUnavailableDefault() {
        properties.setModel("MiniMax-H3-Image");
        when(provider.available()).thenReturn(true);
        assertEquals(new RenderPreviewService.ModelOptions("qwen-image-3.0",List.of("qwen-image-3.0")),service.modelOptions());
        when(miniMax.available()).thenReturn(true);
        assertEquals(new RenderPreviewService.ModelOptions("MiniMax-H3-Image",List.of("qwen-image-3.0","MiniMax-H3-Image")),service.modelOptions());
        when(ttapi.available()).thenReturn(true);
        properties.setModel(TtapiImageClient.MODEL);
        assertEquals(new RenderPreviewService.ModelOptions(TtapiImageClient.MODEL,
            List.of("qwen-image-3.0","MiniMax-H3-Image",TtapiImageClient.MODEL)),service.modelOptions());
    }

    @Test void nanoBananaPollsItsOwnJobAndRetriesDownloadWithoutResubmitting() {
        var request=request();request.setModel(TtapiImageClient.MODEL);request.setView("AUTO");
        String imageUrl="https://cloudflarer2.ttapi.io/render.jpg";
        when(ttapi.submit(anyList(),anyString())).thenReturn(new TtapiImageClient.Submission("banana-job","banana-request"));
        when(ttapi.poll("banana-job")).thenReturn(new TtapiImageClient.Result("PENDING",null),new TtapiImageClient.Result("SUCCEEDED",imageUrl));
        when(files.downloadTtapi(anyString(),eq(imageUrl))).thenThrow(new BusinessException("下载异常"))
            .thenReturn("/uploads/render-previews/banana.png");

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("PENDING",created.path("status").asText());
        assertEquals(TtapiImageClient.DEFAULT_BASE_URL,records.get(id).getProviderBaseUrl());
        assertEquals("PENDING",service.get("PROJECT",id).path("status").asText());
        assertThrows(BusinessException.class,()->service.get("PROJECT",id));
        assertEquals("PENDING",records.get(id).getStatus());
        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        var finished=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",finished.path("status").asText());
        assertEquals("/uploads/render-previews/banana.png",finished.path("imageUrl").asText());
        assertEquals("banana-request",records.get(id).getProviderRequestId());
        verify(ttapi).submit(argThat(images->images.size()==2),anyString());
        verifyNoInteractions(provider,miniMax);
    }

    @Test void nanoBananaOpenAiModeRunsInBackgroundAndSavesPngResult() {
        when(ttapi.openAiMode()).thenReturn(true);
        var request=request();request.setModel(TtapiImageClient.MODEL);request.setView("AUTO");
        byte[] png={4,5,6};
        when(ttapi.generateOpenAi(anyList(),anyString())).thenReturn(new TtapiImageClient.OpenAiImage("chatcmpl-abc",png,null));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/banana-openai.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("SUBMITTING",created.path("status").asText());
        verify(ttapi).execute(task.capture());
        assertEquals("SUBMITTING",service.get("PROJECT",id).path("status").asText());
        verify(ttapi,never()).generateOpenAi(anyList(),anyString());

        task.getValue().run();
        var result=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",result.path("status").asText());
        assertEquals("/uploads/render-previews/banana-openai.png",result.path("imageUrl").asText());
        assertEquals("chatcmpl-abc",records.get(id).getProviderRequestId());
        assertEquals(TtapiImageClient.DEFAULT_BASE_URL,records.get(id).getProviderBaseUrl());
        assertFalse(result.path("auditPending").asBoolean());
        assertEquals("PASS",result.path("qualityAudit").path("status").asText());
        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        verify(ttapi,times(1)).generateOpenAi(anyList(),anyString());
        verify(ttapi,never()).submit(anyList(),anyString());
        verify(ttapi,never()).poll(anyString());
        verifyNoInteractions(provider,miniMax);
    }

    @Test void nanoBananaOpenAiModeDownloadsHttpsResultAndDoesNotRetryFailureOnPoll() {
        when(ttapi.openAiMode()).thenReturn(true);
        var request=request();request.setModel(TtapiImageClient.MODEL);request.setView("AUTO");
        String url="https://ai2.tokenspace.net.cn/images/out.png";
        when(ttapi.generateOpenAi(anyList(),anyString())).thenReturn(new TtapiImageClient.OpenAiImage("chatcmpl-url",null,url));
        when(files.downloadTtapi(anyString(),eq(url))).thenReturn("/uploads/render-previews/banana-url.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        var created=service.create("PROJECT",request);
        verify(ttapi).execute(task.capture());
        task.getValue().run();
        var ok=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",ok.path("status").asText());
        assertEquals("/uploads/render-previews/banana-url.png",ok.path("imageUrl").asText());

        when(ttapi.generateOpenAi(anyList(),anyString())).thenThrow(new BusinessException("生图鉴权失败，请核对网关密钥和模型权限"));
        var failedRequest=request();failedRequest.setModel(TtapiImageClient.MODEL);failedRequest.setView("AUTO");failedRequest.setClientChangeId("CHANGE-NB3-FAIL");
        var failedCreated=service.create("PROJECT",failedRequest);
        assertEquals("SUBMITTING",failedCreated.path("status").asText());
        task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        verify(ttapi,times(2)).execute(task.capture());
        task.getValue().run();
        var failed=service.get("PROJECT",failedCreated.path("previewId").asText());
        assertEquals("FAILED",failed.path("status").asText());
        assertEquals("生图鉴权失败，请核对网关密钥和模型权限",failed.path("errorMessage").asText());
        assertEquals("FAILED",service.get("PROJECT",failedCreated.path("previewId").asText()).path("status").asText());
        verify(ttapi,times(2)).generateOpenAi(anyList(),anyString());
        verify(ttapi,never()).submit(anyList(),anyString());
        verify(ttapi,never()).poll(anyString());
    }

    @Test void decorationUsesOnlyTheCapturedImageAndRemainsBoundToTheConfirmedScheme() {
        var request=decorationRequest();
        request.setConfirmationId("PROP-A");
        request.setInstructions("柔和自然光");
        when(confirmations.requireRenderScene("PROJECT","ROOM","PROP-A")).thenThrow(new BusinessException("方案已过期"));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verifyNoInteractions(ttapi,files);
        doReturn(request.getExpectedSnapshot()).when(confirmations).requireRenderScene("PROJECT","ROOM","PROP-A");
        var now=LocalDateTime.now();
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A",3,now,true));
        when(ttapi.submit(anyList(),anyString())).thenReturn(new TtapiImageClient.Submission("decor-job","decor-request"));
        String imageUrl="https://cloudflarer2.ttapi.io/decor.jpg";
        when(ttapi.poll("decor-job")).thenReturn(new TtapiImageClient.Result("SUCCEEDED",imageUrl));
        when(files.downloadTtapi(anyString(),eq(imageUrl))).thenReturn("/uploads/render-previews/decor.png");

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("PROP-A",created.path("confirmationId").asText());
        assertFalse(created.path("stale").asBoolean());
        assertEquals("decoratedThreeScene",created.path("sourceType").asText());
        assertEquals("oak",created.path("decoration").path("theme").asText());
        assertFalse(created.path("productImagesUsed").asBoolean());
        assertFalse(created.has("planGuideUrl"));
        var references=created.path("productReferences");
        assertEquals("DECORATED_THREE_SCENE",references.path("generationImages").get(0).path("role").asText());
        assertEquals(1,references.path("generationImages").size());
        byte[] png=RenderSceneReference.decode(request.getSceneReference()).png();
        verify(ttapi).submit(argThat(images->images.size()==1 && Arrays.equals(png,images.getFirst())),
            argThat(prompt->prompt.contains("保持图中 1 件家具") && prompt.contains("柔和自然光") && prompt.length()<210));

        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        request.setDecoration(new RenderPreviewRequest.Decoration("oak",false,true,false));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A",3,now,false));
        var result=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",result.path("status").asText());
        assertTrue(result.path("stale").asBoolean());
        assertTrue(result.path("decoration").path("plant").asBoolean());
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A",3,now,true));
        assertFalse(service.get("PROJECT",id).path("stale").asBoolean());
        ArrayNode polygon=((ObjectNode)objects.get(0)).putArray("layoutRegions").addObject().put("enabled",true).putArray("polygonMm");
        polygon.addArray().add(-500).add(500);
        polygon.addArray().add(0).add(500);
        polygon.addArray().add(0).add(0);
        sync();
        assertTrue(service.get("PROJECT",id).path("stale").asBoolean());
        verify(ttapi,times(1)).submit(anyList(),anyString());
        verifyNoInteractions(products,productAudit,geometryAudit);
    }

    @Test void miniMaxDecorationRendersOnlyTheCapturedImage() {
        var request=decorationRequest();
        request.setModel("MiniMax-H3-Image");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        byte[] png=RenderSceneReference.decode(request.getSceneReference()).png();
        when(miniMax.generate(eq(request.getModel()),anyList(),anyString()))
            .thenReturn(new MiniMaxImageClient.GeneratedImage("decor-h3",png));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/decor-h3.png");

        var created=service.create("PROJECT",request);
        assertEquals("SUBMITTING",created.path("status").asText());
        verify(miniMax).execute(task.capture());
        task.getValue().run();
        verify(miniMax).generate(eq(request.getModel()),
            argThat(images->images.size()==1 && Arrays.equals(png,images.getFirst())),contains("保持图中 1 件家具"));
        var result=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",result.path("status").asText());
        assertEquals("/uploads/render-previews/decor-h3.png",result.path("imageUrl").asText());
        verifyNoInteractions(ttapi,products,productAudit,geometryAudit);
    }

    @Test void decorationWithProductsSendsTheDecoratedBaseAnAlignedBindingGuideAndTheSelectedProductBoard() {
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var request=decorationRequest();
        request.setModel("MiniMax-H3-Image");
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        byte[] base=RenderSceneReference.decode(request.getSceneReference()).png();
        byte[] board={9,8,7};
        ArrayNode productsManifest=json.createArrayNode();
        productsManifest.addObject().put("productId","SKU-1").put("referenceId","P1")
            .put("name","浅橡木职员桌").put("variant","白色侧柜");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class)))
            .thenReturn(new RenderProductReferences.Prepared(List.of(board),productsManifest,""));
        when(miniMax.generate(eq(request.getModel()),anyList(),anyString()))
            .thenReturn(new MiniMaxImageClient.GeneratedImage("decor-products",base));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request);
        assertTrue(created.path("productImagesUsed").asBoolean());
        assertEquals("oak",created.path("decoration").path("theme").asText());
        var inputs=created.path("productReferences").path("generationImages");
        assertEquals(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD"),inputs.findValuesAsText("role"));
        verify(miniMax).execute(task.capture());
        task.getValue().run();
        verify(miniMax).generate(eq(request.getModel()),
            argThat(images->images.size()==3 && Arrays.equals(base,images.getFirst())
                && !Arrays.equals(base,images.get(1)) && Arrays.equals(board,images.get(2))),
            argThat(prompt->prompt.contains("图2与图1使用相同机位") && prompt.contains("图3为商品参考板")
                && prompt.contains("浅橡木职员桌（白色侧柜）") && prompt.contains("P1外观使用数量为1件")
                && !prompt.contains("空间左侧后侧的")));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(false));
    }

    @Test void decorProductsWithCustomCameraDrawsFLabelAtGivenPixelAnchorOnSecondImage() throws Exception {
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var request=decorationRequest();
        request.setModel("MiniMax-H3-Image");
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        var withLabels=new RenderPreviewRequest.SceneReference(request.getSceneReference().png(),request.getSceneReference().frame(),
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",300,240)));
        request.setSceneReference(withLabels);
        byte[] base=RenderSceneReference.decode(withLabels).png();
        byte[] board={9,8,7};
        ArrayNode productsManifest=json.createArrayNode();
        productsManifest.addObject().put("productId","SKU-1").put("referenceId","P1")
            .put("name","浅橡木职员桌").put("variant","白色侧柜");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class)))
            .thenReturn(new RenderProductReferences.Prepared(List.of(board),productsManifest,""));
        when(miniMax.generate(eq(request.getModel()),anyList(),anyString()))
            .thenReturn(new MiniMaxImageClient.GeneratedImage("decor-products-custom",base));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products-custom.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request);
        assertEquals(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD"),created.path("productReferences").path("generationImages").findValuesAsText("role"));
        var guideLabels=created.path("productReferences").path("guideLabels");
        assertEquals(1,guideLabels.size());
        assertEquals("F1",guideLabels.get(0).path("referenceId").asText());
        assertEquals(300.0,guideLabels.get(0).path("x").asDouble(),0.001);
        assertEquals(240.0,guideLabels.get(0).path("y").asDouble(),0.001);

        verify(miniMax).execute(task.capture());
        task.getValue().run();
        verify(miniMax).generate(eq(request.getModel()),
            argThat(images->images.size()==3 && Arrays.equals(base,images.getFirst())
                && !Arrays.equals(base,images.get(1)) && Arrays.equals(board,images.get(2))),
            argThat(prompt->prompt.contains("图2与图1使用相同机位") && prompt.contains("图3为商品参考板")));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(false));
    }

    @Test void customLabelPointsRejectInvalidAnchorsAndUnsupportedModes() {
        var request=decorationRequest();
        request.setModel("MiniMax-H3-Image");
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        byte[] png=RenderSceneReference.decode(request.getSceneReference()).png();
        var frame=request.getSceneReference().frame();
        String encoded="data:image/png;base64,"+Base64.getEncoder().encodeToString(png);
        var frameDto=new RenderPreviewRequest.Frame(frame.originX(),frame.originY(),frame.scale());

        List<List<RenderPreviewRequest.SceneReference.LabelPoint>> invalid=List.of(
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("UNKNOWN-F",300,240)),
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",300,240),new RenderPreviewRequest.SceneReference.LabelPoint("F1",320,260)),
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",Double.NaN,240)),
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",200000,240)),
            List.of());
        for(var points:invalid) {
            var candidate=decorationRequest();
            candidate.setModel("MiniMax-H3-Image");candidate.setPromptMode("CONCISE_V11");candidate.setReferenceMode("GUIDE_PRODUCT");
            candidate.setSceneReference(new RenderPreviewRequest.SceneReference(encoded,frameDto,points));
            assertThrows(BusinessException.class,()->service.create("PROJECT",candidate));
        }
        var wrongMode=request();
        wrongMode.setModel("MiniMax-H3-Image");wrongMode.setView("AUTO");
        wrongMode.setSceneReference(new RenderPreviewRequest.SceneReference(encoded,frameDto,
            List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",300,240))));
        assertThrows(BusinessException.class,()->service.create("PROJECT",wrongMode));
        assertTrue(records.isEmpty());
        verify(mapper,never()).insert(any());
        verify(miniMax,never()).generate(anyString(),anyList(),anyString());
    }

    @Test void decorationRequiresASupportedModelAndFixedCameraCapture() {
        var request=decorationRequest();
        request.setModel("qwen-image-3.0");
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        request.setModel(TtapiImageClient.MODEL);
        request.setSceneReference(null);
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verifyNoInteractions(ttapi,provider,files);
    }

    private RenderPreviewRequest decorationRequest() {
        var request=request();
        request.setModel(TtapiImageClient.MODEL);
        request.setView("AUTO");
        request.setDecoration(new RenderPreviewRequest.Decoration("oak",true,true,false));
        var scene=request.getExpectedSnapshot();
        var frame=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene)).guideFrame();
        var projection=new RenderPreviewRequest.Frame(RenderSpatialControl.IMAGE_WIDTH-frame.tx(),frame.ty(),frame.scale());
        byte[] png=RenderSceneGuide.png(scene,"ISOMETRIC");
        request.setSceneReference(new RenderPreviewRequest.SceneReference("data:image/png;base64,"+Base64.getEncoder().encodeToString(png),projection));
        return request;
    }

    @Test void legacyHashRetryRecoversOriginalTaskWithoutSubmittingAgain() throws Exception {
        var first=service.create("PROJECT",request());
        var record=records.get(first.path("previewId").asText());
        record.setContentHash(legacyHash(request(),null,true));
        clearInvocations(provider);

        var recovered=service.create("PROJECT",request());
        assertEquals(first.path("previewId"),recovered.path("previewId"));
        verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());

        var changed=request();changed.setStyle("工业风");
        assertThrows(BusinessException.class,()->service.create("PROJECT",changed));
        verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
    }

    @Test void legacyWhiteModelHashRetryRecoversWithoutReopeningScreenshotGeneration() throws Exception {
        byte[] screenshot=viewPng(800,600);
        var guided=guidedRequest(screenshot);
        var first=service.create("PROJECT",request());
        records.get(first.path("previewId").asText()).setContentHash(legacyHash(guided,screenshot,true));
        clearInvocations(provider);

        var recovered=service.create("PROJECT",guided);
        assertEquals(first.path("previewId"),recovered.path("previewId"));
        verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
        var fresh=guidedRequest(viewPng(800,600));fresh.setClientChangeId("CHANGE-NEW");
        assertThrows(BusinessException.class,()->service.create("PROJECT",fresh));
    }

    private String legacyHash(RenderPreviewRequest request,byte[] viewImage,boolean includeViewImage) throws Exception {
        Map<String,Object> content=new LinkedHashMap<>();content.put("snapshot",RenderPreviewScene.canonical(request.getExpectedSnapshot()));
        content.put("style",request.getStyle());content.put("view",request.getView());content.put("instructions",request.getInstructions());content.put("model",properties.getModel());
        if(includeViewImage)content.put("viewImage",viewImage==null?"":VisionImagePreparer.sha256(viewImage));
        if(request.getConfirmationId()!=null)content.put("confirmationId",request.getConfirmationId());
        String canonical=json.writeValueAsString(RenderPreviewScene.canonical(json.valueToTree(content)));
        return VisionImagePreparer.sha256(canonical.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test void formalRenderRequiresCurrentConfirmationAndKeepsExpiredResultsHistorical() {
        var request = request();
        request.setConfirmationId("PROP-A");
        when(confirmations.requireRenderScene("PROJECT", "ROOM", "PROP-A")).thenThrow(new BusinessException("方案已过期"));
        assertThrows(BusinessException.class, () -> service.create("PROJECT", request));
        verifyNoInteractions(provider);

        doReturn(request.getExpectedSnapshot()).when(confirmations).requireRenderScene("PROJECT", "ROOM", "PROP-A");
        var now = LocalDateTime.now();
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A", 3, now, true));
        var job = service.create("PROJECT", request);
        assertEquals("CONFIRMED_SCHEME", job.path("purpose").asText());
        assertEquals("PROP-A", job.path("confirmationId").asText());
        assertFalse(job.path("stale").asBoolean());

        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A", 3, now, false));
        assertTrue(service.create("PROJECT", request).path("stale").asBoolean());
        verify(provider, times(1)).submit(eq("qwen-image-3.0"),anyList(), anyString(), any());
        request.setConfirmationId("PROP-B");
        assertThrows(BusinessException.class, () -> service.create("PROJECT", request));
        verify(provider, times(1)).submit(eq("qwen-image-3.0"),anyList(), anyString(), any());
    }
    @Test void sendsSelectedProductPhotosAndKeepsReferencesSeparateFromLayoutSnapshot() throws Exception {
        var furniture = (ObjectNode) objects.get(1);
        furniture.put("productId", "SKU-1");
        furniture.putObject("productSelection").putObject("product").put("id", "SKU-1").put("price", 980);
        sync();
        ArrayNode manifest=json.createArrayNode(); manifest.addObject().put("productId","SKU-1").put("referenceId","P1");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(new RenderProductReferences.Prepared(List.of(new byte[]{9,8,7}),manifest,"P1 对应家具1，保留商品外观"));
        var legacyRequest = request();
        var clientProduct = (ObjectNode) legacyRequest.getExpectedSnapshot().path("furniture").get(0).path("productSelection").path("product");
        clientProduct.put("price", 750);
        var result = service.create("PROJECT", legacyRequest);
        assertTrue(result.path("productImagesUsed").asBoolean());
        assertEquals("SKU-1",result.path("productReferences").path("items").get(0).path("productId").asText());
        assertEquals(request().getExpectedSnapshot(),result.path("snapshot"));
        assertFalse(result.path("stale").asBoolean());
        verify(provider).submit(eq("qwen-image-3.0"),argThat((List<byte[]> refs) -> refs.size()==3 && Arrays.equals(refs.get(2),new byte[]{9,8,7})),contains("P1 对应家具1"),any());
        String stored=records.values().iterator().next().getSnapshotJson();
        assertTrue(stored.contains("renderProductReferences"));
        assertTrue(stored.contains("guideUrl"));
        assertFalse(stored.contains("\"price\""));
    }
    @Test void missingSelectedProductPhotoStopsBeforeBilling() {
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenThrow(new BusinessException("所选商品图片缺失"));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verify(provider).requireConfigured("qwen-image-3.0"); verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any()); verify(mapper,never()).insert(any());
    }
    @Test void rejectsOutdatedOrForgedSnapshotsAndUncalibratedGeometryBeforeCallingProvider() {
        var old=request(); old.setCanvasRevision(2); assertThrows(BusinessException.class,()->service.create("PROJECT",old));
        var forged=request(); ((ObjectNode)forged.getExpectedSnapshot().path("furniture").get(0)).put("w",800);
        assertThrows(BusinessException.class,()->service.create("PROJECT",forged));
        ((ObjectNode)objects.get(0)).put("reviewUnit","source"); sync();
        assertThrows(BusinessException.class,()->service.create("PROJECT",request())); verifyNoInteractions(provider);
    }
    @Test void historicalPendingAndRunningSnapshotsWithoutProductReferencesContinuePolling() throws Exception {
        when(provider.poll(anyString(),anyString())).thenReturn(json.readTree("""
            {"output":{"task_status":"SUCCEEDED","choices":[{"message":{"content":[{"image":"https://result.oss-cn-beijing.aliyuncs.com/image.png"}]}}]}}
            """));
        for(String historicalStatus:List.of("PENDING","RUNNING")) {
            var historicalRequest=request();historicalRequest.setClientChangeId("CHANGE-"+historicalStatus);
            String id=service.create("PROJECT",historicalRequest).path("previewId").asText();
            var record=records.get(id);record.setStatus(historicalStatus);
            ObjectNode snapshot=(ObjectNode)json.readTree(record.getSnapshotJson());snapshot.remove("renderProductReferences");
            record.setSnapshotJson(json.writeValueAsString(snapshot));

            var done=service.get("PROJECT",id);
            assertEquals("SUCCEEDED",done.path("status").asText());
            assertEquals("/uploads/render-previews/result.png",done.path("imageUrl").asText());
            assertFalse(done.has("qualityAudit"));assertFalse(done.has("geometryAudit"));assertFalse(done.has("generationTiming"));
        }
        verify(files,times(2)).download(anyString(),anyString());
        verify(productAudit,never()).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        verify(geometryAudit,never()).audit(any(),any(),any(),any());
    }

    @Test void oldAsyncResultsStayBoundToTheirSnapshotWhenCurrentRoomChanges() throws Exception {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        ((ObjectNode)objects.get(1)).put("x",-5100); canvas.setRevision(4); sync();
        when(provider.poll(anyString(),anyString())).thenReturn(json.readTree("""
            {"output":{"task_status":"SUCCEEDED","choices":[{"message":{"content":[{"image":"https://result.oss-cn-beijing.aliyuncs.com/image.png"}]}}]}}
            """));
        var done=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",done.path("status").asText()); assertTrue(done.path("stale").asBoolean());
        assertEquals(-5500,done.path("snapshot").path("furniture").get(0).path("x").asInt());
        assertEquals(-5100,objects.get(1).path("x").asInt()); verify(files).download(eq(id),anyString());
        assertEquals("PASS",done.path("qualityAudit").path("status").asText());
        assertEquals("PASS",done.path("geometryAudit").path("status").asText());
        assertTrue(done.path("generationTiming").path("requestStartedAt").asLong()>0);assertTrue(done.path("generationTiming").path("submittedAt").asLong()>0);
        assertTrue(done.path("generationTiming").path("providerCompletedAt").asLong()>0);assertTrue(done.path("generationTiming").path("readyAt").asLong()>=done.path("generationTiming").path("providerCompletedAt").asLong());
        assertTrue(done.path("generationTiming").path("totalMs").asLong()>=0);assertTrue(done.path("generationTiming").path("providerMs").asLong()>=0);
        assertTrue(records.get(id).getSnapshotJson().contains("qualityAudit")); verify(mapper).updateSnapshot(records.get(id));
        service.get("PROJECT",id); verify(productAudit,times(1)).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        verify(geometryAudit,times(1)).audit(any(),any(),any(),any());
    }
    @Test void transientPollOrDownloadFailuresDoNotSubmitAnotherBilledTask() {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        when(provider.poll(anyString(),anyString())).thenThrow(new BusinessException("暂时失败"));
        assertThrows(BusinessException.class,()->service.get("PROJECT",id));
        assertEquals("PENDING",records.get(id).getStatus()); verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
    }
    @Test void providerSubmissionFailureIsPersistedAndDoesNotFallBackToDemo() {
        when(provider.submit(eq("qwen-image-3.0"),anyList(),anyString(),any())).thenThrow(new BusinessException("模型权限不足"));
        var failed=service.create("PROJECT",request());
        assertEquals("FAILED",failed.path("status").asText()); assertEquals("模型权限不足",failed.path("errorMessage").asText());
        assertTrue(failed.path("imageUrl").isNull());
        service.create("PROJECT",request()); verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
    }
    @Test void referencePreservesConcaveRoomNegativeCoordinatesAndRotationAndRejectsBadPlacement() throws Exception {
        var scene=RenderPreviewScene.snapshot(objects,"ROOM"); RenderPreviewScene.validate(scene);
        var image=ImageIO.read(new ByteArrayInputStream(RenderPreviewScene.referencePng(scene)));
        assertEquals(1536,image.getWidth()); assertEquals(1024,image.getHeight());
        // The concave upper/right cutout stays blank; the room is not replaced by its bounding box.
        assertEquals(java.awt.Color.WHITE.getRGB(),image.getRGB(1200,800));
        var footprint=RenderPreviewScene.furnitureShape(scene.path("furniture").get(0)).getBounds2D();
        assertEquals(600,footprint.getWidth(),.001); assertEquals(1200,footprint.getHeight(),.001);
        ((ObjectNode)objects.get(1)).put("x",-1000).put("y",-1000);
        assertThrows(BusinessException.class,()->RenderPreviewScene.validate(RenderPreviewScene.snapshot(objects,"ROOM")));
    }
    @Test void generationGuideIsVolumetricAndPromptRejectsPlanOverlays() throws Exception {
        var scene=RenderPreviewScene.snapshot(objects,"ROOM");
        byte[] flat=RenderPreviewScene.referencePng(scene),guide=RenderSceneGuide.png(scene,"ISOMETRIC");
        assertFalse(Arrays.equals(flat,guide),"provider must not receive the flat plan as an image to copy");
        var image=ImageIO.read(new ByteArrayInputStream(guide));assertEquals(1536,image.getWidth());assertEquals(1024,image.getHeight());
        assertArrayEquals(guide,RenderSceneGuide.png(scene,"INTERIOR"),"v9 keeps one fixed isometric control camera");
        String guideExample=System.getProperty("rsdp.render.guideExample");
        if(guideExample!=null) java.nio.file.Files.write(java.nio.file.Path.of(guideExample),guide);
        String prompt=RenderPreviewScene.prompt(scene,"现代简约","INTERIOR","");
        assertTrue(prompt.contains("照片级写实的3D室内效果图"));assertTrue(prompt.contains("材质真实细腻"));assertTrue(prompt.contains("不输出文字、标注、图表或拼贴"));assertTrue(prompt.contains("只输出一个完整空间画面"));assertFalse(prompt.contains("商品清单"));
    }
    @Test void overlappingFurnitureIsRejectedAndForeignProjectCannotReadTasks() {
        objects.add(objects.get(1).deepCopy()); ((ObjectNode)objects.get(2)).put("id","F2").put("label","收纳柜");
        var overlap = assertThrows(BusinessException.class,()->RenderPreviewScene.validate(RenderPreviewScene.snapshot(objects,"ROOM")));
        assertTrue(overlap.getMessage().contains("「办公桌」"));
        assertTrue(overlap.getMessage().contains("「收纳柜」"));
        assertThrows(BusinessException.class,()->service.get("OTHER","RPRE-UNKNOWN"));
    }

    private byte[] viewPng(int w, int h) throws Exception {
        var image=new java.awt.image.BufferedImage(w,h,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var out=new java.io.ByteArrayOutputStream(); ImageIO.write(image,"png",out); return out.toByteArray();
    }
    private RenderPreviewRequest guidedRequest(byte[] png) {
        var r=request(); r.setViewImage("data:image/png;base64,"+Base64.getEncoder().encodeToString(png)); return r;
    }

    @Test void storesProductUnderstandingAndCompilesAgentTextBehindDeterministicRules() {
        ObjectNode understanding=json.createObjectNode().put("status","PARTIAL").put("agentModel","qwen3-vl-max").put("cacheHits",1).put("generatedCount",0);
        ArrayNode manifest=JsonNodeFactory.instance.arrayNode();manifest.addObject().put("agentStatus","CACHE_HIT").putObject("visualProfile").put("appearancePrompt","商品视觉描述");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(new RenderProductReferences.Prepared(List.of(),manifest,"商品视觉描述",understanding));
        var result=service.create("PROJECT",request());
        assertEquals("PARTIAL",result.path("agentStatus").asText());
        assertEquals("qwen3-vl-max",result.path("productUnderstanding").path("agentModel").asText());
        assertEquals("PARTIAL",result.path("productReferences").path("productUnderstanding").path("status").asText());
        verify(provider).submit(eq("qwen-image-3.0"),anyList(),argThat(prompt->prompt.contains("商品视觉描述") && prompt.contains("始终遵守程序给定的空间轮廓")),any());
    }
    @Test void semanticGuideAndPromptShareFurnitureBindings() {
        var result=service.create("PROJECT",request());
        assertEquals("spaceGuide",result.path("sourceType").asText());
        assertEquals("ISOMETRIC",result.path("view").asText());
        assertEquals("furniture-product-v2",result.path("productReferences").path("bindingVersion").asText());
        assertEquals("F1",result.path("productReferences").path("furnitureBindings").get(0).path("referenceId").asText());
        assertEquals("F1",result.path("productReferences").path("guideLabels").get(0).path("referenceId").asText());
        assertFalse(result.path("productReferences").path("bindingGuideUrl").asText().isBlank());
        var scene=request().getExpectedSnapshot();var bindings=RenderFurnitureBindings.from(scene);var spatial=RenderSpatialControl.prepare(scene,bindings);
        var clean=RenderSceneGuide.render(scene,"ISOMETRIC",bindings,false,spatial);var labelled=RenderSceneGuide.render(scene,"ISOMETRIC",bindings,true,spatial);var plan=RenderPlanGuide.render(spatial,false);
        var references=org.mockito.ArgumentCaptor.forClass(List.class);verify(provider).submit(eq("qwen-image-3.0"),references.capture(),contains("位于空间左侧后侧的办公桌"),any());
        List<byte[]> actual=references.getValue();assertEquals(2,actual.size());assertArrayEquals(clean.image(),actual.get(0));assertArrayEquals(plan.image(),actual.get(1));
        assertFalse(Arrays.equals(clean.image(),labelled.image()));assertEquals(1,labelled.labels().size());assertTrue(clean.labels().isEmpty());
    }
    @Test void conciseNoPlanExperimentIsPersistedWithoutLosingAuditPlanOrIdempotencyIsolation() {
        var experiment=request();experiment.setPromptMode("CONCISE_V11");experiment.setReferenceMode("GUIDE_PRODUCT");experiment.setSeed(1101L);experiment.setSampleIndex(1);
        var result=service.create("PROJECT",experiment);assertEquals("C",result.path("generationExperiment").path("sampleGroup").asText());
        assertEquals("selected-products-multiview-v11-prompt-ab",result.path("productReferences").path("version").asText());assertFalse(result.path("planGuideUrl").asText().isBlank());
        assertEquals(1,result.path("productReferences").path("generationImages").size());assertEquals("CLEAN_GUIDE",result.path("productReferences").path("generationImages").get(0).path("role").asText());
        var images=org.mockito.ArgumentCaptor.forClass(List.class);verify(provider).submit(eq("qwen-image-3.0"),images.capture(),argThat(prompt->!prompt.contains("SPATIAL_CONTROL_V1")&&prompt.contains("场景严格保持1件家具")),any());
        assertEquals(1,images.getValue().size());
        var collision=request();collision.setPromptMode("CONCISE_V11");assertThrows(BusinessException.class,()->service.create("PROJECT",collision));
    }    @Test void legacyScreenshotsAndInteriorRequestsAreRejectedBeforeBilling() throws Exception {
        assertThrows(BusinessException.class,()->service.create("PROJECT",guidedRequest(viewPng(800,600))));
        var interior=request();interior.setView("INTERIOR");
        assertThrows(BusinessException.class,()->service.create("PROJECT",interior));
        verifyNoInteractions(provider);verify(mapper,never()).insert(any());
    }
    @Test void invalidViewImageIsRejectedBeforeBilling() {
        var malformed=request();malformed.setViewImage("data:image/png;base64,%%%not-base64%%%");
        assertThrows(BusinessException.class,()->service.create("PROJECT",malformed));
        verifyNoInteractions(provider);verify(mapper,never()).insert(any());
    }
    @Test void invalidGenerationConfigurationStopsBeforeProductUnderstanding() {
        doThrow(new BusinessException("生图配置无效")).when(provider).requireConfigured("qwen-image-3.0");
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verifyNoInteractions(products);verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());verify(mapper,never()).insert(any());
    }

    @Test void productUnderstandingRechecksRevisionBeforeReservationAndBilling() {
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenAnswer(call->{
            canvas.setRevision(4);
            return RenderProductReferences.Prepared.empty();
        });
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verify(provider).requireConfigured("qwen-image-3.0");verify(provider,never()).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());verify(mapper,never()).insert(any());
    }

    @Test void reservedSubmissionWithoutProviderTaskIsNotFailedOrSubmittedAgain() {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        RenderPreview reserved=records.get(id);reserved.setStatus("SUBMITTING");reserved.setProviderTaskId(null);
        var recovered=service.get("PROJECT",id);
        assertEquals("SUBMITTING",recovered.path("status").asText());
        verify(provider,never()).poll(anyString(),anyString());verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
    }

    @Test void expiredReservedSubmissionFailsUnknownWithoutRetryingBilling() {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        RenderPreview reserved=records.get(id);reserved.setStatus("SUBMITTING");reserved.setProviderTaskId(null);
        reserved.setUpdatedAt(LocalDateTime.now().minusMinutes(11));
        var recovered=service.get("PROJECT",id);
        assertEquals("FAILED",recovered.path("status").asText());
        assertEquals("提交结果未知，请核对百炼请求记录后重试",recovered.path("errorMessage").asText());
        assertTrue(recovered.path("generationTiming").path("failedAt").asLong()>0);
        verify(provider,never()).poll(anyString(),anyString());verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
        var retry=service.create("PROJECT",request());
        assertEquals(id,retry.path("previewId").asText());assertEquals("FAILED",retry.path("status").asText());
        verify(provider,times(1)).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
    }
    @Test void remoteGenerationPollingDownloadAndAuditsRunOutsideTransactions() throws Exception {
        boolean[] inTransaction={false};
        doAnswer(call->{
            inTransaction[0]=true;
            try { return ((TransactionCallback<Object>)call.getArgument(0)).doInTransaction(null); }
            finally { inTransaction[0]=false; }
        }).when(transactions).execute(any());
        doAnswer(call->{assertFalse(inTransaction[0],"商品理解不能持有工作区事务锁");return RenderProductReferences.Prepared.empty();})
            .when(products).prepare(any(),any(RenderFurnitureBindings.Prepared.class));
        doAnswer(call->{assertFalse(inTransaction[0],"生图提交不能持有数据库事务锁");return json.readTree("{\"output\":{\"task_id\":\"task-1\"},\"request_id\":\"req-1\"}");})
            .when(provider).submit(eq("qwen-image-3.0"),anyList(),anyString(),any());
        String id=service.create("PROJECT",request()).path("previewId").asText();
        doAnswer(call->{assertFalse(inTransaction[0],"轮询不能持有预览行锁");return json.readTree("{\"output\":{\"task_status\":\"SUCCEEDED\",\"choices\":[{\"message\":{\"content\":[{\"image\":\"https://example.com/result.png\"}]}}]}}");})
            .when(provider).poll(anyString(),anyString());
        doAnswer(call->{assertFalse(inTransaction[0],"图片下载不能持有预览行锁");return "/uploads/render-previews/result.png";})
            .when(files).download(anyString(),anyString());
        doAnswer(call->{
            assertFalse(inTransaction[0],"商品审核不能持有预览行锁");
            assertEquals("SUCCEEDED",records.get(id).getStatus(),"成功图片必须先保存再审核");
            assertNotNull(records.get(id).getImageUrl());return json.createObjectNode().put("status","PASS");
        }).when(productAudit).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        doAnswer(call->{assertFalse(inTransaction[0],"几何审核不能持有预览行锁");return json.createObjectNode().put("status","PASS");})
            .when(geometryAudit).audit(any(),any(),any(),any());
        assertEquals("SUCCEEDED",service.get("PROJECT",id).path("status").asText());
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());verify(geometryAudit).audit(any(),any(),any(),any());
    }
}
