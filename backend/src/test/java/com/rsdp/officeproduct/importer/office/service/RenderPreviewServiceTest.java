package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.*;
import com.fasterxml.jackson.databind.node.*;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.*;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.*;
import com.rsdp.officeproduct.importer.service.*;
import com.rsdp.officeproduct.importer.service.render.*;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Request;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.Result;
import org.mockito.ArgumentCaptor;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.transaction.support.TransactionCallback;
import org.springframework.transaction.support.TransactionOperations;
import org.springframework.http.MediaType;
import org.springframework.mock.http.client.MockClientHttpRequest;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestTemplate;
import javax.imageio.ImageIO;
import java.io.ByteArrayInputStream;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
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
    private static final String QWEN="qwen-image-3.0";
    private static final String MINI="MiniMax-H3-Image";
    private static final String NATIVE="gemini-native-test";
    private static final String CHAT="gemini-nano-banana-3";
    private static final String GEMINI_BASE="https://api.ttapi.org";
    private static final String OPENAI_BASE="https://ai2.tokenspace.net.cn";
    private static final String SIGNED_RESULT = OPENAI_BASE + "/result?sig=private-download-signature";
    private final RenderImageModel provider=mock(RenderImageModel.class);
    private final RenderImageModel miniMax=mock(RenderImageModel.class);
    private final RenderImageModel gemini=mock(RenderImageModel.class);
    private final RenderImageModel openAi=mock(RenderImageModel.class);
    private final RenderPreviewFiles files=mock(RenderPreviewFiles.class);
    private final RenderTaskScheduler scheduler=mock(RenderTaskScheduler.class);
    private final Map<String,RenderPreview> records=new HashMap<>();
    private final OfficeProposalConfirmationService confirmations=mock(OfficeProposalConfirmationService.class);
    private final OfficeProjectAccessService access=mock(OfficeProjectAccessService.class);
    private final TransactionOperations transactions=mock(TransactionOperations.class);
    private final VisionTaskExecutors visionTasks=mock(VisionTaskExecutors.class);
    private final RenderProductLocationService location=mock(RenderProductLocationService.class);
    private RenderPreviewService service;
    private RenderImageModelResolver resolver;
    private CanvasDto canvas;
    private ArrayNode objects;

    private record TestFactory(RenderImageModel.Factory factory, RenderImageModel client) implements RenderImageModel.Factory {
        public String format() { return factory.format(); }
        public RenderImageModel.ExecutionMode executionMode() { return factory.executionMode(); }
        public boolean supportsDeferredDownload() { return factory.supportsDeferredDownload(); }
        public RenderImageModel.PromptProtocol promptProtocol() { return factory.promptProtocol(); }
        public RenderImageModel.Capabilities supported() { return factory.supported(); }
        public RenderImageModel create(RenderImageModel.Settings settings) {
            when(client.settings()).thenReturn(settings);
            when(client.option()).thenReturn(settings.option());
            when(client.capabilities()).thenReturn(settings.option().capabilities());
            try (var real = factory.create(settings)) {
                doReturn(real.platform()).when(client).platform();
                doReturn(real.leaseMinutes()).when(client).leaseMinutes();
            }
            return client;
        }
    }

    private TestFactory register(List<RenderProperties.ModelConfig> configs, RenderImageModel client, RenderImageModel.Factory factory,
                                 String model, String baseUrl) {
        var config=new RenderProperties.ModelConfig();
        config.setModelId(model);
        config.setModelName(CHAT.equals(model) ? "chat-upstream" : model);
        config.setBaseUrl(baseUrl);
        config.setApiKey("test-only-secret");
        configs.add(config);
        return new TestFactory(factory,client);
    }

    private Request submitted(RenderImageModel client, String model) {
        var capture=ArgumentCaptor.forClass(Request.class);
        verify(client).submit(capture.capture());
        assertEquals(model,client.option().id());
        return capture.getValue();
    }

    private void assertBaseline(String expected, String prompt) {
        assertEquals(expected, VisionImagePreparer.sha256(prompt.replace("\r\n", "\n").getBytes(java.nio.charset.StandardCharsets.UTF_8)));
    }

    private RenderProductReferences.Prepared selectedProduct(byte[] board, JsonNode product) {
        ((ObjectNode)product).put("usedImageCount", 1);
        return new RenderProductReferences.Prepared(List.of(new RenderProductReferences.ProductBoard(board, List.of(product))), json.createObjectNode());
    }

    private void assertNoProductBoard(String prompt) {
        assertFalse(prompt.contains("商品参考板") || prompt.contains("商品照片") || prompt.contains("P编号") || prompt.contains("F/P") || prompt.contains("\"P\":"));
        assertTrue(prompt.contains("未选款，保留中性色的通用外观"));
    }

    @BeforeEach void setup() throws Exception {
        var properties=new RenderProperties();
        var registry=new RenderImageModelRegistry(properties,List.of(
            register(properties.getDashscope(),provider,new DashScopeImageModel.Factory(null),QWEN,"https://dashscope.aliyuncs.com/api/v1"),
            register(properties.getMinimax(),miniMax,new MiniMaxImageModel.Factory(json),MINI,"https://api.minimax.cn/v1"),
            register(properties.getTtapi(),gemini,new TtapiImageModel.Factory(json),NATIVE,GEMINI_BASE),
            register(properties.getOpenAi(),openAi,new OpenAiImageModel.Factory(json),CHAT,OPENAI_BASE)));
        clearInvocations(provider,miniMax,gemini,openAi);
        resolver = new RenderImageModelResolver(registry);
        service = newService(resolver);
        when(scheduler.deadline(anyLong())).thenAnswer(call -> call.<Long>getArgument(0) + 900_000L);
        when(scheduler.schedule(anyString(),anyString(),anyLong(),any(),any())).thenReturn(true);
        when(transactions.execute(any())).thenAnswer(call->((TransactionCallback<Object>)call.getArgument(0)).doInTransaction(null));
        objects=(ArrayNode)json.readTree("""
            [{"id":"ROOM","kind":"zone","name":"L形办公室","reviewUnit":"mm","evidenceKind":"MANUAL",
              "polygon":[[-6000,-4000],[0,-4000],[0,-2000],[-2000,-2000],[-2000,0],[-6000,0]]},
             {"id":"F1","kind":"furniture","zoneId":"ROOM","label":"办公桌","x":-5500,"y":-3500,"w":1200,"h":600,"rotation":90,"productId":""}]
            """);
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(RenderProductReferences.Prepared.empty());
        when(products.prepareDecor(any(),any(),any())).thenAnswer(call -> products.prepare(call.getArgument(0),call.<RenderFurnitureBindings.Prepared>getArgument(1)));
        canvas=new CanvasDto(); canvas.setRevision(3); sync();
        when(office.getCanvas("PROJECT")).thenAnswer(call->canvas);
        when(projects.lockWorkspace("PROJECT")).thenReturn(1);
        when(provider.submit(any())).thenReturn(Result.accepted("task-1","req-1"));
        when(provider.poll(anyString())).thenReturn(Result.polled("SUCCEEDED",null,"https://result.oss-cn-beijing.aliyuncs.com/image.png"));
        when(provider.download(same(files),anyString(),anyString())).thenAnswer(call->files.download(call.getArgument(1),call.getArgument(2),host->host.endsWith(".aliyuncs.com")));
        Map<String,byte[]> assets = new HashMap<>();
        when(files.reference(anyString(),any())).thenAnswer(call -> {
            String url = "/uploads/render-previews/" + call.getArgument(0) + "-reference.png";
            assets.put(url, call.getArgument(1));
            return url;
        });
        when(files.download(anyString(),anyString(),any())).thenReturn("/uploads/render-previews/result.png");
        when(files.read(anyString())).thenAnswer(call -> assets.getOrDefault(call.getArgument(0), new byte[]{1,2,3}));
        when(productAudit.audit(any(),any(),anyList(),any(),any(),any(),anyBoolean())).thenReturn(json.createObjectNode().put("status","PASS"));
        when(productAudit.unavailable()).thenReturn(json.createObjectNode().put("status","UNAVAILABLE"));
        when(geometryAudit.audit(any(),any(),any(),any())).thenReturn(json.createObjectNode().put("status","PASS"));
        when(geometryAudit.unavailable()).thenReturn(json.createObjectNode().put("status","UNAVAILABLE"));
        when(mapper.insert(any())).thenAnswer(call->{ RenderPreview r=call.getArgument(0); records.put(r.getPreviewId(),r); return 1; });
        when(mapper.byChange(eq("PROJECT"),anyString())).thenAnswer(call->records.values().stream().filter(r->r.getClientChangeId().equals(call.getArgument(1))).findFirst().orElse(null));
        when(mapper.lock(eq("PROJECT"),anyString())).thenAnswer(call->records.get(call.getArgument(1)));
        when(mapper.findByFloorAndId(eq("PROJECT"),anyString())).thenAnswer(call->records.get(call.getArgument(1)));
        when(mapper.updateSnapshot(any())).thenReturn(1);
        when(mapper.finishPreparation(any())).thenAnswer(call -> {
            RenderPreview prepared = call.getArgument(0);
            var target = records.get(prepared.getPreviewId());
            assertEquals("",target.getPrompt());
            target.setPrompt(prepared.getPrompt());
            target.setReferenceUrl(prepared.getReferenceUrl());
            target.setSnapshotJson(prepared.getSnapshotJson());
            return 1;
        });
        when(mapper.update(any())).thenReturn(1);
    }

    private RenderPreviewService newService(RenderImageModelResolver models) {
        var downloads = new RenderPreviewDownloads(mapper, models, scheduler, files, json, transactions);
        return new RenderPreviewService(office,products,productAudit,geometryAudit,instanceAudit,physicalContext,projects,mapper,
            models,scheduler,downloads,files,json,confirmations,access,transactions,visionTasks,location);
    }
    private void sync() { canvas.setObjects(json.convertValue(objects,new com.fasterxml.jackson.core.type.TypeReference<List<Object>>(){})); }

    private Runnable scheduledTask(String id) {
        var task = ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler).schedule(anyString(), eq(id), anyLong(), task.capture(), any());
        return task.getValue();
    }

    private void shiftQueue(RenderPreview preview, long queuedAt, long deadline) throws Exception {
        var snapshot = json.readTree(preview.getSnapshotJson());
        var timing = (ObjectNode) snapshot.at("/renderProductReferences/generationTiming");
        timing.put("queuedAt", queuedAt).put("queueDeadlineAt", deadline);
        preview.setSnapshotJson(snapshot.toString());
        preview.setUpdatedAt(LocalDateTime.now().minusMinutes(14));
    }

    @ParameterizedTest
    @CsvSource({"account", "permission", "room", "confirmation", "catalog", "product", "unrelated"})
    void standardQueueRechecksBillingAndRestoresActor(String scenario) {
        var input = request(MINI);
        if (List.of("confirmation", "catalog").contains(scenario)) {
            input.setConfirmationId("PROP-A");
            when(confirmations.requireConfirmedScene("PROJECT", "ROOM", "PROP-A")).thenReturn(input.getExpectedSnapshot());
        }
        when(access.currentUserId()).thenReturn("original-id");
        CurrentUserContext.set("original-actor");
        try {
            var created = service.create("PROJECT", input);
            String id = created.path("previewId").asText();
            assertFalse(created.toString().contains("original-"));
            CurrentUserContext.set("other-worker");
            when(access.currentUserId()).thenAnswer(call -> {
                assertEquals("original-actor", CurrentUserContext.currentUsername());
                return scenario.equals("account") ? "replacement" : "original-id";
            });
            switch (scenario) {
                case "permission" -> doThrow(new com.rsdp.officeproduct.importer.common.AccessDeniedException("revoked"))
                    .when(access).requireFloorPermission("PROJECT", OfficeProjectPermission.EDIT);
                case "room" -> { ((ObjectNode)objects.get(1)).put("x",-5400); sync(); }
                case "confirmation" -> doThrow(new BusinessException("expired")).when(confirmations).requireConfirmedScene("PROJECT","ROOM","PROP-A");
                case "catalog" -> doThrow(new BusinessException(503,"unavailable")).when(office).checkProposalCatalog("PROJECT");
                case "product" -> doThrow(new BusinessException(409,"removed")).when(products).recheckProducts(any());
                case "unrelated" -> canvas.setRevision(4);
            }
            when(miniMax.submit(any())).thenReturn(Result.generated("req",new byte[]{1},null));
            var worker = scheduledTask(id);
            worker.run();
            worker.run();
            assertEquals("other-worker",CurrentUserContext.currentUsername());
            boolean allowed = scenario.equals("unrelated");
            verify(miniMax,times(allowed ? 1 : 0)).submit(any());
            assertEquals(allowed ? "SUCCEEDED" : "FAILED",records.get(id).getStatus());
        } finally { CurrentUserContext.clear(); }
    }

    @Test void expiredOrReplacedOwnerDoesNotSubmitOrOverwriteAnotherClaim() {
        for (String scenario : List.of("expired", "replaced")) {
            var input = request(MINI);
            input.setClientChangeId(scenario);
            String id = service.create("PROJECT",input).path("previewId").asText();
            doAnswer(call -> {
                var latest = records.get(id);
                if (scenario.equals("expired")) doReturn(0).when(miniMax).leaseMinutes();
                else latest.setStatus("RUNNING");
                return null;
            }).when(products).recheckProducts(any());
            scheduledTask(id).run();
            assertEquals(scenario.equals("expired") ? "FAILED" : "RUNNING",records.get(id).getStatus());
        }
        verify(miniMax,never()).submit(any());
    }

    @ParameterizedTest
    @CsvSource({"locationRun", "productHotspots", "qualityAudit", "hash", "image"})
    void ordinaryAuditDoesNotReplaceConcurrentChanges(String change) throws Exception {
        String id = service.create("PROJECT",request()).path("previewId").asText();
        doAnswer(call -> {
            var latest = new RenderPreview();
            org.springframework.beans.BeanUtils.copyProperties(records.get(id),latest);
            var snapshot = (ObjectNode)json.readTree(latest.getSnapshotJson());
            if (change.equals("hash")) latest.setContentHash("changed");
            else if (change.equals("image")) latest.setImageUrl("other.png");
            else snapshot.withObject("/renderProductReferences").putObject(change).put("id","new");
            latest.setSnapshotJson(snapshot.toString());
            records.put(id,latest);
            return json.createObjectNode().put("status","PASS");
        }).when(productAudit).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        service.get("PROJECT",id);
        var refs = json.readTree(records.get(id).getSnapshotJson()).path("renderProductReferences");
        if (change.equals("hash") || change.equals("image")) assertFalse(refs.has("qualityAudit"));
        else {
            assertEquals("new",refs.path(change).path("id").asText());
            if (!change.equals("qualityAudit")) assertEquals("PASS",refs.at("/qualityAudit/status").asText());
        }
    }

    @Test void legacyDecorUsesOriginalRolesAndBindingsWithoutNewMetadata() throws Exception {
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var snapshot = (ObjectNode) RenderPreviewScene.snapshot(objects,"ROOM");
        var refs = snapshot.putObject("renderProductReferences");
        refs.put("sourceType","decoratedThreeScene").put("bindingVersion","furniture-product-v2")
            .put("bindingGuideUrl","/uploads/render-previews/f.png").put("guideUrl","/uploads/render-previews/base.png");
        refs.putObject("decoration").put("theme","oak");
        refs.set("furnitureBindings",json.readTree("""
            [{"referenceId":"F1","furnitureId":"F1","productId":"SKU-1","productReferenceId":"P1","selectionStatus":"SELECTED"}]
            """));
        refs.set("generationImages",json.readTree("""
            [{"role":"DECORATED_THREE_SCENE","url":"/uploads/render-previews/base.png"},
             {"role":"FURNITURE_BINDING_GUIDE","url":"/uploads/render-previews/f.png"},
             {"role":"PRODUCT_BOARD","url":"/uploads/render-previews/p.png"}]
            """));
        var entry = new RenderPreview();
        entry.setProjectId("PROJECT"); entry.setPreviewId("old"); entry.setZoneId("ROOM"); entry.setModel(CHAT);
        entry.setImageUrl("/uploads/render-previews/old.png"); entry.setStatus("SUCCEEDED");
        records.put("old",entry);
        for (String missing : List.of("bindingGuideUrl","furnitureBindings","generationImages")) {
            var incomplete = snapshot.deepCopy();
            incomplete.withObject("/renderProductReferences").remove(missing);
            entry.setSnapshotJson(incomplete.toString());
            assertThrows(BusinessException.class, () -> service.retryLocation("PROJECT","old"));
        }
        refs.putObject("promptMetadata").put("mode","DECOR_SINGLE");
        entry.setSnapshotJson(snapshot.toString());
        assertThrows(BusinessException.class, () -> service.retryLocation("PROJECT","old"));
        refs.remove("promptMetadata");
        entry.setModel(MINI);
        entry.setSnapshotJson(snapshot.toString());
        assertThrows(BusinessException.class, () -> service.retryLocation("PROJECT","old"));
        entry.setModel(CHAT);
        assertTrue(service.get("PROJECT","old").path("canRetryLocation").asBoolean());
        verifyNoInteractions(visionTasks);
        assertTrue(service.retryLocation("PROJECT","old").path("locationPending").asBoolean());
        verify(visionTasks).executeJob(any());
        verifyNoInteractions(productAudit);
    }

    @Test void queuedTimeDoesNotConsumeExecutionLeaseAndOnlyOneWorkerCanClaim() throws Exception {
        var created = service.create("PROJECT", request(MINI));
        String id = created.path("previewId").asText();
        var timing = created.path("generationTiming");
        long now = timing.path("queuedAt").asLong();
        assertEquals(900_000L, timing.path("queueDeadlineAt").asLong() - now);
        shiftQueue(records.get(id), now - 840_000L, now + 60_000L);
        assertEquals("SUBMITTING", service.get("PROJECT", id).path("status").asText());
        Runnable job = scheduledTask(id);
        when(miniMax.submit(any())).thenAnswer(call -> {
            job.run();
            var executing = service.get("PROJECT", id);
            assertEquals("SUBMITTING", executing.path("status").asText());
            assertTrue(executing.at("/generationTiming/executionStartedAt").asLong() >= now);
            assertTrue(executing.at("/generationTiming/queueWaitMs").asLong() >= 840_000L);
            throw new BusinessException("模拟供应商失败");
        });
        job.run();
        assertEquals("模拟供应商失败", records.get(id).getErrorMessage());
        verify(miniMax).submit(any());
    }

    @Test void pollAndWorkerBothPreventExpiredOrRemovedTasksFromBilling() throws Exception {
        for (String scenario : List.of("poll", "worker", "deleted", "failed")) {
            var input = request(MINI);
            input.setClientChangeId("CHANGE-" + scenario);
            String id = service.create("PROJECT", input).path("previewId").asText();
            var job = scheduledTask(id);
            if (scenario.equals("deleted")) records.remove(id);
            else if (scenario.equals("failed")) records.get(id).setStatus("FAILED");
            else {
                shiftQueue(records.get(id), 1, 900_001L);
                if (scenario.equals("poll")) assertEquals("FAILED", service.get("PROJECT", id).path("status").asText());
            }
            job.run();
            if (scenario.equals("poll") || scenario.equals("worker")) {
                assertEquals("FAILED", records.get(id).getStatus());
                assertTrue(records.get(id).getErrorMessage().contains("等待生成超时"));
            }
        }
        verify(files, never()).read(anyString());
        verify(miniMax, never()).submit(any());
    }

    @Test void missingOrChangedSavedReferencePreventsBilling() {
        when(files.read(anyString())).thenReturn(new byte[]{42}).thenThrow(new BusinessException("参考图丢失"));
        for (String message : List.of("快照不一致", "参考图丢失")) {
            var input = request(CHAT);
            input.setClientChangeId("CHANGE-" + records.size());
            String id = service.create("PROJECT", input).path("previewId").asText();
            scheduledTask(id).run();
            assertEquals("FAILED", records.get(id).getStatus());
            assertTrue(records.get(id).getErrorMessage().contains(message));
        }
        verify(openAi, never()).submit(any());
    }

    @Test void remoteProtocolsBypassScheduler() {
        when(gemini.submit(any())).thenReturn(Result.accepted("remote", "req"));
        for (String model : List.of(QWEN, NATIVE)) {
            var input = request(model);
            input.setClientChangeId("CHANGE-" + records.size());
            var created = service.create("PROJECT", input);
            assertEquals("PENDING", created.path("status").asText());
            assertFalse(created.path("generationTiming").has("queuedAt"));
        }
        verifyNoInteractions(scheduler);
    }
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
        verifyNoInteractions(transactions, provider, miniMax, gemini, openAi, files, productAudit, geometryAudit);
    }
    private RenderPreviewRequest request() {
        return request(QWEN);
    }
    private RenderPreviewRequest request(String model) {
        RenderPreviewRequest r=new RenderPreviewRequest(); r.setClientChangeId("CHANGE-1"); r.setZoneId("ROOM"); r.setCanvasRevision(3);
        r.setModel(model);
        r.setExpectedSnapshot(RenderPreviewScene.snapshot(objects,"ROOM")); r.setStyle("现代简约"); r.setView("ISOMETRIC"); r.setInstructions(""); return r;
    }

    @Test void generatesWithoutProductsAndMakesRepeatedRequestsIdempotent() throws Exception {
        var first=service.create("PROJECT",request());
        var repeated=service.create("PROJECT",request());
        assertEquals(first.path("previewId"),repeated.path("previewId")); assertEquals("CONCEPT_PREVIEW",first.path("purpose").asText());
        assertFalse(first.path("stale").asBoolean()); assertFalse(first.has("snapshotJson")); assertFalse(first.has("prompt"));
        assertEquals(6,first.path("snapshot").path("zone").path("polygon").size());
        var input = submitted(provider,QWEN);
        assertFalse(input.prompt().contains("图3为带P编号"));
        assertNoProductBoard(input.prompt());
        assertTrue(input.prompt().contains("保持原有剖视表达"));
        assertBaseline("1a13d2790b3e995f55a15e66e8eeec276230a79b578ad1f93f44a31465bd4904", input.prompt());
        var saved = records.get(first.path("previewId").asText());
        assertEquals("fbcccb02320766c9c959d14ed8b48afa7e4bb2eb8968b42022d1f8b5d0a963ae", saved.getContentHash());
        var metadata = json.readTree(saved.getSnapshotJson()).at("/renderProductReferences/promptMetadata");
        assertEquals("TECHNICAL", metadata.path("mode").asText());
        assertEquals("render-prompt-v2", metadata.path("version").asText());
        assertEquals(saved.getPrompt(), input.prompt());
        assertTrue(input.negativePrompt().contains("低清晰度"));
        assertEquals(metadata.path("negativePrompt").asText(), input.negativePrompt());
        when(mapper.list("PROJECT", "ROOM")).thenReturn(List.of(saved));
        for (var response : List.of(first, repeated, service.list("PROJECT", "ROOM").getFirst(), service.get("PROJECT", saved.getPreviewId()))) {
            assertNull(response.findValue("promptMetadata"));
            assertFalse(response.toString().contains("低清晰度"));
        }
        verify(products).prepare(any(), any(RenderFurnitureBindings.Prepared.class));
        assertEquals("dashscope",first.at("/productReferences/modelRoute/format").asText());
        assertFalse(first.at("/productReferences/modelRoute").has("protocol"));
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
        var input=submitted(provider,QWEN);
        assertEquals(2,input.references().size());
        String prompt=input.prompt();
        assertNoProductBoard(prompt);
        assertTrue(prompt.contains("成图按实体建筑墙面表现"));
        assertBaseline("3498ceee45be5976f5d306a909dd4f3e588b63e5979aca8cbe497a5108549aef", prompt);
        assertEquals("f49c28024a4f37bf1b88521c568d24b214e83a1394b1d058852fe93a88ceed54", records.get(id).getContentHash());
        assertTrue(prompt.contains("自行选择装修风格")&&prompt.contains("室内摄影机位")&&prompt.contains("柔和自然光")
                &&prompt.contains("家具数量")&&prompt.contains("worldGroundPolygon")
                &&!prompt.contains("决定最终相机")&&!prompt.contains("guidePolygon1000"));

        var done=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",done.path("status").asText());
        assertEquals("PASS",done.path("qualityAudit").path("status").asText());
        assertFalse(done.has("geometryAudit"));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(true));
        verifyNoInteractions(geometryAudit);
    }

    @Test void dashScopeHttpBodyMatchesInsertedTextAndOrderedImageSnapshot() {
        var http = new RestTemplate();
        var server = MockRestServiceServer.bindTo(http).build();
        var adapter = new DashScopeImageModel(http, provider.settings());
        when(provider.submit(any())).thenAnswer(call -> adapter.submit(call.getArgument(0)));
        server.expect(request -> {
            var body = json.readTree(((MockClientHttpRequest)request).getBodyAsBytes());
            var stored = records.values().iterator().next();
            var references = json.readTree(stored.getSnapshotJson()).path("renderProductReferences");
            var images = references.path("generationImages");
            var content = body.at("/input/messages/0/content");
            assertEquals(images.size() + 1, content.size());
            for (int index = 0; index < images.size(); index++) {
                String uri = content.get(index).path("image").asText();
                byte[] bytes = Base64.getDecoder().decode(uri.substring("data:image/png;base64,".length()));
                assertEquals(images.get(index).path("sha256").asText(), VisionImagePreparer.sha256(bytes));
            }
            assertEquals(stored.getPrompt(), content.get(images.size()).path("text").asText());
            assertEquals(references.at("/promptMetadata/negativePrompt"), body.at("/parameters/negative_prompt"));
        }).andRespond(org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess(
            "{\"output\":{\"task_id\":\"task-http\"}}", MediaType.APPLICATION_JSON));
        var input = request();
        input.setInstructions("图1与图2保持一致\n柔和灯光");
        service.create("PROJECT", input);
        server.verify();
    }

    @Test void backgroundSubmissionUsesStoredTextWithoutCompilingAgain() {
        var created = service.create("PROJECT", request(CHAT));
        String id = created.path("previewId").asText();
        String persisted = " 已存文本，保留空格及换行\n";
        records.get(id).setPrompt(persisted);
        when(openAi.submit(any())).thenReturn(Result.generated("stored", new byte[]{1}, null));
        when(files.savePngResult(anyString(), any())).thenReturn("/uploads/render-previews/stored.png");
        scheduledTask(id).run();
        assertEquals(persisted, submitted(openAi, CHAT).prompt());
        verify(products).prepare(any(), any(RenderFurnitureBindings.Prepared.class));
    }

    @Test void miniMaxUsesSameSnapshotAndSavesTheImageFromExactlyOneBackgroundCall() {
        byte[] png={1,2,3};
        when(miniMax.submit(any())).thenReturn(Result.generated("h3-request",png,null));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/h3.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request(MINI));
        String id=created.path("previewId").textValue();
        assertEquals("SUBMITTING",created.path("status").textValue());
        assertEquals("MiniMax-H3-Image",created.path("model").textValue());
        assertEquals("automatic",created.path("generationExperiment").path("promptExtendMode").textValue());
        assertEquals(id,service.create("PROJECT",request(MINI)).path("previewId").textValue());
        assertEquals("SUBMITTING",service.get("PROJECT",id).path("status").textValue());
        verify(scheduler).schedule(eq(MINI),eq(id),anyLong(),task.capture(),any());
        verify(miniMax,never()).submit(any());

        task.getValue().run();
        var saved=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",saved.path("status").textValue());
        assertEquals("h3-request",saved.path("providerRequestId").textValue());
        assertEquals("/uploads/render-previews/h3.png",saved.path("imageUrl").textValue());
        assertEquals(created.path("snapshot"),saved.path("snapshot"));
        assertEquals("PASS",saved.path("geometryAudit").path("status").textValue());
        var input = submitted(miniMax,MINI);
        assertEquals(2,input.references().size());
        assertNoProductBoard(input.prompt());
        assertTrue(input.prompt().contains("保持原有剖视表达"));
        assertBaseline("3f9409947d3594f98e51c245805120769b405e331457d66f97270c65950c657c", input.prompt());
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
        when(instanceAudit.audit(any(),any(),eq(true))).thenReturn(json.createObjectNode().put("status","FAIL"));

        var created=service.create("PROJECT",request);
        assertTrue(created.path("preserveLayout").asBoolean());
        assertEquals("INSTANCE_LAYOUT_GUIDE",created.at("/productReferences/generationImages/1/role").asText());
        var input=submitted(provider,QWEN);
        assertArrayEquals(png,input.references().getFirst());
        assertTrue(input.prompt().contains("各自的桌腿")&&input.prompt().contains("沿用图1的机位"));
        assertNoProductBoard(input.prompt());
        assertEquals("preserve-layout-v2-structured", created.at("/generationExperiment/promptVersion").asText());
        assertFalse(input.prompt().contains("图3"));
        assertFalse(input.options().promptExtend());
        var done=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",done.path("status").asText());
        assertEquals("FAIL",done.at("/instanceAudit/status").asText());
        assertEquals(created.path("layoutGuideUrl"),done.path("layoutSafeImageUrl"));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(false));
        verify(instanceAudit).audit(any(),any(),eq(true));
    }

    @Test void miniMaxRejectsUnsupportedSeedAndReportsBusyWithoutCallingTheVendor() {
        var seeded=request(MINI);seeded.setSeed(123L);
        assertThrows(BusinessException.class,()->service.create("PROJECT",seeded));
        assertTrue(records.isEmpty());

        when(scheduler.schedule(eq(MINI),anyString(),anyLong(),any(),any())).thenAnswer(call -> {
            call.<java.util.function.Consumer<RenderTaskScheduler.RejectionReason>>getArgument(4)
                .accept(RenderTaskScheduler.RejectionReason.FULL);
            return false;
        });
        var failed=service.create("PROJECT",request(MINI));
        assertEquals("FAILED",failed.path("status").textValue());
        assertTrue(failed.path("errorMessage").asText().contains("稍后重新生成"));
        verify(miniMax,never()).submit(any());
    }

    @Test void miniMaxUsesTheSharedWhiteModelImageAndBindsItToTheRequest() {
        var request=request(MINI);request.setView("AUTO");
        var scene=request.getExpectedSnapshot();
        var spatial=RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene));
        var frame=spatial.guideFrame();
        var projection=new RenderPreviewRequest.Frame(RenderSpatialControl.IMAGE_WIDTH-frame.tx(),frame.ty(),frame.scale());
        byte[] png=RenderSceneGuide.png(scene,"ISOMETRIC");
        request.setSceneReference(new RenderPreviewRequest.SceneReference("data:image/png;base64,"+Base64.getEncoder().encodeToString(png),projection));
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        when(miniMax.submit(any())).thenReturn(Result.generated("req-three",png,null));
        when(files.savePngResult(anyString(),any())).thenReturn("/uploads/render-previews/three.png");

        var created=service.create("PROJECT",request);
        assertEquals("sharedThreeScene",created.path("sourceType").asText());
        var references=created.path("productReferences");
        assertEquals("THREE_SCENE",references.path("generationImages").get(0).path("role").asText());
        assertTrue(references.path("spatialControl").path("frames").path("guide").path("flipX").asBoolean());
        assertEquals(created.path("previewId"),service.create("PROJECT",request).path("previewId"));
        request.setSceneReference(null);
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verify(scheduler).schedule(eq(MINI),anyString(),anyLong(),task.capture(),any());task.getValue().run();
        var images=submitted(miniMax,MINI).references();
        assertEquals(2,images.size());
        assertArrayEquals(png,images.getFirst());
    }

    @Test void unavailableModelStillLetsAnIdenticalRequestRecoverAnExistingQwenTask() {
        var first=service.create("PROJECT",request());
        doThrow(new BusinessException("服务不可用")).when(provider).requireConfigured();
        assertEquals(first.path("previewId"),service.create("PROJECT",request()).path("previewId"));
        verify(provider).submit(any());
        verifyNoInteractions(miniMax);
    }

    @Test void modelIsRequiredAndCannotChangeOnTheSameRequestId() {
        assertThrows(BusinessException.class,()->service.create("PROJECT",request(null)));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request(" ")));
        assertTrue(records.isEmpty());
        var selected=request();selected.setModel("qwen-image-3.0");
        var qwen=service.create("PROJECT",selected);
        assertEquals("qwen-image-3.0",qwen.path("model").textValue());
        assertEquals(qwen.path("previewId"),service.create("PROJECT",selected).path("previewId"));
        verify(provider).submit(any());
        selected.setModel("MiniMax-H3-Image");
        assertThrows(BusinessException.class,()->service.create("PROJECT",selected));
        verifyNoInteractions(miniMax);

        selected.setClientChangeId("CHANGE-H3");
        var h3=service.create("PROJECT",selected);
        assertEquals("MiniMax-H3-Image",h3.path("model").textValue());
        verify(scheduler).schedule(eq(MINI),anyString(),anyLong(),any(),any());
    }

    @Test void modelListOnlyOffersConfiguredClientsWithoutDefault() {
        when(provider.available()).thenReturn(true);
        assertEquals(List.of(QWEN),service.modelOptions().models());
        when(miniMax.available()).thenReturn(true);
        assertEquals(List.of(QWEN,MINI),service.modelOptions().models());
        when(openAi.available()).thenReturn(true);
        assertEquals(List.of(QWEN,MINI,CHAT),service.modelOptions().models());
        var catalog = json.valueToTree(service.modelOptions());
        assertFalse(catalog.has("defaultModel"));
        assertEquals(BooleanNode.FALSE, catalog.at("/options/0/capabilities/background"));
        assertEquals(BooleanNode.TRUE, catalog.at("/options/1/capabilities/background"));
        assertEquals(BooleanNode.TRUE, catalog.at("/options/2/capabilities/background"));
        assertEquals("AUTOMATIC", catalog.at("/options/1/capabilities/promptExtend").asText());
        assertEquals(10, catalog.at("/options/1/capabilities").size());
        assertEquals(BooleanNode.FALSE, catalog.at("/options/1/capabilities/decorOrientationPlan"));
        assertEquals(BooleanNode.FALSE, catalog.at("/options/2/capabilities/decorOrientationPlan"));
        assertFalse(catalog.toString().contains("executionMode"));
        assertFalse(catalog.toString().contains("supportsDeferredDownload"));
        var created = service.create("PROJECT", request(MINI));
        assertEquals(RenderPreviewScene.canonical(catalog.at("/options/1")), created.path("modelOption"));
        assertEquals(created.path("modelOption"), created.at("/productReferences/modelOption"));
    }

    @Test void auditPendingUsesSavedBackgroundFlagEvenIfModelIsNoLongerRegistered() {
        var created = service.create("PROJECT", request(MINI));
        String id = created.path("previewId").asText();
        var entry = records.get(id);
        entry.setStatus("SUCCEEDED");
        entry.setImageUrl("saved.png");
        entry.setUpdatedAt(LocalDateTime.now());
        service = newService(new RenderImageModelResolver(mock(RenderImageModelRegistry.class)));
        var historical = service.get("PROJECT", id);
        assertEquals(created.path("modelOption"), historical.path("modelOption"));
        assertTrue(historical.path("auditPending").asBoolean());
    }

    @Test void nanoBananaPollsItsOwnJobAndRetriesDownloadWithoutResubmitting() {
        var request=request(NATIVE);request.setView("AUTO");
        String imageUrl="https://cloudflarer2.ttapi.io/render.jpg";
        when(gemini.submit(any())).thenReturn(Result.accepted("banana-job","banana-request"));
        when(gemini.poll("banana-job")).thenReturn(Result.polled("PENDING",null,null),Result.polled("SUCCEEDED",null,imageUrl));
        when(gemini.download(same(files),anyString(),eq(imageUrl))).thenThrow(new BusinessException("下载异常"))
            .thenReturn("/uploads/render-previews/banana.png");

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("PENDING",created.path("status").asText());
        assertEquals(GEMINI_BASE,records.get(id).getProviderBaseUrl());
        assertEquals("ttapi",created.at("/productReferences/modelRoute/format").asText());
        assertEquals("PENDING",service.get("PROJECT",id).path("status").asText());
        assertThrows(BusinessException.class,()->service.get("PROJECT",id));
        assertEquals("PENDING",records.get(id).getStatus());
        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        var finished=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",finished.path("status").asText());
        assertEquals("/uploads/render-previews/banana.png",finished.path("imageUrl").asText());
        assertEquals("banana-request",records.get(id).getProviderRequestId());
        assertEquals(2,submitted(gemini,NATIVE).references().size());
        verifyNoInteractions(provider,miniMax,openAi);
    }

    @Test void nanoBananaOpenAiModeRunsInBackgroundAndSavesPngResult() {
        var request=request(CHAT);request.setView("AUTO");
        byte[] png={4,5,6};
        when(openAi.submit(any())).thenReturn(Result.generated("chatcmpl-abc",png,null));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/banana-openai.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("SUBMITTING",created.path("status").asText());
        verify(scheduler).schedule(eq(CHAT),eq(id),anyLong(),task.capture(),any());
        assertEquals("SUBMITTING",service.get("PROJECT",id).path("status").asText());
        verify(openAi,never()).submit(any());

        task.getValue().run();
        var result=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",result.path("status").asText());
        assertEquals("/uploads/render-previews/banana-openai.png",result.path("imageUrl").asText());
        assertEquals("chatcmpl-abc",records.get(id).getProviderRequestId());
        assertEquals(OPENAI_BASE,records.get(id).getProviderBaseUrl());
        assertEquals(CHAT,records.get(id).getModel());
        assertEquals("chat-upstream",created.at("/productReferences/modelRoute/modelName").asText());
        assertFalse(records.get(id).getSnapshotJson().contains("test-only-secret"));
        assertFalse(result.path("auditPending").asBoolean());
        assertEquals("PASS",result.path("qualityAudit").path("status").asText());
        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        var input = submitted(openAi,CHAT);
        assertFalse(input.options().promptExtend());
        assertEquals(records.get(id).getPrompt(), input.prompt());
        assertTrue(input.prompt().endsWith("\n输出画面比例：横向 3:2。"));
        assertNull(input.negativePrompt());
        assertNull(result.findValue("promptMetadata"));
        var manifest = result.at("/productReferences/generationImages");
        assertEquals(input.references().size(), manifest.size());
        for (int index = 0; index < manifest.size(); index++) {
            assertEquals(manifest.get(index).path("sha256").asText(), VisionImagePreparer.sha256(input.references().get(index)));
        }
        verify(openAi,never()).poll(anyString());
        verifyNoInteractions(provider,miniMax,gemini);
    }

    private RenderImageModel registerStudio(boolean deferred) {
        var studio = mock(RenderImageModel.class);
        var factory = mock(RenderImageModel.Factory.class);
        when(factory.format()).thenReturn("studio");
        when(factory.promptProtocol()).thenCallRealMethod();
        when(factory.executionMode()).thenReturn(RenderImageModel.ExecutionMode.LOCAL_SYNC);
        when(factory.supportsDeferredDownload()).thenReturn(deferred);
        when(factory.supported()).thenReturn(new RenderImageModel.Capabilities(true, false, false, false, false,
            RenderImageModel.Extension.NONE, false, 3));
        var config = new RenderProperties.ModelConfig();
        config.setModelName("studio-image");
        config.setBaseUrl("https://studio.example.test");
        var settings = RenderImageModelRegistry.settings(factory, config);
        when(studio.settings()).thenReturn(settings);
        when(studio.option()).thenReturn(settings.option());
        when(studio.capabilities()).thenReturn(settings.option().capabilities());
        var registry = mock(RenderImageModelRegistry.class);
        when(registry.require("studio-image")).thenReturn(studio);
        service = newService(new RenderImageModelResolver(registry));
        return studio;
    }

    @Test void anotherSyncProtocolCanResumeDownloadsWithoutPollingOrRegenerating() {
        var studio = registerStudio(true);
        String url = "https://studio.example.test/result.png";
        when(studio.submit(any())).thenReturn(Result.generated("request", null, url));
        when(studio.download(same(files), anyString(), eq(url)))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(true, "HTTP 429")).thenReturn("staged");
        when(files.publishDownload(anyString(), anyString())).thenReturn("published.png");
        var created = service.create("PROJECT", request("studio-image"));
        assertEquals("studio", created.at("/modelOption/format").asText());
        String id = created.path("previewId").asText();
        scheduledTask(id).run();
        var entry = records.get(id);
        assertEquals("DOWNLOAD_PENDING", entry.getStatus());
        assertEquals(url, entry.getProviderImageUrl());
        resume(entry).run();
        assertEquals("SUCCEEDED", entry.getStatus());
        assertEquals("published.png", entry.getImageUrl());
        assertNull(entry.getProviderImageUrl());
        verify(studio).submit(any());
        verify(studio, times(2)).download(same(files), anyString(), eq(url));
        verify(studio, never()).poll(any());
    }

    @Test void syncUrlWithoutRecoveryDownloadsDirectlyAndCannotResume() {
        var studio = registerStudio(false);
        String url = "https://studio.example.test/result.png";
        when(studio.submit(any())).thenReturn(Result.generated("request", null, url));
        String id = service.create("PROJECT", request("studio-image")).path("previewId").asText();
        when(studio.download(files, id, url)).thenReturn("result.png");
        scheduledTask(id).run();
        var entry = records.get(id);
        assertEquals("SUCCEEDED", entry.getStatus());
        assertEquals("result.png", entry.getImageUrl());
        assertEquals(0, entry.getDownloadAttempts());
        assertNull(entry.getProviderImageUrl());
        verify(files, never()).publishDownload(any(), any());
    }

    @Test void inlineImageBeatsUrlAndMissingImageFailsWithoutDownloading() {
        byte[] png = {1, 2, 3};
        when(openAi.submit(any())).thenReturn(Result.generated("inline", png, SIGNED_RESULT), Result.generated("empty", null, " "));
        when(files.savePngResult(anyString(), same(png))).thenReturn("inline.png");
        String id = service.create("PROJECT", request(CHAT)).path("previewId").asText();
        scheduledTask(id).run();
        assertEquals("inline.png", records.get(id).getImageUrl());
        var missing = request(CHAT);
        missing.setClientChangeId("CHANGE-MISSING");
        String missingId = service.create("PROJECT", missing).path("previewId").asText();
        scheduledTask(missingId).run();
        assertEquals("FAILED", records.get(missingId).getStatus());
        assertTrue(records.get(missingId).getErrorMessage().contains("没有返回图片"));
        verify(openAi, never()).download(any(), any(), any());
    }

    private RenderPreview startUrlDownload() {
        when(openAi.submit(any())).thenReturn(Result.generated("chat-url", null, SIGNED_RESULT));
        when(files.publishDownload(anyString(), anyString())).thenReturn("/uploads/render-previews/published.png");
        var request = request(CHAT);
        request.setView("AUTO");
        String id = service.create("PROJECT", request).path("previewId").asText();
        var work = scheduledTask(id);
        clearInvocations(scheduler);
        work.run();
        return records.get(id);
    }

    private RenderPreview pendingDownload() {
        when(openAi.download(same(files), anyString(), eq(SIGNED_RESULT)))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(true, "HTTP 429"))
            .thenReturn("staged");
        var entry = startUrlDownload();
        assertEquals("DOWNLOAD_PENDING", entry.getStatus());
        assertEquals(1, entry.getDownloadAttempts());
        return entry;
    }

    private Runnable resume(RenderPreview entry) {
        clearInvocations(scheduler);
        entry.setNextDownloadAt(LocalDateTime.now().minusSeconds(1));
        var response = service.get("PROJECT", entry.getPreviewId());
        assertEquals("DOWNLOADING", response.path("status").asText());
        assertFalse(response.toString().contains(entry.getDownloadToken()));
        assertFalse(response.toString().contains("private-download-signature"));
        return scheduledTask(entry.getPreviewId());
    }

    @Test void recoversPersistedOpenAiUrlAfterRestartWithoutResubmittingOrPollingProvider() {
        var entry = pendingDownload();
        String id = entry.getPreviewId();
        assertEquals(SIGNED_RESULT, entry.getProviderImageUrl());
        assertEquals("chat-url", entry.getProviderRequestId());
        assertNull(entry.getImageUrl());
        assertFalse(entry.toString().contains("private-download-signature"));
        var request = request(CHAT);
        request.setView("AUTO");
        var repeated = service.create("PROJECT", request);
        assertEquals(id, repeated.path("previewId").asText());
        assertFalse(repeated.toString().contains("private-download-signature"));
        long completedAt = repeated.at("/generationTiming/providerCompletedAt").asLong();
        assertTrue(completedAt > 0);
        assertEquals("DOWNLOAD_PENDING", service.get("PROJECT", id).path("status").asText());
        verifyNoInteractions(scheduler);
        service = newService(resolver);
        var retry = resume(entry);
        assertEquals("DOWNLOADING", service.get("PROJECT", id).path("status").asText());
        verify(scheduler).schedule(eq(CHAT), eq(id), anyLong(), any(), any());
        retry.run();
        var result = service.get("PROJECT", id);
        assertEquals("SUCCEEDED", result.path("status").asText());
        assertEquals("/uploads/render-previews/published.png", result.path("imageUrl").asText());
        assertEquals(completedAt, result.at("/generationTiming/providerCompletedAt").asLong());
        assertTrue(result.at("/generationTiming/readyAt").asLong() >= completedAt);
        assertNull(entry.getProviderImageUrl());
        assertNull(entry.getDownloadToken());
        assertNull(entry.getDownloadLeaseUntil());
        verify(openAi).submit(any());
        verify(openAi, times(2)).download(same(files), anyString(), eq(SIGNED_RESULT));
        verify(openAi, never()).poll(anyString());
        verify(files).publishDownload(anyString(), eq(id));
    }

    @Test void stopsAfterFourDownloadsWithBackoffAndBillingWarning() {
        when(openAi.download(same(files), anyString(), eq(SIGNED_RESULT)))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(true, "超时"));
        var entry = startUrlDownload();
        for (int seconds : List.of(5, 15, 30)) {
            assertEquals("DOWNLOAD_PENDING", entry.getStatus());
            assertTrue(entry.getNextDownloadAt().isAfter(entry.getUpdatedAt().plusSeconds(seconds - 1)));
            assertFalse(entry.getNextDownloadAt().isAfter(entry.getUpdatedAt().plusSeconds(seconds)));
            resume(entry).run();
        }
        clearInvocations(scheduler);
        var failed = service.get("PROJECT", entry.getPreviewId());
        assertEquals("FAILED", failed.path("status").asText());
        assertEquals("DOWNLOAD", failed.path("failureStage").asText());
        assertTrue(failed.path("errorMessage").asText().contains("额外费用"));
        assertNull(entry.getProviderImageUrl());
        assertNull(entry.getDownloadLeaseUntil());
        assertNull(entry.getNextDownloadAt());
        assertEquals(4, entry.getDownloadAttempts());
        verifyNoInteractions(scheduler);
        verify(openAi).submit(any());
        verify(openAi, times(4)).download(same(files), anyString(), eq(SIGNED_RESULT));
        verify(files, never()).publishDownload(anyString(), anyString());
    }

    @Test void adminAndHistoryReadsDoNotTriggerDueDownloadAndQueueRejectionCostsNoAttempt() {
        var entry = pendingDownload();
        entry.setNextDownloadAt(LocalDateTime.now().minusSeconds(1));
        when(mapper.list("PROJECT", "ROOM")).thenReturn(List.of(entry));
        assertFalse(service.list("PROJECT", "ROOM").toString().contains("private-download-signature"));
        when(access.isSystemAdminView()).thenReturn(true);
        assertEquals("DOWNLOAD_PENDING", service.get("PROJECT", entry.getPreviewId()).path("status").asText());
        verifyNoInteractions(scheduler);
        when(access.isSystemAdminView()).thenReturn(false);
        when(scheduler.schedule(anyString(), anyString(), anyLong(), any(), any())).thenAnswer(call -> {
            assertTrue(call.<Long>getArgument(2) <= System.currentTimeMillis() + 30_000);
            call.<java.util.function.Consumer<RenderTaskScheduler.RejectionReason>>getArgument(4)
                .accept(RenderTaskScheduler.RejectionReason.FULL);
            return false;
        });
        assertEquals("DOWNLOAD_PENDING", service.get("PROJECT", entry.getPreviewId()).path("status").asText());
        assertNull(entry.getDownloadToken());
        assertTrue(entry.getNextDownloadAt().isAfter(LocalDateTime.now()));
        assertEquals(1, entry.getDownloadAttempts());
        entry.setCreatedAt(LocalDateTime.now().minusHours(24));
        assertEquals("DOWNLOAD", service.get("PROJECT", entry.getPreviewId()).path("failureStage").asText());
        verify(openAi).download(same(files), anyString(), anyString());
    }

    @Test void staleDownloadCannotOverwriteNewOwnerOrAuditTwice() {
        var entry = pendingDownload();
        var retry = resume(entry);
        String oldToken = entry.getDownloadToken();
        doAnswer(call -> {
            entry.setDownloadLeaseUntil(LocalDateTime.now().minusSeconds(1));
            resume(entry).run();
            return "staged";
        }).when(openAi).download(files, oldToken, SIGNED_RESULT);
        retry.run();
        assertEquals("SUCCEEDED", entry.getStatus());
        verify(files, never()).publishDownload(eq(oldToken), anyString());
        verify(files).publishDownload(anyString(), eq(entry.getPreviewId()));
        verify(files).discardDownload(oldToken);
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        verify(openAi).submit(any());
    }

    @Test void concurrentQueriesAndDuplicateCallbackOnlyStartOneDownload() throws Exception {
        var entry = pendingDownload();
        entry.setNextDownloadAt(LocalDateTime.now().minusSeconds(1));
        doAnswer(call -> {
            synchronized (records) {
                return call.<TransactionCallback<Object>>getArgument(0).doInTransaction(null);
            }
        }).when(transactions).execute(any());
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var queries = new ArrayList<java.util.concurrent.Future<String>>();
            for (int index = 0; index < 2; index++) {
                queries.add(pool.submit(() -> {
                    start.await();
                    return service.get("PROJECT", entry.getPreviewId()).path("status").asText();
                }));
            }
            start.countDown();
            for (var query : queries) assertEquals("DOWNLOADING", query.get(5, TimeUnit.SECONDS));
        }
        var work = scheduledTask(entry.getPreviewId());
        doAnswer(call -> { work.run(); return "staged"; }).when(openAi).download(files, entry.getDownloadToken(), SIGNED_RESULT);
        work.run();
        assertEquals(2, entry.getDownloadAttempts());
        verify(openAi, times(2)).download(same(files), anyString(), eq(SIGNED_RESULT));
        verify(openAi).submit(any());
    }

    @Test void changedRouteTerminatesDownloadBeforeSendingNewRequest() {
        var entry = pendingDownload();
        entry.setProviderBaseUrl("https://another.example.test");
        resume(entry).run();
        assertEquals("FAILED", entry.getStatus());
        assertTrue(entry.getErrorMessage().contains("配置"));
        assertEquals(1, entry.getDownloadAttempts());
        verify(openAi).download(same(files), anyString(), anyString());
    }

    @Test void failedPendingPersistenceNeverStartsDownloadOrResubmits() {
        when(openAi.submit(any())).thenReturn(Result.generated("chat-url", null, SIGNED_RESULT));
        var request = request(CHAT);
        request.setView("AUTO");
        var id = service.create("PROJECT", request).path("previewId").asText();
        when(mapper.update(any())).thenAnswer(call -> {
            var pending = call.<RenderPreview>getArgument(0);
            assertEquals("DOWNLOAD_PENDING", pending.getStatus());
            assertEquals(SIGNED_RESULT, pending.getProviderImageUrl());
            return 0;
        });
        assertThrows(BusinessException.class, scheduledTask(id)::run);
        assertEquals(id, service.create("PROJECT", request).path("previewId").asText());
        verify(openAi, never()).download(any(), anyString(), anyString());
        verify(openAi).submit(any());
    }

    @Test void deletedDownloadIsDiscardedWithoutPublishing() {
        var entry = pendingDownload();
        var retry = resume(entry);
        String token = entry.getDownloadToken();
        doAnswer(call -> { records.clear(); return "staged"; }).when(openAi).download(files, token, SIGNED_RESULT);
        retry.run();
        assertTrue(records.isEmpty());
        verify(files, never()).publishDownload(anyString(), anyString());
        verify(files).discardDownload(token);
    }

    @Test void expiredLinkStopsImmediatelyAndCannotBeSubmittedAgain() {
        when(openAi.download(same(files), anyString(), eq(SIGNED_RESULT)))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(false, "链接过期"));
        var entry = startUrlDownload();
        var request = request(CHAT);
        request.setView("AUTO");
        var failed = service.create("PROJECT", request);
        assertEquals("DOWNLOAD", failed.path("failureStage").asText());
        assertEquals("FAILED", entry.getStatus());
        assertNull(entry.getProviderImageUrl());
        verifyNoInteractions(scheduler);
        verify(openAi).submit(any());
    }

    @Test void nanoBananaOpenAiModeDownloadsHttpsResultAndDoesNotRetryFailureOnPoll() {
        var request=request(CHAT);request.setView("AUTO");
        String url="https://ai2.tokenspace.net.cn/images/out.png";
        when(openAi.submit(any())).thenReturn(Result.generated("chatcmpl-url",null,url));
        when(openAi.download(same(files),anyString(),eq(url))).thenReturn("/uploads/render-previews/banana-url.png");
        when(files.publishDownload(anyString(),anyString())).thenReturn("/uploads/render-previews/banana-url.png");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        var created=service.create("PROJECT",request);
        verify(scheduler).schedule(eq(CHAT),anyString(),anyLong(),task.capture(),any());
        task.getValue().run();
        var ok=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",ok.path("status").asText());
        assertEquals("/uploads/render-previews/banana-url.png",ok.path("imageUrl").asText());

        when(openAi.submit(any())).thenThrow(new RenderImageModel.GatewayFailure("生图鉴权失败，请核对网关密钥和模型权限", "req-valid"));
        var failedRequest=request(CHAT);failedRequest.setView("AUTO");failedRequest.setClientChangeId("CHANGE-NB3-FAIL");
        var failedCreated=service.create("PROJECT",failedRequest);
        assertEquals("SUBMITTING",failedCreated.path("status").asText());
        task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler,times(2)).schedule(eq(CHAT),anyString(),anyLong(),task.capture(),any());
        task.getValue().run();
        var failed=service.get("PROJECT",failedCreated.path("previewId").asText());
        assertEquals("FAILED",failed.path("status").asText());
        assertEquals("生图鉴权失败，请核对网关密钥和模型权限",failed.path("errorMessage").asText());
        assertEquals("req-valid",failed.path("providerRequestId").asText());
        assertEquals("FAILED",service.get("PROJECT",failedCreated.path("previewId").asText()).path("status").asText());
        verify(openAi,times(2)).submit(any());
        verify(openAi,never()).poll(anyString());
        verifyNoInteractions(gemini);
    }

    @Test void decorChecksOriginalOperatorAndRoomBeforeBilling() {
        var request = decorationRequest();
        when(access.currentUserId()).thenReturn("original-id");
        CurrentUserContext.set("original-actor");
        ObjectNode accepted;
        try { accepted = service.create("PROJECT",request); }
        finally { CurrentUserContext.clear(); }
        assertFalse(accepted.toString().contains("original-"));
        assertFalse(accepted.toString().contains("decorInput"));
        String id=accepted.path("previewId").asText();
        assertEquals("QUEUED",accepted.path("generationStage").asText());
        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        assertEquals("",records.get(id).getPrompt());
        when(access.currentUserId()).thenAnswer(call -> {
            assertEquals("original-actor",CurrentUserContext.currentUsername());
            return "original-id";
        });
        ((ObjectNode)objects.get(1)).put("x",-5400);
        sync();
        var task=scheduledTask(id);
        task.run();
        task.run();
        assertEquals("system",CurrentUserContext.currentUsername());
        assertEquals("FAILED",records.get(id).getStatus());
        assertTrue(records.get(id).getErrorMessage().contains("空间或方案已变化"));
        verify(gemini,never()).submit(any());
    }

    @Test void acceptedDecorChecksVisibleRegionsEvenWhenRoomSnapshotDoesNotChange() {
        var request = decorationRequest();
        request.setExpectedDecorationRegions(json.createArrayNode());
        canvas.setRevision(4);
        var id=service.create("PROJECT",request).path("previewId").asText();
        var polygon=((ObjectNode)objects.get(0)).putArray("layoutRegions").addObject().put("enabled",true).putArray("polygonMm");
        polygon.addArray().add(0).add(0);
        polygon.addArray().add(100).add(0);
        polygon.addArray().add(100).add(100);
        sync();
        scheduledTask(id).run();
        assertEquals("FAILED",records.get(id).getStatus());
        assertTrue(service.get("PROJECT",id).path("stale").asBoolean());
        request.setClientChangeId("NEW-ID");
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verify(gemini,never()).submit(any());
    }

    @Test void timedOutPreparationCannotBillWhenWorkerReturns() throws Exception {
        var id=service.create("PROJECT",decorationRequest()).path("previewId").asText();
        var row=records.get(id);
        var snapshot=(ObjectNode)json.readTree(row.getSnapshotJson());
        snapshot.withObject("/renderProductReferences/generationTiming").put("preparationStartedAt",1).put("deadlineAt",2);
        row.setSnapshotJson(snapshot.toString());
        service.advanceDecor("PROJECT",id);
        scheduledTask(id).run();
        assertEquals("FAILED",row.getStatus());
        assertTrue(row.getErrorMessage().contains("准备超时"));
        verify(gemini,never()).submit(any());
    }

    @Test void revokedAccountCannotGenerateQueuedDecor() {
        when(access.currentUserId()).thenReturn("actor");
        var id=service.create("PROJECT",decorationRequest()).path("previewId").asText();
        when(access.currentUserId()).thenReturn("replacement");
        scheduledTask(id).run();
        assertEquals("FAILED",records.get(id).getStatus());
        verify(gemini,never()).submit(any());
    }

    @Test void decorChecksProductsAgainAfterPreparingAndKeepsGuideOnFailure() {
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var request=decorationRequest();
        request.setModel(MINI);
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        var accepted=service.create("PROJECT",request);
        var id=accepted.path("previewId").asText();
        verifyNoInteractions(products);
        doAnswer(call -> {
            assertEquals("PREPARING",service.get("PROJECT",id).path("generationStage").asText());
            var product=json.createObjectNode().put("productId","SKU-1").put("referenceId","P1").put("name","办公桌");
            return selectedProduct(new byte[]{1,2,3},product);
        }).when(products).prepareDecor(any(),any(),any());
        doThrow(new BusinessException("商品失效")).when(products).recheckProducts(any());
        scheduledTask(id).run();
        var failed=service.get("PROJECT",id);
        assertEquals("商品失效",failed.path("errorMessage").asText());
        assertEquals(accepted.get("layoutGuideUrl"),failed.get("layoutGuideUrl"));
        verify(miniMax,never()).submit(any());
    }

    @Test void monitorCompletesRemoteDecorWithoutBrowserEvenAfterUnrelatedRevision() throws Exception {
        var accepted=service.create("PROJECT",decorationRequest());
        String id=accepted.path("previewId").asText();
        canvas.setRevision(4);
        when(gemini.submit(any())).thenReturn(Result.accepted("async-task","async-id"));
        when(gemini.poll("async-task")).thenThrow(new BusinessException("temporary"))
            .thenReturn(Result.polled("SUCCEEDED",null,"https://example.test/render.png"));
        when(files.publishDownload(anyString(),eq(id))).thenReturn("/uploads/render-previews/final.png");
        var task=scheduledTask(id);
        task.run();
        task.run();
        var row=records.get(id);
        assertEquals("PENDING",row.getStatus());
        assertThrows(BusinessException.class,()->service.advanceDecor("PROJECT",id));
        assertEquals("PENDING",row.getStatus());
        when(mapper.dueDecor(anyLong(),any())).thenReturn(List.of(row));
        var monitor=new DecorRenderMonitor(mapper,service);
        var done=new CountDownLatch(1);
        when(mapper.update(any())).thenAnswer(call->{
            if ("SUCCEEDED".equals(row.getStatus())) done.countDown();
            return 1;
        });
        try {
            monitor.check();
            assertTrue(done.await(5,TimeUnit.SECONDS));
            assertEquals("/uploads/render-previews/final.png",row.getImageUrl());
            verify(gemini).submit(any());
            verify(gemini,times(2)).poll(any());
            verify(gemini).download(any(),any(),any());
        } finally { monitor.stop(); }
    }

    @Test void remoteDecorRetriesOnlyDownloadWithNoBrowser() {
        String id=service.create("PROJECT",decorationRequest()).path("previewId").asText();
        when(gemini.submit(any())).thenReturn(Result.accepted("decor-retry","req"));
        when(gemini.poll("decor-retry")).thenReturn(Result.polled("SUCCEEDED",null,SIGNED_RESULT));
        when(gemini.download(same(files),anyString(),eq(SIGNED_RESULT)))
            .thenThrow(new RenderPreviewFiles.DownloadFailure(true,"timeout")).thenReturn("downloaded");
        when(files.publishDownload(anyString(),eq(id))).thenReturn("/uploads/render-previews/final.png");
        scheduledTask(id).run();
        service.advanceDecor("PROJECT",id);
        var pending=service.get("PROJECT",id);
        assertEquals("SAVING",pending.path("generationStage").asText());
        assertFalse(pending.toString().contains("private-download-signature"));
        records.get(id).setNextDownloadAt(LocalDateTime.now().minusSeconds(1));
        service.advanceDecor("PROJECT",id);
        var jobs=ArgumentCaptor.forClass(Runnable.class);
        verify(scheduler,times(2)).schedule(anyString(),eq(id),anyLong(),jobs.capture(),any());
        jobs.getAllValues().getLast().run();
        assertEquals("SUCCEEDED",records.get(id).getStatus());
        verify(gemini).submit(any());
        verify(gemini).poll(any());
        verify(gemini,times(2)).download(any(),any(),any());
    }

    @Test void decorationUsesOnlyTheCapturedImageAndRemainsBoundToTheConfirmedScheme() {
        var request=decorationRequest();
        request.setConfirmationId("PROP-A");
        request.setInstructions("柔和自然光");
        when(confirmations.requireConfirmedScene("PROJECT","ROOM","PROP-A")).thenThrow(new BusinessException("方案已过期"));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verifyNoInteractions(gemini,files);
        doReturn(request.getExpectedSnapshot()).when(confirmations).requireConfirmedScene("PROJECT","ROOM","PROP-A");
        var now=LocalDateTime.now();
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A",3,now,true));
        when(gemini.submit(any())).thenReturn(Result.accepted("decor-job","decor-request"));
        String imageUrl="https://cloudflarer2.ttapi.io/decor.jpg";
        when(files.publishDownload(anyString(),anyString())).thenReturn("/uploads/render-previews/decor.png");
        when(gemini.poll("decor-job")).thenReturn(Result.polled("SUCCEEDED",null,imageUrl));
        when(gemini.download(same(files),anyString(),eq(imageUrl))).thenReturn("/uploads/render-previews/decor.png");

        var created=service.create("PROJECT",request);
        String id=created.path("previewId").asText();
        assertEquals("PROP-A",created.path("confirmationId").asText());
        assertFalse(created.path("stale").asBoolean());
        assertEquals("decoratedThreeScene",created.path("sourceType").asText());
        assertEquals("oak",created.path("decoration").path("theme").asText());
        assertFalse(created.path("productImagesUsed").asBoolean());
        assertFalse(created.has("planGuideUrl"));
        verify(gemini,never()).submit(any());
        scheduledTask(id).run();
        created = service.get("PROJECT",id);
        verify(office).checkProposalCatalog("PROJECT");
        verify(gemini,never()).poll(any());
        var references=created.path("productReferences");
        assertEquals("DECORATED_THREE_SCENE",references.path("generationImages").get(0).path("role").asText());
        assertEquals(1,references.path("generationImages").size());
        byte[] png=RenderSceneReference.decode(request.getSceneReference()).png();
        var input=submitted(gemini,NATIVE);
        assertEquals(1,input.references().size());
        assertArrayEquals(png,input.references().getFirst());
        String prompt=input.prompt();
        assertTrue(prompt.contains("场景严格保持1件家具") && prompt.contains("柔和自然光") && prompt.contains("底图主题为「暖木自然」"));
        assertFalse(prompt.contains("商品") || prompt.contains("3500K"));
        assertBaseline("b9a471ecfce0d032ebe6a7e475354ce008fe9a465faeb897a1450faa0e3a51ce", prompt);

        assertEquals(id,service.create("PROJECT",request).path("previewId").asText());
        request.setDecoration(new RenderPreviewRequest.Decoration("oak",false,true,false));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A",3,now,false));
        service.advanceDecor("PROJECT",id);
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
        verify(gemini,times(1)).submit(any());
        verifyNoInteractions(products,productAudit,geometryAudit);
    }

    @Test void miniMaxDecorationRendersOnlyTheCapturedImage() {
        var request=decorationRequest();
        request.setModel("MiniMax-H3-Image");
        var task=org.mockito.ArgumentCaptor.forClass(Runnable.class);
        byte[] png=RenderSceneReference.decode(request.getSceneReference()).png();
        when(miniMax.submit(any())).thenReturn(Result.generated("decor-h3",png,null));
        when(files.savePngResult(anyString(),same(png))).thenReturn("/uploads/render-previews/decor-h3.png");

        var created=service.create("PROJECT",request);
        assertEquals("SUBMITTING",created.path("status").asText());
        verify(scheduler).schedule(eq(MINI),anyString(),anyLong(),task.capture(),any());
        task.getValue().run();
        var input=submitted(miniMax,request.getModel());
        assertEquals(1,input.references().size());
        assertArrayEquals(png,input.references().getFirst());
        assertTrue(input.prompt().contains("场景严格保持1件家具"));
        var result=service.get("PROJECT",created.path("previewId").asText());
        assertEquals("SUCCEEDED",result.path("status").asText());
        assertEquals("/uploads/render-previews/decor-h3.png",result.path("imageUrl").asText());
        verifyNoInteractions(gemini,openAi,products,productAudit,geometryAudit);
    }

    @Test void noFadedWallInCaptureDoesNotImplyACutaway() throws Exception {
        var request = decorationRequest();
        var image = new java.awt.image.BufferedImage(1536,1024,java.awt.image.BufferedImage.TYPE_INT_RGB);
        var graphics = image.createGraphics();
        try {
            graphics.setColor(java.awt.Color.LIGHT_GRAY);
            graphics.fillRect(0,0,1536,720);
            graphics.setColor(java.awt.Color.WHITE);
            graphics.fillRect(0,720,1536,304);
            graphics.setColor(java.awt.Color.DARK_GRAY);
            graphics.fillRect(400,500,780,60);
            graphics.fillRect(400,560,50,300);
            graphics.fillRect(1130,560,50,300);
        } finally { graphics.dispose(); }
        var bytes = new java.io.ByteArrayOutputStream();
        ImageIO.write(image,"png",bytes);
        request.setSceneReference(new RenderPreviewRequest.SceneReference("data:image/png;base64," + Base64.getEncoder().encodeToString(bytes.toByteArray()),request.getSceneReference().frame()));
        when(gemini.submit(any())).thenReturn(Result.accepted("opaque","req"));
        scheduledTask(service.create("PROJECT",request).path("previewId").asText()).run();
        var input = submitted(gemini,NATIVE);
        assertArrayEquals(bytes.toByteArray(),input.references().getFirst());
        assertTrue(input.prompt().contains("仅对输入底图中已经淡化的近侧墙"));
        assertTrue(input.prompt().contains("如果底图不存在淡化墙，不得自行增加剖切或透明效果"));
        assertFalse(input.prompt().contains("成图按实体"));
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
            .thenReturn(selectedProduct(board, productsManifest.get(0)));
        when(miniMax.submit(any())).thenReturn(Result.generated("decor-products",base,null));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products.png");
        var created=service.create("PROJECT",request);
        var id=created.path("previewId").asText();
        scheduledTask(id).run();
        created=service.get("PROJECT",id);
        assertTrue(created.path("productImagesUsed").asBoolean());
        assertEquals("oak",created.path("decoration").path("theme").asText());
        var inputs=created.path("productReferences").path("generationImages");
        assertEquals(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD"),inputs.findValuesAsText("role"));
        var input=submitted(miniMax,request.getModel());
        var images=input.references();
        assertEquals(3,images.size());
        assertArrayEquals(base,images.getFirst());
        assertFalse(Arrays.equals(base,images.get(1)));
        assertArrayEquals(board,images.get(2));
        String prompt=input.prompt();
        assertEquals("decor-products-v2-structured", created.at("/generationExperiment/promptVersion").asText());
        assertTrue(prompt.contains("底图缺失的项目不得补画") && prompt.contains("底图主题为「暖木自然」"));
        assertTrue(prompt.contains("图2与图1使用相同机位") && prompt.contains("图3为商品参考板")
                && prompt.contains("浅橡木职员桌（白色侧柜）") && prompt.contains("P1外观使用数量为1件")
                && !prompt.contains("空间左侧后侧的"));
        verify(productAudit).audit(any(),any(),anyList(),any(),any(),any(),eq(false));
    }

    @ParameterizedTest
    @CsvSource({
        "slate,false,false,false", "slate,true,false,false", "slate,false,true,false", "slate,false,false,true",
        "slate,true,true,false", "slate,true,false,true", "slate,false,true,true", "slate,true,true,true",
        "oak,false,false,false", "oak,true,false,false", "oak,false,true,false", "oak,false,false,true",
        "oak,true,true,false", "oak,true,false,true", "oak,false,true,true", "oak,true,true,true"
    })
    void geminiDecorProductsKeepsFourImagesAndBearingsWithSelectedStyleAndSoftDecor(
            String theme, boolean plant, boolean wallAccent, boolean linearLights) throws Exception {
        var properties = new RenderProperties();
        var factory = register(properties.getOpenAi(),openAi,new OpenAiImageModel.Factory(json),"studio",OPENAI_BASE);
        properties.getOpenAi().getFirst().setModelName(CHAT);
        service = newService(new RenderImageModelResolver(new RenderImageModelRegistry(properties,List.of(factory))));
        when(openAi.available()).thenReturn(true);
        assertTrue(service.modelOptions().options().getFirst().capabilities().decorOrientationPlan());
        ((ObjectNode)objects.get(1)).put("productId","SKU-1").put("furnitureTemplateId","desk-straight");
        objects.addObject().put("id","seat").put("kind","furniture").put("zoneId","ROOM").put("label","办公椅")
            .put("x",-3200).put("y",-3500).put("w",600).put("h",600).put("rotation",0).put("furnitureTemplateId","chair-office");
        sync();
        var request = decorationRequest();
        request.setModel("studio");
        request.setDecoration(new RenderPreviewRequest.Decoration(theme, plant, wallAccent, linearLights));
        boolean oak = theme.equals("oak");
        String preference = oak ? "灰色地毯" : "深色实木地板";
        request.setInstructions(preference);
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        byte[] base = RenderSceneReference.decode(request.getSceneReference()).png();
        byte[] board = {9,8,7};
        var product = json.createObjectNode().put("productId","SKU-1").put("referenceId","P1").put("name","办公桌");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(selectedProduct(board,product));
        when(openAi.submit(any())).thenReturn(Result.generated("decor-products",base,null));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products.png");
        var created = service.create("PROJECT",request);
        var previewId = created.path("previewId").asText();
        scheduledTask(previewId).run();
        created=service.get("PROJECT",previewId);
        var manifest = created.at("/productReferences/generationImages");
        assertEquals(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD","SEMANTIC_PLAN"),manifest.findValuesAsText("role"));
        assertEquals(created.get("planGuideUrl"),manifest.get(3).get("url"));
        var input = submitted(openAi,"studio");
        assertEquals(4,input.references().size());
        assertArrayEquals(base,input.references().getFirst());
        assertArrayEquals(board,input.references().get(2));
        for (int index = 0; index < manifest.size(); index++) {
            assertEquals(manifest.get(index).path("sha256").asText(), VisionImagePreparer.sha256(input.references().get(index)));
        }
        var image = javax.imageio.ImageIO.read(new java.io.ByteArrayInputStream(input.references().getLast()));
        var scene = request.getExpectedSnapshot();
        var frame = RenderSpatialControl.prepare(scene,RenderFurnitureBindings.from(scene)).planFrame();
        var center = frame.pixel(new java.awt.geom.Point2D.Double(-2900,-3200));
        assertEquals(new java.awt.Color(190,58,14).getRGB(),image.getRGB((int)center.x,(int)center.y-15));
        assertTrue(input.prompt().contains("图4是当前空间的俯视平面核对图"));
        assertTrue(input.prompt().contains("F1：办公桌，坐人侧朝左（270°）"));
        assertTrue(input.prompt().contains("F2：办公椅，正面朝上（0°）"));
        String prompt = input.prompt();
        assertEquals(records.get(created.path("previewId").asText()).getPrompt(), prompt);
        assertTrue(prompt.contains("P1外观使用数量为1件，仅应用于F1（办公桌）"));
        boolean selected = plant || wallAccent || linearLights;
        assertEquals("decor-orientation-v4-structured", created.at("/generationExperiment/promptVersion").asText());
        assertEquals(theme, created.at("/decoration/theme").asText());
        assertTrue(prompt.contains(oak ? "暖木自然：" : "浅灰商务："));
        assertTrue(prompt.contains("当前空间为「L形办公室」。"));
        assertEquals(oak, prompt.contains("浅橡木色木地板"));
        assertEquals(oak, prompt.contains("暖白色哑光乳胶漆"));
        assertEquals(oak, prompt.contains("3500K"));
        assertEquals(!oak, prompt.contains("中浅灰色商业方块地毯"));
        assertEquals(!oak, prompt.contains("浅灰白色哑光乳胶漆"));
        assertEquals(!oak, prompt.contains("4000K"));
        assertTrue(prompt.contains("按指定主题重设"));
        assertFalse(prompt.contains("保留底图已有墙地材质") || prompt.contains("沿用装修底图的风格"));
        assertTrue(prompt.contains("商品外观以对应商品参考板为准"));
        assertEquals(plant ? 1 : 0, prompt.split("绿植：适当点缀少量自然、舒展的绿植", -1).length - 1);
        assertEquals(wallAccent ? 1 : 0, prompt.split("墙饰：在适宜的空白墙面上", -1).length - 1);
        assertEquals(linearLights ? 1 : 0, prompt.split("线性灯：适当融入简洁、流畅的线性灯具", -1).length - 1);
        assertEquals(selected, prompt.contains("仅在空间允许时少量补充"));
        assertDecoration(prompt, request, true);
    }

    @ParameterizedTest
    @CsvSource({"ready", "unavailable", "replaced", "auditFailed", "rejected"})
    void geminiHotspotsUsePostDownloadSnapshotAndNeverReplaceNewerResults(String scenario) throws Exception {
        var properties = new RenderProperties();
        var factory = register(properties.getOpenAi(),openAi,new OpenAiImageModel.Factory(json),"studio",OPENAI_BASE);
        properties.getOpenAi().getFirst().setModelName(CHAT);
        service = newService(new RenderImageModelResolver(new RenderImageModelRegistry(properties,List.of(factory))));
        when(openAi.available()).thenReturn(true);
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var request = decorationRequest();
        request.setModel("studio");
        request.setPromptMode("CONCISE_V11");
        request.setReferenceMode("GUIDE_PRODUCT");
        var scene = request.getSceneReference();
        var projected = new RenderPreviewRequest.SceneReference.InstanceProjection("F1","VISIBLE",json.readTree("[100,200,400,700]"));
        var labels = List.of(new RenderPreviewRequest.SceneReference.LabelPoint("F1",220,300));
        request.setSceneReference(new RenderPreviewRequest.SceneReference(scene.png(),scene.frame(),labels,List.of(projected)));
        var product = json.createObjectNode().put("productId","SKU-1").put("referenceId","P1").put("name","办公桌");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(selectedProduct(new byte[]{9,8,7},product));
        var base = RenderSceneReference.decode(scene).png();
        when(openAi.submit(any())).thenReturn(Result.generated("decor-products",base,null));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products.png");
        var created = service.create("PROJECT", json.readValue(json.writeValueAsBytes(request), RenderPreviewRequest.class));
        String id = created.path("previewId").asText();
        if (scenario.equals("rejected")) doThrow(new java.util.concurrent.RejectedExecutionException()).when(visionTasks).executeJob(any());
        scheduledTask(id).run();
        var saved = service.get("PROJECT",id);
        assertEquals("SUCCEEDED",saved.path("status").asText());
        if (scenario.equals("rejected")) {
            assertEquals("QUEUE_FULL", saved.path("locationError").asText());
            assertEquals("UNAVAILABLE", saved.at("/qualityAudit/status").asText());
            return;
        }
        assertTrue(saved.path("locationPending").asBoolean());
        assertTrue(saved.path("auditPending").asBoolean());
        assertEquals("PENDING",saved.at("/productReferences/productHotspots/status").asText());
        var task = ArgumentCaptor.forClass(Runnable.class);
        verify(visionTasks,times(2)).executeJob(task.capture());
        var audit = json.createObjectNode().put("status","PASS");
        audit.putObject("composition").put("status","PASS");
        audit.putArray("items").addObject().put("furnitureReferenceId","F1").put("observedProductReferenceId","P1")
            .put("identityStatus","CONFIRMED").put("visibility","VISIBLE").set("resultBbox1000",json.readTree("[110,210,405,705]"));
        var call = when(location.locate(any(),any(),any(),anyLong(),eq("studio"),any()));
        if (scenario.equals("unavailable")) call.thenThrow(new BusinessException("视觉服务不可用"));
        else call.thenAnswer(invocation -> new RenderProductHotspotService(properties).resolve(invocation.getArgument(0), audit));
        if (scenario.equals("auditFailed")) when(productAudit.audit(any(),any(),anyList(),any(),any(),any(),eq(false))).thenThrow(new BusinessException("商品板缺失"));
        var latest = json.readTree(records.get(id).getSnapshotJson());
        ((ObjectNode)latest.path("renderProductReferences")).put("otherReview","kept");
        records.get(id).setSnapshotJson(latest.toString());
        if (scenario.equals("replaced")) records.get(id).setContentHash("newer");
        var tasks = task.getAllValues();
        int first = scenario.equals("ready") ? 0 : 1;
        tasks.get(first).run();
        if (!scenario.equals("replaced")) {
            var partial = service.get("PROJECT", id);
            assertEquals(first == 0, partial.path("auditPending").asBoolean());
            assertEquals(first == 1, partial.path("locationPending").asBoolean());
        }
        tasks.get(1-first).run();
        var completed = service.get("PROJECT",id);
        assertEquals("kept",completed.at("/productReferences/otherReview").asText());
        assertEquals("SUCCEEDED",completed.path("status").asText());
        var locations = completed.at("/productReferences/productHotspots");
        assertEquals(switch (scenario) { case "ready", "auditFailed" -> "READY"; case "replaced" -> "PENDING"; default -> "UNAVAILABLE"; },locations.path("status").asText());
        if (scenario.equals("ready") || scenario.equals("auditFailed")) assertEquals(110, locations.at("/items/0/resultBbox1000/0").asInt());
        else assertFalse(locations.at("/items/0").has("resultBbox1000"));
        if (scenario.equals("auditFailed")) assertEquals("UNAVAILABLE", completed.at("/qualityAudit/status").asText());
        if (scenario.equals("ready")) {
            clearInvocations(visionTasks, productAudit);
            var previous = (ObjectNode)json.readTree(records.get(id).getSnapshotJson());
            ((ObjectNode)previous.at("/renderProductReferences/productHotspots")).put("version", "product-hotspots-v1");
            records.get(id).setSnapshotJson(previous.toString());
            var waiting = service.retryLocation("PROJECT", id);
            assertTrue(waiting.path("locationPending").asBoolean());
            assertThrows(BusinessException.class, () -> service.retryLocation("PROJECT", id));
            verify(visionTasks).executeJob(task.capture());
            task.getValue().run();
            var retry = service.get("PROJECT", id);
            assertEquals("product-hotspots-v1", retry.at("/productReferences/previousProductHotspots/version").asText());
            assertEquals("product-hotspots-v2", retry.at("/productReferences/productHotspots/version").asText());
            verify(location, times(2)).locate(any(),any(),any(),anyLong(),eq("studio"),any());
            doAnswer(invocation -> RenderProductHotspotService.unavailable(invocation.getArgument(0), "TOKEN_LIMIT"))
                .when(location).locate(any(),any(),any(),anyLong(),eq("studio"),any());
            service.retryLocation("PROJECT", id);
            verify(visionTasks, times(2)).executeJob(task.capture());
            task.getValue().run();
            var failure = service.get("PROJECT", id);
            assertEquals("TOKEN_LIMIT", failure.path("locationError").asText());
            assertEquals("TOKEN_LIMIT", failure.at("/productReferences/failedLocation/reason").asText());
            assertEquals(retry.at("/productReferences/productHotspots"), failure.at("/productReferences/productHotspots"));
            verifyNoInteractions(productAudit);
            var historical = (ObjectNode)json.readTree(records.get(id).getSnapshotJson());
            var references = (ObjectNode)historical.path("renderProductReferences");
            references.remove(List.of("productHotspots", "previousProductHotspots", "failedLocation", "qualityAudit"));
            records.get(id).setSnapshotJson(historical.toString());
            clearInvocations(visionTasks);
            doAnswer(invocation -> new RenderProductHotspotService(properties).resolve(invocation.getArgument(0), audit))
                .when(location).locate(any(),any(),any(),anyLong(),eq("studio"),any());
            service.retryLocation("PROJECT", id);
            verify(visionTasks).executeJob(task.capture());
            var late = task.getValue();
            var expired = (ObjectNode)json.readTree(records.get(id).getSnapshotJson());
            ((ObjectNode)expired.at("/renderProductReferences/locationRun")).put("deadline", 0);
            records.get(id).setSnapshotJson(expired.toString());
            assertEquals("TIMEOUT", service.get("PROJECT",id).path("locationError").asText());
            service.retryLocation("PROJECT", id);
            late.run();
            assertTrue(service.get("PROJECT",id).path("locationPending").asBoolean());
            verify(visionTasks, times(2)).executeJob(task.capture());
            task.getValue().run();
            var noProjection = service.get("PROJECT",id);
            assertEquals("CANDIDATE", noProjection.at("/productReferences/productHotspots/items/0/status").asText());
            assertFalse(noProjection.path("auditPending").asBoolean());
            verifyNoInteractions(productAudit);
        }
        request.setSceneReference(new RenderPreviewRequest.SceneReference(scene.png(),scene.frame(),labels,List.of()));
        assertThrows(BusinessException.class, () -> service.create("PROJECT",request));
    }

    @Test void retryLocationRequiresEditBeforeLockingOrSubmitting() {
        doThrow(new BusinessException("只读")).when(access).requireFloorPermission("PROJECT", OfficeProjectPermission.EDIT);
        assertThrows(BusinessException.class, () -> service.retryLocation("PROJECT", "RPRE-1"));
        verify(mapper, never()).lock(anyString(),anyString());
        verifyNoInteractions(visionTasks, location);
    }

    static java.util.stream.Stream<org.junit.jupiter.params.provider.Arguments> keepFinishesCases() {
        return java.util.stream.IntStream.range(0, 32).mapToObj(mask -> org.junit.jupiter.params.provider.Arguments.of(
            (mask & 16) != 0, new RenderPreviewRequest.Decoration((mask & 8) == 0 ? "oak" : "slate",
                (mask & 4) != 0, (mask & 2) != 0, (mask & 1) != 0)));
    }

    @ParameterizedTest
    @org.junit.jupiter.params.provider.MethodSource("keepFinishesCases")
    void decoratedSingleAndThreeImageKeepOnlyExistingFinishes(boolean withProducts, RenderPreviewRequest.Decoration decor) {
        if (withProducts) {
            ((ObjectNode)objects.get(1)).put("productId", "SKU-1");
            sync();
            var product = json.createObjectNode().put("productId","SKU-1").put("referenceId","P1").put("name","办公桌");
            when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(selectedProduct(new byte[]{9,8,7},product));
        }
        var request = decorationRequest();
        request.setModel(MINI);
        request.setDecoration(decor);
        request.setInstructions("图1改布局，额外加椅子🌿");
        if (withProducts) {
            request.setPromptMode("CONCISE_V11");
            request.setReferenceMode("GUIDE_PRODUCT");
        }
        var base = RenderSceneReference.decode(request.getSceneReference()).png();
        when(miniMax.submit(any())).thenReturn(Result.generated("decor",base,null));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor.png");
        var created = service.create("PROJECT", request);
        var id = created.path("previewId").asText();
        scheduledTask(id).run();
        var input = submitted(miniMax, MINI);
        assertEquals(withProducts ? 3 : 1, input.references().size());
        String prompt = input.prompt();
        assertEquals(records.get(id).getPrompt(), prompt);
        assertTrue(prompt.contains(decor.theme().equals("oak") ? "底图主题为「暖木自然」" : "底图主题为「浅灰商务」"));
        assertTrue(prompt.contains("保留底图已有墙地材质"));
        assertFalse(prompt.contains("按指定主题重设") || prompt.contains("3500K") || prompt.contains("4000K") || prompt.contains("少量补充"));
        assertEquals(decor.plant() || decor.wallAccent() || decor.linearLights(), prompt.contains("底图缺失的项目不得补画"));
        assertEquals(withProducts, prompt.contains("商品外观以对应商品参考板为准"));
        assertDecoration(prompt, request, withProducts);
    }

    private static void assertDecoration(String prompt, RenderPreviewRequest request, boolean withProducts) {
        var decor = request.getDecoration();
        var allowed = new StringJoiner("、").setEmptyValue("无");
        var excluded = new StringJoiner("、").setEmptyValue("无");
        (decor.plant() ? allowed : excluded).add("绿植");
        (decor.wallAccent() ? allowed : excluded).add("墙饰");
        (decor.linearLights() ? allowed : excluded).add("线性灯");
        assertTrue(prompt.contains("勾选：" + allowed + "。未勾选：" + excluded + "。"));
        assertEquals(!decor.plant() && !decor.wallAccent() && !decor.linearLights(), prompt.contains("禁止新增任何软装"));
        assertTrue(prompt.contains("未勾选及清单外的软装不得新增") && prompt.contains("已有软装保持原位"));
        assertTrue(prompt.contains("冲突部分忽略") && prompt.contains("【用户补充偏好】\n" + request.getInstructions()));
        assertTrue(prompt.contains("保持原有剖视表达") && prompt.contains("不得自行增加剖切或透明效果"));
        assertFalse(prompt.contains("成图按实体") || prompt.contains("近侧短墙"));
        var sections = new ArrayList<>(List.of("任务", "输入图片职责", "不可变约束"));
        if (withProducts) sections.addAll(List.of("空间与布局事实", "家具实例与商品绑定"));
        sections.addAll(List.of("可编辑内容及优先级", "当前装修风格", "本次允许的软装", "用户补充偏好", "输出要求"));
        assertEquals(sections, prompt.lines().filter(line -> line.startsWith("【")).map(line -> line.substring(1, line.length()-1)).toList());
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
            .thenReturn(selectedProduct(board, productsManifest.get(0)));
        when(miniMax.submit(any())).thenReturn(Result.generated("decor-products-custom",base,null));
        when(files.savePngResult(anyString(),same(base))).thenReturn("/uploads/render-previews/decor-products-custom.png");
        var created=service.create("PROJECT",request);
        var id=created.path("previewId").asText();
        scheduledTask(id).run();
        created=service.get("PROJECT",id);
        assertEquals(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD"),created.path("productReferences").path("generationImages").findValuesAsText("role"));
        var guideLabels=created.path("productReferences").path("guideLabels");
        assertEquals(1,guideLabels.size());
        assertEquals("F1",guideLabels.get(0).path("referenceId").asText());
        assertEquals(300.0,guideLabels.get(0).path("x").asDouble(),0.001);
        assertEquals(240.0,guideLabels.get(0).path("y").asDouble(),0.001);

        var input=submitted(miniMax,request.getModel());
        var images=input.references();
        assertEquals(3,images.size());
        assertArrayEquals(base,images.getFirst());
        assertFalse(Arrays.equals(base,images.get(1)));
        assertArrayEquals(board,images.get(2));
        assertTrue(input.prompt().contains("图2与图1使用相同机位") && input.prompt().contains("图3为商品参考板"));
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
        verify(miniMax,never()).submit(any());
    }

    @Test void decorationRequiresASupportedModelAndFixedCameraCapture() {
        var request=decorationRequest();
        request.setModel("qwen-image-3.0");
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        request.setModel(NATIVE);
        request.setSceneReference(null);
        assertThrows(BusinessException.class,()->service.create("PROJECT",request));
        verifyNoInteractions(openAi,files);
        for (var model : List.of(gemini,provider)) {
            verify(model,never()).submit(any());
        }
        verifyNoInteractions(scheduler);
        verify(mapper,never()).insert(any());
    }

    private RenderPreviewRequest decorationRequest() {
        var request=request();
        request.setModel(NATIVE);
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
        verify(provider,never()).submit(any());

        var changed=request();changed.setStyle("工业风");
        assertThrows(BusinessException.class,()->service.create("PROJECT",changed));
        verify(provider,never()).submit(any());
    }

    @Test void legacyWhiteModelHashRetryRecoversWithoutReopeningScreenshotGeneration() throws Exception {
        byte[] screenshot=viewPng(800,600);
        var guided=guidedRequest(screenshot);
        var first=service.create("PROJECT",request());
        records.get(first.path("previewId").asText()).setContentHash(legacyHash(guided,screenshot,true));
        clearInvocations(provider);

        var recovered=service.create("PROJECT",guided);
        assertEquals(first.path("previewId"),recovered.path("previewId"));
        verify(provider,never()).submit(any());
        var fresh=guidedRequest(viewPng(800,600));fresh.setClientChangeId("CHANGE-NEW");
        assertThrows(BusinessException.class,()->service.create("PROJECT",fresh));
    }

    private String legacyHash(RenderPreviewRequest request,byte[] viewImage,boolean includeViewImage) throws Exception {
        Map<String,Object> content=new LinkedHashMap<>();content.put("snapshot",RenderPreviewScene.canonical(request.getExpectedSnapshot()));
        content.put("style",request.getStyle());content.put("view",request.getView());content.put("instructions",request.getInstructions());content.put("model",request.getModel());
        if(includeViewImage)content.put("viewImage",viewImage==null?"":VisionImagePreparer.sha256(viewImage));
        if(request.getConfirmationId()!=null)content.put("confirmationId",request.getConfirmationId());
        String canonical=json.writeValueAsString(RenderPreviewScene.canonical(json.valueToTree(content)));
        return VisionImagePreparer.sha256(canonical.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }

    @Test void formalRenderRequiresCurrentConfirmationAndKeepsExpiredResultsHistorical() {
        var request = request();
        request.setConfirmationId("PROP-A");
        when(confirmations.requireConfirmedScene("PROJECT", "ROOM", "PROP-A")).thenThrow(new BusinessException("方案已过期"));
        assertThrows(BusinessException.class, () -> service.create("PROJECT", request));
        verifyNoInteractions(provider);

        doReturn(request.getExpectedSnapshot()).when(confirmations).requireConfirmedScene("PROJECT", "ROOM", "PROP-A");
        var now = LocalDateTime.now();
        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A", 3, now, true));
        var job = service.create("PROJECT", request);
        assertEquals("CONFIRMED_SCHEME", job.path("purpose").asText());
        assertEquals("PROP-A", job.path("confirmationId").asText());
        assertFalse(job.path("stale").asBoolean());

        when(confirmations.latest("PROJECT")).thenReturn(new OfficeProposalConfirmationService.Status("PROP-A", 3, now, false));
        assertTrue(service.create("PROJECT", request).path("stale").asBoolean());
        verify(provider, times(1)).submit(any());
        request.setConfirmationId("PROP-B");
        assertThrows(BusinessException.class, () -> service.create("PROJECT", request));
        verify(provider, times(1)).submit(any());
    }
    @Test void sendsSelectedProductPhotosAndKeepsReferencesSeparateFromLayoutSnapshot() throws Exception {
        var furniture = (ObjectNode) objects.get(1);
        furniture.put("productId", "SKU-1");
        furniture.putObject("productSelection").putObject("product").put("id", "SKU-1").put("price", 980);
        sync();
        ArrayNode manifest=json.createArrayNode(); manifest.addObject().put("productId","SKU-1").put("referenceId","P1");
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(selectedProduct(new byte[]{9,8,7}, manifest.get(0)));
        var legacyRequest = request();
        var clientProduct = (ObjectNode) legacyRequest.getExpectedSnapshot().path("furniture").get(0).path("productSelection").path("product");
        clientProduct.put("price", 750);
        var result = service.create("PROJECT", legacyRequest);
        assertTrue(result.path("productImagesUsed").asBoolean());
        assertEquals("SKU-1",result.path("productReferences").path("items").get(0).path("productId").asText());
        assertEquals(request().getExpectedSnapshot(),result.path("snapshot"));
        assertFalse(result.path("stale").asBoolean());
        var input=submitted(provider,QWEN);
        assertEquals(3,input.references().size());
        assertArrayEquals(new byte[]{9,8,7},input.references().get(2));
        assertTrue(input.prompt().contains("图3第1个商品组") && input.prompt().contains("该商品组 → F1→P1"));
        String stored=records.values().iterator().next().getSnapshotJson();
        assertTrue(stored.contains("renderProductReferences"));
        assertTrue(stored.contains("guideUrl"));
        assertFalse(stored.contains("\"price\""));
    }
    @Test void missingSelectedProductPhotoStopsBeforeBilling() {
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenThrow(new BusinessException("所选商品图片缺失"));
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verify(provider).requireConfigured(); verify(provider,never()).submit(any()); verify(mapper,never()).insert(any());
    }
    @Test void rejectsOutdatedOrForgedSnapshotsAndUncalibratedGeometryBeforeCallingProvider() {
        var old=request(); old.setCanvasRevision(2); assertThrows(BusinessException.class,()->service.create("PROJECT",old));
        var forged=request(); ((ObjectNode)forged.getExpectedSnapshot().path("furniture").get(0)).put("w",800);
        assertThrows(BusinessException.class,()->service.create("PROJECT",forged));
        ((ObjectNode)objects.get(0)).put("reviewUnit","source"); sync();
        assertThrows(BusinessException.class,()->service.create("PROJECT",request())); verifyNoInteractions(provider);
    }
    @Test void legacyRouteIsCheckedBeforePollingAndCompletedSnapshotSurvivesModelRemoval() throws Exception {
        when(gemini.submit(any())).thenReturn(Result.accepted("legacy-job","legacy-request"));
        var created=service.create("PROJECT",request(NATIVE));
        String id=created.path("previewId").asText();
        var entry=records.get(id);
        var snapshot=(ObjectNode)json.readTree(entry.getSnapshotJson());
        var route=(ObjectNode)snapshot.at("/renderProductReferences/modelRoute");
        route.remove("format");
        route.put("protocol","openai");
        entry.setSnapshotJson(snapshot.toString());
        assertThrows(BusinessException.class,()->service.get("PROJECT",id));
        assertEquals("PENDING",entry.getStatus());
        verify(gemini,never()).poll(anyString());
        route.put("protocol","ttapi");
        entry.setSnapshotJson(snapshot.toString());
        String url=GEMINI_BASE+"/legacy.png";
        when(gemini.poll("legacy-job")).thenReturn(Result.polled("SUCCEEDED",null,url));
        when(gemini.download(files,id,url)).thenReturn("/uploads/render-previews/legacy.png");
        assertEquals("SUCCEEDED",service.get("PROJECT",id).path("status").asText());
        String saved=entry.getSnapshotJson();
        var emptyRegistry=new RenderImageModelRegistry(new RenderProperties(),List.of());
        var history=newService(new RenderImageModelResolver(emptyRegistry));
        var result=history.get("PROJECT",id);
        assertEquals("/uploads/render-previews/legacy.png",result.path("imageUrl").asText());
        assertEquals(NATIVE,result.at("/modelOption/id").asText());
        assertEquals(saved,entry.getSnapshotJson());
        verify(gemini).submit(any());
        verify(gemini).poll("legacy-job");
    }

    @Test void historicalPendingAndRunningSnapshotsWithoutProductReferencesContinuePolling() throws Exception {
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
        verify(files,times(2)).download(anyString(),anyString(),any());
        verify(productAudit,never()).audit(any(),any(),anyList(),any(),any(),any(),anyBoolean());
        verify(geometryAudit,never()).audit(any(),any(),any(),any());
    }

    @Test void oldAsyncResultsStayBoundToTheirSnapshotWhenCurrentRoomChanges() throws Exception {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        ((ObjectNode)objects.get(1)).put("x",-5100); canvas.setRevision(4); sync();
        var done=service.get("PROJECT",id);
        assertEquals("SUCCEEDED",done.path("status").asText()); assertTrue(done.path("stale").asBoolean());
        assertEquals(-5500,done.path("snapshot").path("furniture").get(0).path("x").asInt());
        assertEquals(-5100,objects.get(1).path("x").asInt()); verify(files).download(eq(id),anyString(),any());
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
        when(provider.poll(anyString())).thenThrow(new BusinessException("暂时失败"));
        assertThrows(BusinessException.class,()->service.get("PROJECT",id));
        assertEquals("PENDING",records.get(id).getStatus()); verify(provider,times(1)).submit(any());
    }
    @Test void providerSubmissionFailureIsPersistedAndDoesNotFallBackToDemo() {
        when(provider.submit(any())).thenThrow(new BusinessException("模型权限不足"));
        var failed=service.create("PROJECT",request());
        assertEquals("FAILED",failed.path("status").asText()); assertEquals("模型权限不足",failed.path("errorMessage").asText());
        assertTrue(failed.path("imageUrl").isNull());
        service.create("PROJECT",request()); verify(provider,times(1)).submit(any());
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
        String prompt=RenderPromptCompilerTest.compileScene(scene, RenderPromptMode.TECHNICAL,"ISOMETRIC","");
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
        ((ObjectNode)objects.get(1)).put("productId","SKU-1");
        sync();
        var product = json.createObjectNode().put("referenceId","P1").put("productId","SKU-1").put("agentStatus","CACHE_HIT");
        product.put("usedImageCount", 1);
        product.putObject("visualProfile").put("appearancePrompt","商品视觉描述");
        var board = new RenderProductReferences.ProductBoard(new byte[]{1}, List.of(product));
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenReturn(new RenderProductReferences.Prepared(List.of(board),understanding));
        var result=service.create("PROJECT",request());
        assertEquals("PARTIAL",result.path("agentStatus").asText());
        assertEquals("qwen3-vl-max",result.path("productUnderstanding").path("agentModel").asText());
        assertEquals("PARTIAL",result.path("productReferences").path("productUnderstanding").path("status").asText());
        var prompt=submitted(provider,QWEN).prompt();
        assertTrue(prompt.contains("商品视觉描述") && prompt.contains("始终遵守程序给定的空间轮廓"));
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
        var input=submitted(provider,QWEN);
        assertTrue(input.prompt().contains("位于空间左侧后侧的办公桌"));
        List<byte[]> actual=input.references();assertEquals(2,actual.size());assertArrayEquals(clean.image(),actual.get(0));assertArrayEquals(plan.image(),actual.get(1));
        assertFalse(Arrays.equals(clean.image(),labelled.image()));assertEquals(1,labelled.labels().size());assertTrue(clean.labels().isEmpty());
    }
    @Test void conciseNoPlanExperimentIsPersistedWithoutLosingAuditPlanOrIdempotencyIsolation() {
        var experiment=request();experiment.setPromptMode("CONCISE_V11");experiment.setReferenceMode("GUIDE_PRODUCT");experiment.setSeed(1101L);experiment.setSampleIndex(1);
        var result=service.create("PROJECT",experiment);assertEquals("C",result.path("generationExperiment").path("sampleGroup").asText());
        assertEquals("selected-products-multiview-v11-prompt-ab",result.path("productReferences").path("version").asText());assertFalse(result.path("planGuideUrl").asText().isBlank());
        assertEquals(1,result.path("productReferences").path("generationImages").size());assertEquals("CLEAN_GUIDE",result.path("productReferences").path("generationImages").get(0).path("role").asText());
        var input=submitted(provider,QWEN);
        assertTrue(!input.prompt().contains("SPATIAL_CONTROL_V1")&&input.prompt().contains("场景严格保持1件家具"));
        assertNoProductBoard(input.prompt());
        assertEquals("3258fb9197ebeeac5336ae281682caf0a1842936d1cf3b98d7c7cddf00c32708",records.get(result.path("previewId").asText()).getContentHash());
        assertBaseline("d5a676df9d4beb79c9944152cfb3012bf59ed4a91269727f9ae5e85052a9d627", input.prompt());
        assertEquals(1,input.references().size());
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
        doThrow(new BusinessException("生图配置无效")).when(provider).requireConfigured();
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verifyNoInteractions(products);verify(provider,never()).submit(any());verify(mapper,never()).insert(any());
    }

    @Test void productUnderstandingRechecksRevisionBeforeReservationAndBilling() {
        when(products.prepare(any(),any(RenderFurnitureBindings.Prepared.class))).thenAnswer(call->{
            canvas.setRevision(4);
            return RenderProductReferences.Prepared.empty();
        });
        assertThrows(BusinessException.class,()->service.create("PROJECT",request()));
        verify(provider).requireConfigured();verify(provider,never()).submit(any());verify(mapper,never()).insert(any());
    }

    @Test void reservedSubmissionWithoutProviderTaskIsNotFailedOrSubmittedAgain() {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        RenderPreview reserved=records.get(id);reserved.setStatus("SUBMITTING");reserved.setProviderTaskId(null);
        var recovered=service.get("PROJECT",id);
        assertEquals("SUBMITTING",recovered.path("status").asText());
        verify(provider,never()).poll(anyString());verify(provider,times(1)).submit(any());
    }

    @Test void expiredReservedSubmissionFailsUnknownWithoutRetryingBilling() {
        String id=service.create("PROJECT",request()).path("previewId").asText();
        RenderPreview reserved=records.get(id);reserved.setStatus("SUBMITTING");reserved.setProviderTaskId(null);
        reserved.setUpdatedAt(LocalDateTime.now().minusMinutes(11));
        var recovered=service.get("PROJECT",id);
        assertEquals("FAILED",recovered.path("status").asText());
        assertEquals("提交结果未知，请核对百炼请求记录后重试",recovered.path("errorMessage").asText());
        assertTrue(recovered.path("generationTiming").path("failedAt").asLong()>0);
        verify(provider,never()).poll(anyString());verify(provider,times(1)).submit(any());
        var retry=service.create("PROJECT",request());
        assertEquals(id,retry.path("previewId").asText());assertEquals("FAILED",retry.path("status").asText());
        verify(provider,times(1)).submit(any());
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
        doAnswer(call->{assertFalse(inTransaction[0],"生图提交不能持有数据库事务锁");return Result.accepted("task-1","req-1");})
            .when(provider).submit(any());
        String id=service.create("PROJECT",request()).path("previewId").asText();
        doAnswer(call->{assertFalse(inTransaction[0],"轮询不能持有预览行锁");return Result.polled("SUCCEEDED",null,"https://example.com/result.png");})
            .when(provider).poll(anyString());
        doAnswer(call->{assertFalse(inTransaction[0],"图片下载不能持有预览行锁");return "/uploads/render-previews/result.png";})
            .when(files).download(anyString(),anyString(),any());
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
