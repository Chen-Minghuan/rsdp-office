package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.service.*;
import com.rsdp.officeproduct.importer.service.prompt.PromptResources;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.RejectedExecutionException;

@Service
@RequiredArgsConstructor
@Slf4j
public class RenderPreviewService {
    private static final String DECOR_PROMPT = PromptResources.load("prompts/render/decor-single-image.txt").strip();
    private final OfficeService office;
    private final RenderProductReferences productReferences;
    private final RenderProductAuditService productAudit;
    private final RenderGeometryAuditService geometryAudit;
    private final RenderInstanceAuditService instanceAudit;
    private final RenderLayoutContext layoutContext;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final RenderPreviewMapper previews;
    private final QwenImageClient provider;
    private final MiniMaxImageClient miniMax;
    private final TtapiImageClient ttapi;
    private final RenderPreviewFiles files;
    private final RenderProperties properties;
    private final ObjectMapper json;
    private final OfficeProposalConfirmationService confirmations;
    private final OfficeProjectAccessService access;
    private final TransactionOperations transactions;
    private final Set<String> reviewingInstances=java.util.concurrent.ConcurrentHashMap.newKeySet();
    /** Leaves margin beyond the five-minute HTTP read timeout without retaining crashed submissions for 23 hours. */
    private static final java.time.Duration SUBMISSION_LEASE=java.time.Duration.ofMinutes(10);
    private static final java.time.Duration MINIMAX_SUBMISSION_LEASE=java.time.Duration.ofMinutes(12);

    public record ModelOptions(String defaultModel,List<String> models) {}

    public ModelOptions modelOptions() {
        String configured=properties.getModel();
        var models=new ArrayList<String>(3);
        if(provider.available())models.add(QwenImageClient.supportsModel(configured)?configured:"qwen-image-3.0");
        if(miniMax.available())models.add(MiniMaxImageClient.supportsModel(configured)?configured:"MiniMax-H3-Image");
        if(ttapi.available())models.add(TtapiImageClient.MODEL);
        String defaultModel=models.contains(configured)?configured:models.isEmpty()?null:models.getFirst();
        return new ModelOptions(defaultModel,List.copyOf(models));
    }

    public ObjectNode create(String projectId, RenderPreviewRequest request) {
        project(projectId);
        access.requireFloorAccess(projectId);
        validateRequest(request);
        String model=request.getModel()==null?properties.getModel():request.getModel();
        boolean useMiniMax=MiniMaxImageClient.supportsModel(model);
        boolean useTtapi=TtapiImageClient.MODEL.equals(model);
        boolean useFixedScene=useMiniMax||useTtapi;
        boolean preserve=request.isPreserveLayout();
        if(!useFixedScene&&!QwenImageClient.supportsModel(model))throw new BusinessException("不支持所选效果图模型，请刷新后重新选择");
        var options=RenderGenerationOptions.from(request.getPromptMode(),request.getReferenceMode(),request.getPromptExtend(),request.getSeed(),request.getSampleIndex());
        if(preserve && (useFixedScene || !RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView())
            || request.getSceneReference()==null || request.getDecoration()!=null || !options.includePlan())) {
            throw new BusinessException("Qwen 保留排版需要固定机位白模和实例平面图");
        }
        if(request.getDecoration()!=null) validateDecoration(request,useFixedScene);
        if(request.getSceneReference()!=null && request.getSceneReference().labelPoints()!=null) {
            if(request.getDecoration()==null || preserve || !options.concise() || options.includePlan()) {
                throw new BusinessException("自定义视角标签定位仅支持装修底图＋已选商品生成方式");
            }
            RenderSceneReference.requireValidLabelPointValues(request.getSceneReference().labelPoints());
        }
        if(request.getSceneReference()!=null && !preserve && (!useFixedScene || !RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView())
            || request.getPromptMode()!=null&&!options.concise()))throw new BusinessException("当前生成方式不支持固定机位白模参考");
        var capture=RenderSceneReference.decode(request.getSceneReference());
        long requestStartedAt=System.currentTimeMillis();
        JsonNode expected=RenderPreviewScene.canonical(request.getExpectedSnapshot());
        Map<String,Object> content=new LinkedHashMap<>();content.put("snapshot",expected);content.put("style",request.getStyle());content.put("view",request.getView());content.put("instructions",request.getInstructions());content.put("model",model);
        if(capture!=null)content.put("sceneReference",Map.of("sha256",capture.imageHash(),"frame",request.getSceneReference().frame()));
        if(capture!=null && request.getSceneReference().labelPoints()!=null)content.put("sceneLabelPoints",request.getSceneReference().labelPoints());
        if(preserve)content.put("preserveLayout",true);
        if(request.getDecoration()!=null)content.put("decoration",request.getDecoration());
        if(options.explicit())content.put("generation",options.manifest());
        if(request.getConfirmationId()!=null)content.put("confirmationId",request.getConfirmationId());
        String currentHash=contentHash(content);

        SceneSelection selection=inTransaction(()->{
            workspaceLocks.lockWorkspace(projectId);
            RenderPreview previous=previews.byChange(projectId,request.getClientChangeId());
            if(previous!=null) {
                requireSameRequest(previous,request,content);
                return new SceneSelection(null,null,null,previous);
            }
            validateGenerationRequest(request);
            return currentScene(projectId,request);
        });
        if(selection.previous()!=null)return response(selection.previous());

        // Configuration is local and cheap. Check it before any product-understanding VL call.
        if(useMiniMax) {
            miniMax.requireConfigured();
            if(!options.promptExtend()||options.seed()!=null) throw new BusinessException("MiniMax H3 始终增强提示词，且不支持设置随机种子。请用普通生成入口");
        } else if(useTtapi) {
            ttapi.requireConfigured();
            if(Boolean.TRUE.equals(request.getPromptExtend())||options.seed()!=null) throw new BusinessException("gemini-nano-banana-3 不支持 Direct 改写或固定种子，请使用普通生成入口");
        } else provider.requireConfigured(model);
        var effectiveOptions=options;
        if(preserve) {
            effectiveOptions=new RenderGenerationOptions(RenderGenerationOptions.PromptMode.CONCISE_V11,
                RenderGenerationOptions.ReferenceMode.GUIDE_PLAN_PRODUCT,Boolean.TRUE.equals(request.getPromptExtend()),options.seed(),options.sampleIndex());
        } else if(useFixedScene) {
            var promptMode=request.getPromptMode()==null?RenderGenerationOptions.PromptMode.CONCISE_V11:options.promptMode();
            effectiveOptions=new RenderGenerationOptions(promptMode,options.referenceMode(),useMiniMax,null,options.sampleIndex());
        }
        PreparedSubmission prepared=prepareSubmission(projectId,request,selection,effectiveOptions,requestStartedAt,model,capture);
        prepared.entry().setContentHash(currentHash);
        Reservation reservation=inTransaction(()->{
            workspaceLocks.lockWorkspace(projectId);
            RenderPreview previous=previews.byChange(projectId,request.getClientChangeId());
            if(previous!=null) {
                requireSameRequest(previous,request,content);
                return new Reservation(previous,false);
            }
            // Product understanding can be slow. Recheck the design after the remote work and before reserving submission.
            currentScene(projectId,request);
            previews.insert(prepared.entry());
            return new Reservation(prepared.entry(),true);
        });
        if(!reservation.created())return response(reservation.entry());

        RenderPreview entry=reservation.entry();
        if(useMiniMax)return startMiniMax(entry,prepared.referenceImages());
        if(useTtapi&&ttapi.openAiMode())return startTtapiOpenAi(entry,prepared.referenceImages());
        try {
            if(useTtapi) {
                var submission=ttapi.submit(prepared.referenceImages(),entry.getPrompt());
                entry.setProviderTaskId(submission.jobId());entry.setProviderRequestId(submission.requestId());
            } else {
                JsonNode result=provider.submit(model,prepared.referenceImages(),entry.getPrompt(),effectiveOptions);
                String taskId=result.path("output").path("task_id").asText();
                if(!taskId.matches("[A-Za-z0-9_-]{1,128}"))throw new BusinessException("生图服务没有返回有效任务，请核对百炼请求记录后重试");
                entry.setProviderTaskId(taskId);entry.setProviderRequestId(result.path("request_id").asText());
            }
            entry.setStatus("PENDING");updateTiming(entry,timing->timing.put("submittedAt",System.currentTimeMillis()));
        } catch(BusinessException e) {
            failSubmission(entry,e.getMessage());
        }
        return response(saveSubmission(entry));
    }

    private ObjectNode startMiniMax(RenderPreview entry,List<byte[]> images) {
        // Return the reserved record without waiting for the synchronous MiniMax API.
        ObjectNode reserved=response(entry);
        try {
            miniMax.execute(()->{
                try { generateWithMiniMax(entry,images); }
                catch(RuntimeException error) {
                    log.warn("Could not finalize MiniMax render {} ({})",entry.getPreviewId(),error.getClass().getSimpleName());
                }
            });
            return reserved;
        } catch(RejectedExecutionException busy) {
            failSubmission(entry,"MiniMax 生成任务较多，请稍后重新生成");
            return response(saveSubmission(entry));
        }
    }

    private void generateWithMiniMax(RenderPreview entry,List<byte[]> images) {
        try {
            updateTiming(entry,timing->timing.put("submittedAt",System.currentTimeMillis()));
            var result=miniMax.generate(entry.getModel(),images,entry.getPrompt());
            entry.setProviderRequestId(result.requestId());
            updateTiming(entry,timing->timing.put("providerCompletedAt",System.currentTimeMillis()));
            entry.setImageUrl(files.savePngResult(entry.getPreviewId(),result.png()));
            entry.setStatus("SUCCEEDED");
            updateTiming(entry,timing->timing.put("readyAt",System.currentTimeMillis()));
        } catch(BusinessException error) {
            failSubmission(entry,error.getMessage());
        } catch(RuntimeException error) {
            log.warn("MiniMax render {} failed ({})",entry.getPreviewId(),error.getClass().getSimpleName());
            failSubmission(entry,"MiniMax 效果图处理失败，请核对平台记录后重试");
        }
        RenderPreview saved=saveSubmission(entry);
        if("SUCCEEDED".equals(saved.getStatus()))auditResult(saved);
    }

    private ObjectNode startTtapiOpenAi(RenderPreview entry,List<byte[]> images) {
        // Return the reserved record without waiting for the synchronous OpenAI-compatible API.
        ObjectNode reserved=response(entry);
        try {
            ttapi.execute(()->{
                try { generateWithTtapiOpenAi(entry,images); }
                catch(RuntimeException error) {
                    log.warn("Could not finalize banana render {} ({})",entry.getPreviewId(),error.getClass().getSimpleName());
                }
            });
            return reserved;
        } catch(RejectedExecutionException busy) {
            failSubmission(entry,"gemini-nano-banana-3 生成任务较多，请稍后重新生成");
            return response(saveSubmission(entry));
        }
    }

    private void generateWithTtapiOpenAi(RenderPreview entry,List<byte[]> images) {
        try {
            updateTiming(entry,timing->timing.put("submittedAt",System.currentTimeMillis()));
            var result=ttapi.generateOpenAi(images,entry.getPrompt());
            entry.setProviderRequestId(result.requestId());
            updateTiming(entry,timing->timing.put("providerCompletedAt",System.currentTimeMillis()));
            entry.setImageUrl(result.png()!=null?files.savePngResult(entry.getPreviewId(),result.png())
                :files.downloadTtapi(entry.getPreviewId(),result.imageUrl()));
            entry.setStatus("SUCCEEDED");
            updateTiming(entry,timing->timing.put("readyAt",System.currentTimeMillis()));
        } catch(BusinessException error) {
            failSubmission(entry,error.getMessage());
        } catch(RuntimeException error) {
            log.warn("Banana render {} failed ({})",entry.getPreviewId(),error.getClass().getSimpleName());
            failSubmission(entry,"gemini-nano-banana-3 效果图处理失败，请核对网关记录后重试");
        }
        RenderPreview saved=saveSubmission(entry);
        if("SUCCEEDED".equals(saved.getStatus()))auditResult(saved);
    }

    private void failSubmission(RenderPreview entry,String message) {
        entry.setStatus("FAILED");entry.setErrorMessage(message);
        updateTiming(entry,timing->timing.put("failedAt",System.currentTimeMillis()));
    }

    private RenderPreview saveSubmission(RenderPreview entry) {
        entry.setUpdatedAt(LocalDateTime.now());
        return inTransaction(()->{
            RenderPreview current=previews.lock(entry.getProjectId(),entry.getPreviewId());
            if(current==null)throw new BusinessException("效果预览任务在提交前被移除");
            copySubmissionState(entry,current);previews.update(current);return current;
        });
    }

    private SceneSelection currentScene(String projectId,RenderPreviewRequest request) {
        var canvas=office.getCanvas(projectId);
        if(canvas==null||!Objects.equals(canvas.getRevision(),request.getCanvasRevision()))throw new BusinessException("排版版本已变化，请保存当前布局后重新生成");
        JsonNode expected=RenderPreviewScene.canonical(request.getExpectedSnapshot());
        RenderPreviewScene.removeProductPrices(expected);
        JsonNode objects=json.valueToTree(canvas.getObjects());
        JsonNode scene=RenderPreviewScene.snapshot(objects,request.getZoneId());
        if(!scene.equals(expected))throw new BusinessException("当前保存的空间或家具已变化，请重新读取后生成");
        if(request.getConfirmationId()!=null) {
            scene=confirmations.requireRenderScene(projectId,request.getZoneId(),request.getConfirmationId());
            if(!scene.equals(expected))throw new BusinessException("当前房间与已确认方案不一致，请重新确认");
        }
        RenderPreviewScene.validate(scene);
        var decorationRegions=request.getDecoration()==null ? null : RenderPreviewScene.decorationRegions(objects,request.getZoneId());
        return new SceneSelection(scene,canvas.getRevision(),decorationRegions,null);
    }

    private PreparedSubmission prepareSubmission(String projectId,RenderPreviewRequest request,SceneSelection selection,
                                                  RenderGenerationOptions options,long requestStartedAt,String model,RenderSceneReference capture) {
        boolean useMiniMax=MiniMaxImageClient.supportsModel(model);
        boolean useTtapi=TtapiImageClient.MODEL.equals(model);
        boolean preserve=request.isPreserveLayout();
        boolean sceneReference=preserve||(useMiniMax||useTtapi)&&options.concise();
        JsonNode scene=selection.scene();
        var bindings=RenderFurnitureBindings.from(scene);
        var spatial=RenderSpatialControl.prepare(scene,bindings,capture==null?null:capture.frame());
        if(capture!=null)capture.requireFrameFor(spatial);
        if(capture!=null && request.getSceneReference().labelPoints()!=null)capture.requireLabelPointsFor(spatial);
        RenderPreview entry=new RenderPreview();
        entry.setPreviewId("RPRE-"+UUID.randomUUID());entry.setProjectId(projectId);entry.setZoneId(request.getZoneId());
        if(request.getConfirmationId()!=null) { entry.setPurpose("CONFIRMED_SCHEME");entry.setConfirmationId(request.getConfirmationId()); }
        entry.setZoneName(scene.path("zone").path("name").asText("未命名空间"));entry.setCanvasRevision(selection.canvasRevision());
        entry.setClientChangeId(request.getClientChangeId());entry.setSnapshotJson(encode(scene));
        entry.setStyle(request.getStyle());entry.setView(request.getView());entry.setInstructions(request.getInstructions());
        entry.setModel(model);entry.setProviderBaseUrl(useTtapi?ttapi.base():useMiniMax?miniMax.base():provider.base());entry.setStatus("SUBMITTING");
        entry.setCreatedAt(LocalDateTime.now());entry.setUpdatedAt(entry.getCreatedAt());
        boolean decorated=request.getDecoration()!=null;
        if(decorated && request.getReferenceMode()==null) return prepareDecoration(entry,selection,request,capture,requestStartedAt);
        var physicalContext=layoutContext.prepare(projectId,scene);
        var products=productReferences.prepare(scene,bindings);
        if(decorated && products.images().isEmpty()) throw new BusinessException("请先绑定至少一款有参考图的商品，或选择单图软装预览");
        entry.setPrompt(RenderPromptCompiler.compile(scene,entry.getStyle(),entry.getInstructions(),bindings,physicalContext,products,spatial,options,entry.getView(),sceneReference,decorated,preserve));
        if(preserve) {
            entry.setPrompt("以图1为固定机位的轴测渲染底稿。每张桌子都必须保留自己的完整桌面及各自的桌腿或支撑柜。相接桌面之间留可见细分缝，原排版净距保持不变。不能把相邻桌面连成一张长板，不能只画桌柜而省略桌面或桌腿。软装不得遮盖桌面分缝或支撑结构。\n"+entry.getPrompt());
        }
        var planGuide=RenderPlanGuide.render(spatial,sceneReference,sceneReference);
        entry.setReferenceUrl(files.reference(entry.getPreviewId()+"-plan",planGuide.image()));
        var referenceImages=new ArrayList<byte[]>();
        ObjectNode storedScene=scene.deepCopy();ObjectNode references=storedScene.putObject("renderProductReferences");
        references.put("sourceType",decorated?"decoratedThreeScene":capture==null?"spaceGuide":"sharedThreeScene");
        references.put("bindingVersion","furniture-product-v2");references.put("submissionState","SUBMITTING");
        if(preserve)references.put("preserveLayout",true);
        if(decorated) recordDecoration(references,selection,request);
        references.set("furnitureBindings",bindings.manifest());
        byte[] generationGuide=capture==null?RenderSceneGuide.render(spatial,false,sceneReference).image():capture.png();
        RenderSceneGuide.RenderedGuide bindingGuide;
        if(capture==null)bindingGuide=RenderSceneGuide.render(spatial,true,sceneReference);
        else if(request.getSceneReference().labelPoints()!=null)bindingGuide=RenderSceneGuide.annotate(capture,spatial,request.getSceneReference().labelPoints());
        else bindingGuide=RenderSceneGuide.annotate(capture,spatial);
        String guideUrl=files.reference(entry.getPreviewId()+"-space-guide",generationGuide);
        String bindingGuideUrl=files.reference(entry.getPreviewId()+"-space-binding-guide",bindingGuide.image());
        referenceImages.add(generationGuide);references.put("guideUrl",guideUrl);references.put("bindingGuideUrl",bindingGuideUrl);
        byte[] instanceGuide=preserve?RenderPlanGuide.instanceGuide(bindingGuide.image(),planGuide.image()):null;
        if(preserve) referenceImages.add(instanceGuide);
        else if(decorated) referenceImages.add(bindingGuide.image());
        else if(options.includePlan()) referenceImages.add(planGuide.image());
        references.put("planGuideUrl",entry.getReferenceUrl());
        var sceneManifest=spatial.manifest();
        sceneManifest.put("sceneId",entry.getPreviewId());
        if(selection.canvasRevision()!=null)sceneManifest.put("layoutRevision",selection.canvasRevision());
        sceneManifest.putObject("renderPolicy").put("lockArchitecture",true).put("lockFurnitureLayout",true)
            .put("lockSelectedProducts",true).put("lockCamera",sceneReference||!RenderPreviewScene.AUTOMATIC_VIEW.equals(entry.getView()));
        references.set("spatialControl",sceneManifest);
        var guideLabels=references.putArray("guideLabels");
        for(var label:bindingGuide.labels())guideLabels.addObject().put("referenceId",label.referenceId()).put("furnitureId",label.furnitureId()).put("x",label.x()).put("y",label.y());
        referenceImages.addAll(products.images());references.set("layoutContext",physicalContext.facts());
        references.put("version",options.concise()||options.promptExtend()?RenderGenerationOptions.EXPERIMENT_VERSION:RenderProductReferences.VERSION);
        var generation=options.manifest();
        if(useMiniMax)generation.put("sampleGroup","H3").put("promptExtendMode","automatic");
        if(useTtapi)generation.put("sampleGroup","NB3").put("promptExtend",false).putNull("promptExtendMode");
        if(sceneReference)generation.put("promptVersion","visual-task-v2-instance-scene").put("planHasInstanceLabels",true);
        references.set("generationExperiment",generation);
        references.putObject("generationTiming").put("requestStartedAt",requestStartedAt).put("submitStartedAt",System.currentTimeMillis());
        references.set("items",products.manifest());references.set("productUnderstanding",products.understanding());
        var urls=references.putArray("sheetUrls");
        for(int i=0;i<products.images().size();i++)urls.add(files.reference(entry.getPreviewId()+"-products-"+(i+1),products.images().get(i)));
        var generationImages=references.putArray("generationImages");
        generationImages.addObject().put("role",decorated?"DECORATED_THREE_SCENE":capture==null?"CLEAN_GUIDE":"THREE_SCENE")
            .put("url",guideUrl).put("sha256",VisionImagePreparer.sha256(generationGuide));
        if(preserve) generationImages.addObject().put("role","INSTANCE_LAYOUT_GUIDE")
            .put("url",files.reference(entry.getPreviewId()+"-instance-guide",instanceGuide)).put("sha256",VisionImagePreparer.sha256(instanceGuide));
        else if(decorated) generationImages.addObject().put("role","FURNITURE_BINDING_GUIDE").put("url",bindingGuideUrl)
            .put("sha256",VisionImagePreparer.sha256(bindingGuide.image()));
        else if(options.includePlan())generationImages.addObject().put("role",sceneReference?"SEMANTIC_PLAN":"CLEAN_PLAN").put("url",entry.getReferenceUrl()).put("sha256",VisionImagePreparer.sha256(planGuide.image()));
        for(int i=0;i<products.images().size();i++)generationImages.addObject().put("role","PRODUCT_BOARD").put("url",urls.get(i).asText()).put("sha256",VisionImagePreparer.sha256(products.images().get(i)));
        entry.setSnapshotJson(encode(storedScene));
        return new PreparedSubmission(entry,referenceImages);
    }

    private PreparedSubmission prepareDecoration(RenderPreview entry, SceneSelection selection, RenderPreviewRequest request,
                                                 RenderSceneReference capture, long requestStartedAt) {
        JsonNode scene = selection.scene();
        String prompt = DECOR_PROMPT.formatted(scene.path("furniture").size());
        if(!entry.getInstructions().isBlank()) prompt += "\n仅在符合上述约束时采纳补充偏好：" + entry.getInstructions().strip();
        entry.setPrompt(prompt);
        String guideUrl = files.reference(entry.getPreviewId() + "-decor-guide",capture.png());
        ObjectNode storedScene = scene.deepCopy();
        ObjectNode references = storedScene.putObject("renderProductReferences");
        references.put("version","decor-single-image-v1").put("sourceType","decoratedThreeScene")
            .put("submissionState","SUBMITTING").put("guideUrl",guideUrl);
        recordDecoration(references,selection,request);
        references.putArray("items");
        references.putArray("sheetUrls");
        references.putArray("generationImages").addObject().put("role","DECORATED_THREE_SCENE")
            .put("url",guideUrl).put("sha256",capture.imageHash());
        references.putObject("generationTiming").put("requestStartedAt",requestStartedAt).put("submitStartedAt",System.currentTimeMillis());
        entry.setSnapshotJson(encode(storedScene));
        return new PreparedSubmission(entry,List.of(capture.png()));
    }

    private void recordDecoration(ObjectNode references, SceneSelection selection, RenderPreviewRequest request) {
        references.set("decoration",json.valueToTree(request.getDecoration()));
        references.set("decorationRegions",selection.decorationRegions());
        references.set("frame",json.valueToTree(request.getSceneReference().frame()));
    }

    private void copySubmissionState(RenderPreview source,RenderPreview target) {
        target.setStatus(source.getStatus());target.setErrorMessage(source.getErrorMessage());
        target.setImageUrl(source.getImageUrl());
        target.setProviderTaskId(source.getProviderTaskId());target.setProviderRequestId(source.getProviderRequestId());
        target.setSnapshotJson(source.getSnapshotJson());target.setUpdatedAt(source.getUpdatedAt());
    }

    public ObjectNode layoutSpacing(String projectId, String zoneId, String confirmationId) {
        project(projectId);
        id(zoneId, "空间 ID");
        if (confirmationId != null) id(confirmationId, "方案确认 ID");
        access.requireFloorAccess(projectId);
        var canvas = office.getCanvas(projectId);
        if (canvas == null) throw new BusinessException("请先保存当前空间排版");
        JsonNode scene = RenderPreviewScene.snapshot(json.valueToTree(canvas.getObjects()), zoneId);
        if (confirmationId != null) {
            var confirmed = confirmations.requireRenderScene(projectId, zoneId, confirmationId);
            if (!confirmed.equals(scene)) throw new BusinessException("当前房间与已确认方案不一致，请重新确认");
            scene = confirmed;
        }
        RenderPreviewScene.validate(scene);
        var spatial = RenderSpatialControl.prepare(scene, RenderFurnitureBindings.from(scene));
        ObjectNode result = json.createObjectNode();
        result.set("snapshot", scene);
        result.set("spacing", spatial.manifest().get("furnitureSpacing"));
        return result;
    }

    public List<ObjectNode> list(String projectId,String zoneId) {
        project(projectId); id(zoneId,"空间 ID");
        access.requireFloorAccess(projectId);
        var entries = previews.list(projectId,zoneId);
        String confirmed = entries.stream().anyMatch(entry -> entry.getConfirmationId() != null) ? currentConfirmation(projectId) : null;
        return entries.stream().map(entry -> response(entry, confirmed)).toList();
    }

    public ObjectNode get(String projectId,String previewId) {
        project(projectId);id(previewId,"预览 ID");access.requireFloorAccess(projectId);
        // Admin audits expose the saved status without starting a provider poll or updating the job.
        if (access.isSystemAdminView()) {
            RenderPreview entry = previews.findByFloorAndId(projectId, previewId);
            if (entry == null) throw new BusinessException("效果预览不存在或不属于当前项目");
            return response(entry);
        }
        PollStart start=inTransaction(()->beginPoll(projectId,previewId));
        RenderPreview entry=start.entry();
        if(!start.poll())return response(entry);

        boolean useTtapi=TtapiImageClient.MODEL.equals(entry.getModel());
        String platform=useTtapi?"TTAPI":"百炼";
        PolledRender result;
        try { result=pollProvider(entry,useTtapi); }
        catch(BusinessException e) { restorePoll(projectId,previewId,start.previousStatus());throw e; }
        String status=result.status();
        try {
            switch(status) {
                case "PENDING","RUNNING" -> { entry.setStatus(status);updateTiming(entry,timing->{timing.put("lastPolledAt",System.currentTimeMillis());if("RUNNING".equals(status)&&!timing.has("firstRunningAt"))timing.put("firstRunningAt",System.currentTimeMillis());}); }
                case "SUCCEEDED" -> {
                    updateTiming(entry,timing->timing.put("providerCompletedAt",System.currentTimeMillis()));
                    String image=result.imageUrl();
                    if(image==null||image.isBlank()) { failSubmission(entry,"生图任务已结束，但没有返回图片，请核对"+platform+"请求记录"); }
                    else {
                        // Download outside the row lock. The successful image is committed before any VL audit starts.
                        entry.setImageUrl(useTtapi?files.downloadTtapi(entry.getPreviewId(),image):files.download(entry.getPreviewId(),image));
                        entry.setStatus("SUCCEEDED");entry.setErrorMessage(null);
                        updateTiming(entry,timing->timing.put("readyAt",System.currentTimeMillis()));
                    }
                }
                case "FAILED","CANCELED","UNKNOWN" -> failSubmission(entry,"UNKNOWN".equals(status)?platform+"任务不存在或已过期，请核对任务记录后重新生成":"生图任务失败或被取消，请检查"+platform+"任务详情、内容要求及额度后重试");
                default -> throw new BusinessException("暂时无法读取生图任务状态，请稍后查询");
            }
        } catch(BusinessException e) { restorePoll(projectId,previewId,start.previousStatus());throw e; }
        if(result.requestId()!=null)entry.setProviderRequestId(result.requestId());
        entry.setUpdatedAt(LocalDateTime.now());
        RenderPreview finished=inTransaction(()->{
            RenderPreview current=previews.lock(projectId,previewId);
            if(current==null)throw new BusinessException("效果预览不存在或不属于当前项目");
            current.setStatus(entry.getStatus());current.setImageUrl(entry.getImageUrl());current.setErrorMessage(entry.getErrorMessage());
            current.setProviderRequestId(entry.getProviderRequestId());current.setSnapshotJson(entry.getSnapshotJson());current.setUpdatedAt(entry.getUpdatedAt());
            previews.update(current);return current;
        });
        if("SUCCEEDED".equals(finished.getStatus()))auditResult(finished);
        return response(finished);
    }

    private PolledRender pollProvider(RenderPreview entry,boolean useTtapi) {
        if(useTtapi) {
            var result=ttapi.poll(entry.getProviderTaskId());
            return new PolledRender(result.status(),result.imageUrl(),null);
        }
        JsonNode result=provider.poll(entry.getProviderTaskId(),entry.getProviderBaseUrl());
        JsonNode output=result.path("output");
        String status=output.path("task_status").asText();
        String requestId=result.path("request_id").asText(null);
        if("SUCCEEDED".equals(status)) {
            for(JsonNode choice:output.path("choices"))for(JsonNode part:choice.path("message").path("content")) {
                if(part.hasNonNull("image"))return new PolledRender(status,part.path("image").asText(),requestId);
            }
        }
        return new PolledRender(status,null,requestId);
    }

    private record PolledRender(String status,String imageUrl,String requestId) {}

    private PollStart beginPoll(String projectId,String previewId) {
        RenderPreview entry=previews.lock(projectId,previewId);
        if(entry==null)throw new BusinessException("效果预览不存在或不属于当前项目");
        String status=entry.getStatus();
        if(!List.of("SUBMITTING","PENDING","RUNNING","POLLING").contains(status))return new PollStart(entry,false,null);
        if("POLLING".equals(status)&&entry.getUpdatedAt()!=null&&entry.getUpdatedAt().isAfter(LocalDateTime.now().minusMinutes(2)))return new PollStart(entry,false,null);
        if(entry.getCreatedAt().isBefore(LocalDateTime.now().minusHours(23))) {
            entry.setStatus("FAILED");entry.setErrorMessage("任务已超过可查询时限，请重新生成");updateTiming(entry,timing->timing.put("failedAt",System.currentTimeMillis()));
        } else if("SUBMITTING".equals(status)&&submissionReserved(entry)&&submissionLeaseActive(entry)) {
            return new PollStart(entry,false,null);
        } else if(entry.getProviderTaskId()==null) {
            String platform=TtapiImageClient.MODEL.equals(entry.getModel())?(ttapi.openAiMode()?TtapiImageClient.MODEL:"TTAPI"):MiniMaxImageClient.supportsModel(entry.getModel())?"MiniMax":"百炼";
            failSubmission(entry,"提交结果未知，请核对"+platform+"请求记录后重试");
        } else {
            String previousStatus="POLLING".equals(status)?"RUNNING":status;
            entry.setStatus("POLLING");updateTiming(entry,timing->timing.put("lastPollStartedAt",System.currentTimeMillis()));
            entry.setUpdatedAt(LocalDateTime.now());previews.update(entry);
            return new PollStart(entry,true,previousStatus);
        }
        entry.setUpdatedAt(LocalDateTime.now());previews.update(entry);return new PollStart(entry,false,null);
    }

    private boolean submissionLeaseActive(RenderPreview entry) {
        LocalDateTime reservedAt=entry.getUpdatedAt()!=null?entry.getUpdatedAt():entry.getCreatedAt();
        var lease=MiniMaxImageClient.supportsModel(entry.getModel())?MINIMAX_SUBMISSION_LEASE:SUBMISSION_LEASE;
        return reservedAt!=null&&reservedAt.isAfter(LocalDateTime.now().minus(lease));
    }
    private boolean submissionReserved(RenderPreview entry) {
        JsonNode stored=decode(entry.getSnapshotJson());
        return "SUBMITTING".equals(stored.path("renderProductReferences").path("submissionState").asText());
    }

    private void restorePoll(String projectId,String previewId,String previousStatus) {
        inTransaction(()->{
            RenderPreview current=previews.lock(projectId,previewId);
            if(current!=null) { current.setStatus(previousStatus);current.setUpdatedAt(LocalDateTime.now());previews.update(current); }
            return null;
        });
    }

    private void updateTiming(RenderPreview entry,java.util.function.Consumer<ObjectNode> update) {
        ObjectNode stored=(ObjectNode)decode(entry.getSnapshotJson());JsonNode referencesNode=stored.path("renderProductReferences");
        if(!(referencesNode instanceof ObjectNode references))return;
        ObjectNode timing=references.withObject("/generationTiming");if(!timing.has("requestStartedAt"))timing.put("requestStartedAt",entry.getCreatedAt().atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli());
        update.accept(timing);entry.setSnapshotJson(encode(stored));
    }
    private ObjectNode presentTiming(JsonNode source) {
        ObjectNode timing=(ObjectNode)source.deepCopy();long now=System.currentTimeMillis(),start=timing.path("requestStartedAt").asLong(now);
        long ready=timing.path("readyAt").asLong(0),failed=timing.path("failedAt").asLong(0),end=ready>0?ready:failed>0?failed:now;
        timing.put("totalMs",Math.max(0,end-start));long submitStart=timing.path("submitStartedAt").asLong(0),submitted=timing.path("submittedAt").asLong(0),providerComplete=timing.path("providerCompletedAt").asLong(0);
        if(submitStart>0)timing.put("preparationMs",Math.max(0,submitStart-start));if(submitted>0&&submitStart>0)timing.put("submitMs",Math.max(0,submitted-submitStart));
        if(submitted>0)timing.put("providerMs",Math.max(0,(providerComplete>0?providerComplete:end)-submitted));if(ready>0&&providerComplete>0)timing.put("downloadMs",Math.max(0,ready-providerComplete));return timing;
    }
    private ObjectNode response(RenderPreview entry) {
        return response(entry,entry.getConfirmationId()==null?null:currentConfirmation(entry.getProjectId()));
    }
    private String currentConfirmation(String floorId) {
        var confirmation=confirmations.latest(floorId);
        return confirmation!=null&&confirmation.current()?confirmation.confirmationId():null;
    }
    private ObjectNode response(RenderPreview entry,String currentConfirmationId) {
        ObjectNode result=json.valueToTree(entry);
        ObjectNode snapshot=(ObjectNode)decode(entry.getSnapshotJson());
        JsonNode references=snapshot.remove("renderProductReferences");
        RenderPreviewScene.removeProductPrices(snapshot);
        result.set("snapshot",snapshot);
        if (references!=null) { result.set("productReferences",references); if(references.has("layoutContext")) result.set("layoutContext",references.get("layoutContext")); if(references.hasNonNull("guideUrl")) result.put("layoutGuideUrl",references.path("guideUrl").asText());
            result.put("sourceType",references.path("sourceType").asText("spaceGuide")); if(references.hasNonNull("viewUrl")) result.put("viewImageUrl",references.path("viewUrl").asText());
            if(references.hasNonNull("planGuideUrl")) result.put("planGuideUrl",references.path("planGuideUrl").asText());
            if(references.has("qualityAudit")) result.set("qualityAudit",references.get("qualityAudit"));
            if(references.has("instanceAudit")) result.set("instanceAudit",references.get("instanceAudit"));
            if(references.has("layoutSafeImageUrl")) result.set("layoutSafeImageUrl",references.get("layoutSafeImageUrl"));
            if(references.has("layoutSafeTone")) result.set("layoutSafeTone",references.get("layoutSafeTone"));
            if(references.path("preserveLayout").asBoolean()) result.put("preserveLayout",true);
            if(references.has("geometryAudit")) result.set("geometryAudit",references.get("geometryAudit")); if(references.has("generationTiming")) result.set("generationTiming",presentTiming(references.get("generationTiming"))); if(references.has("generationExperiment")&&(references.path("generationExperiment").path("promptMode").asText().equals("CONCISE_V11")||references.path("generationExperiment").path("promptExtend").asBoolean()||!references.path("generationExperiment").path("seed").isNull()||!references.path("generationExperiment").path("sampleIndex").isNull())) result.set("generationExperiment",references.get("generationExperiment"));
            if(references.has("productUnderstanding")) { result.set("productUnderstanding",references.get("productUnderstanding")); result.put("agentStatus",references.path("productUnderstanding").path("status").asText("UNAVAILABLE")); } }
        result.put("productImagesUsed", references!=null && !references.path("items").isEmpty());
        if(references!=null&&references.has("decoration")) result.set("decoration",references.path("decoration"));
        if((MiniMaxImageClient.supportsModel(entry.getModel())||result.path("preserveLayout").asBoolean()
            ||(TtapiImageClient.MODEL.equals(entry.getModel())&&ttapi.openAiMode()))&&"SUCCEEDED".equals(entry.getStatus())
            &&references!=null&&needsAudit(entry,references)&&entry.getUpdatedAt()!=null
            &&entry.getUpdatedAt().isAfter(LocalDateTime.now().minusMinutes(11))) result.put("auditPending",true);
        boolean stale=true;
        try {
            var canvas=office.getCanvas(entry.getProjectId());
            if (canvas != null) {
                JsonNode objects = json.valueToTree(canvas.getObjects());
                stale = !snapshot.equals(RenderPreviewScene.snapshot(objects,entry.getZoneId()));
                if (references!=null && references.has("decorationRegions")) {
                    stale |= !references.path("decorationRegions").equals(RenderPreviewScene.decorationRegions(objects,entry.getZoneId()));
                }
            }
        } catch (BusinessException ignored) { /* A deleted/unavailable room makes this a historical result. */ }
        result.put("stale",stale || entry.getConfirmationId() != null && !entry.getConfirmationId().equals(currentConfirmationId));
        return result;
    }

    private void auditResult(RenderPreview entry) {
        ObjectNode stored=(ObjectNode)decode(entry.getSnapshotJson());
        JsonNode referencesNode=stored.path("renderProductReferences");
        if(!(referencesNode instanceof ObjectNode references))return;
        if(!needsAudit(entry,references)) return;
        boolean automatic=RenderPreviewScene.AUTOMATIC_VIEW.equals(entry.getView());
        boolean preserve=references.path("preserveLayout").asBoolean();
        boolean freeCamera=automatic && !preserve && !references.has("decoration");
        var bindings=RenderFurnitureBindings.from(stored);
        if(!references.has("qualityAudit")) try {
            List<byte[]> boards=new ArrayList<>();for(JsonNode url:references.path("sheetUrls")) boards.add(files.read(url.asText()));
            ObjectNode audit=productAudit.audit(files.read(entry.getImageUrl()),files.read(references.path("bindingGuideUrl").asText(references.path("guideUrl").asText())),boards,bindings,(ArrayNode)references.path("items"),references.path("layoutContext"),freeCamera);
            references.set("qualityAudit",audit);
        } catch(BusinessException e) { references.set("qualityAudit",productAudit.unavailable()); }
        if(preserve&&!references.has("instanceAudit")) references.set("instanceAudit",inspectInstances(entry,stored,true));
        if(preserve&&(!"PASS".equals(references.path("instanceAudit").path("status").asText())
            ||!"PASS".equals(references.path("qualityAudit").path("status").asText()))) {
            String guide=references.path("guideUrl").asText();
            try {
                byte[] safe=RenderLayoutTone.apply(files.read(guide),files.read(entry.getImageUrl()));
                references.put("layoutSafeImageUrl",files.reference(entry.getPreviewId()+"-layout-safe",safe)).put("layoutSafeTone",true);
            } catch(BusinessException unavailable) { references.put("layoutSafeImageUrl",guide).put("layoutSafeTone",false); }
        }
        if(!automatic&&!references.has("geometryAudit")&&references.has("spatialControl")) try {
            var spatial=RenderSpatialControl.prepare(stored,bindings);
            references.set("geometryAudit",geometryAudit.audit(files.read(entry.getImageUrl()),files.read(references.path("guideUrl").asText(references.path("bindingGuideUrl").asText())),files.read(references.path("planGuideUrl").asText()),spatial));
        } catch(BusinessException e) { references.set("geometryAudit",geometryAudit.unavailable()); }
        entry.setSnapshotJson(encode(stored));entry.setUpdatedAt(LocalDateTime.now());
        inTransaction(()->{
            RenderPreview current=previews.lock(entry.getProjectId(),entry.getPreviewId());
            if(current!=null&&Objects.equals(current.getImageUrl(),entry.getImageUrl())) {
                current.setSnapshotJson(entry.getSnapshotJson());current.setUpdatedAt(entry.getUpdatedAt());previews.updateSnapshot(current);
            }
            return null;
        });
    }

    private boolean needsAudit(RenderPreview entry,JsonNode references) {
        return List.of("furniture-product-v1","furniture-product-v2").contains(references.path("bindingVersion").asText())
            && (!references.has("qualityAudit") || references.path("preserveLayout").asBoolean()&&!references.has("instanceAudit") || !RenderPreviewScene.AUTOMATIC_VIEW.equals(entry.getView())
                &&references.has("spatialControl")&&!references.has("geometryAudit"));
    }

    public ObjectNode reviewInstances(String floorId,String previewId) {
        project(floorId);id(previewId,"预览 ID");access.requireFloorAccess(floorId);
        RenderPreview entry=previews.findByFloorAndId(floorId,previewId);
        if(entry==null || !"SUCCEEDED".equals(entry.getStatus()) || !QwenImageClient.supportsModel(entry.getModel())) {
            throw new BusinessException("请选择已经生成的 Qwen 效果图");
        }
        JsonNode stored=decode(entry.getSnapshotJson());
        JsonNode references=stored.path("renderProductReferences");
        if(!references.isObject())throw new BusinessException("该记录没有可核对的排版快照");
        var savedAudit=references.path("instanceAudit");
        if(savedAudit.isObject()&&!"UNAVAILABLE".equals(savedAudit.path("status").asText()))return response(entry);
        boolean fixed=references.path("preserveLayout").asBoolean();
        if(fixed&&!savedAudit.isObject())return response(entry); // The initial submission already runs this audit.
        if(!reviewingInstances.add(previewId))throw new BusinessException(409,"正在逐件审核，请稍后刷新记录");
        try {
            ObjectNode audit=inspectInstances(entry,stored,fixed);
            RenderPreview updated=inTransaction(()->{
                RenderPreview current=previews.lock(floorId,previewId);
                if(current==null || !Objects.equals(current.getImageUrl(),entry.getImageUrl()))throw new BusinessException("效果图已变化，请刷新记录");
                ObjectNode snapshot=(ObjectNode)decode(current.getSnapshotJson());
                ((ObjectNode)snapshot.path("renderProductReferences")).set("instanceAudit",audit);
                current.setSnapshotJson(encode(snapshot));current.setUpdatedAt(LocalDateTime.now());previews.updateSnapshot(current);
                return current;
            });
            return response(updated);
        } finally { reviewingInstances.remove(previewId); }
    }

    private ObjectNode inspectInstances(RenderPreview entry,JsonNode stored,boolean fixed) {
        try { return instanceAudit.audit(files.read(entry.getImageUrl()),stored,fixed); }
        catch(BusinessException unavailable) { return instanceAudit.unavailable(); }
    }

    private <T> T inTransaction(java.util.function.Supplier<T> action) { return transactions.execute(status->action.get()); }
    private record SceneSelection(JsonNode scene,Integer canvasRevision,ArrayNode decorationRegions,RenderPreview previous) { }
    private record PreparedSubmission(RenderPreview entry,List<byte[]> referenceImages) { }
    private record Reservation(RenderPreview entry,boolean created) { }
    private record PollStart(RenderPreview entry,boolean poll,String previousStatus) { }

    private void validateRequest(RenderPreviewRequest request) {
        if (request==null) throw new BusinessException("请提供当前空间和生成参数");
        id(request.getZoneId(),"空间 ID"); id(request.getClientChangeId(),"生成请求 ID");
        if (request.getConfirmationId() != null) id(request.getConfirmationId(), "方案确认 ID");
        if (request.getCanvasRevision()==null || request.getCanvasRevision()<1 || request.getExpectedSnapshot()==null || !request.getExpectedSnapshot().isObject()
            || encode(request.getExpectedSnapshot()).length()>1_000_000) throw new BusinessException("排版快照或版本无效");
        if (RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView())) request.setStyle("自动风格");
        else if (request.getStyle()==null || request.getStyle().isBlank() || request.getStyle().length()>100) throw new BusinessException("请填写 1 至 100 字的效果图风格");
        if (request.getInstructions()==null) request.setInstructions("");
        if (request.getInstructions().length()>500) throw new BusinessException("补充偏好最多 500 字");
    }
    /** The isometric image is a layout reference. Older clients can also request that exact framing. */
    private void validateGenerationRequest(RenderPreviewRequest request) {
        if (!"ISOMETRIC".equals(request.getView())&&!RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView())) throw new BusinessException("效果图视角模式无效，请重新打开发起");
        if (request.getViewImage()!=null && !request.getViewImage().isBlank()) throw new BusinessException("效果图使用已保存排版的空间结构参考，请重新打开发起");
    }
    private void validateDecoration(RenderPreviewRequest request, boolean supportsFixedScene) {
        boolean singleImage=request.getPromptMode()==null && request.getReferenceMode()==null;
        boolean withProducts="CONCISE_V11".equals(request.getPromptMode()) && "GUIDE_PRODUCT".equals(request.getReferenceMode());
        if(!supportsFixedScene || !RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView()) || !(singleImage || withProducts)
            || request.getPromptExtend()!=null || request.getSeed()!=null || request.getSampleIndex()!=null) {
            throw new BusinessException("单图软装预览请使用 gemini-nano-banana-3 或 MiniMax H3 常规生成入口");
        }
        String theme = request.getDecoration().theme();
        if(!"slate".equals(theme) && !"oak".equals(theme)) throw new BusinessException("请选择有效的装修风格");
        if(request.getSceneReference()==null) throw new BusinessException("单图软装预览需要固定机位的装修底图");
    }
    private void requireSameRequest(RenderPreview previous,RenderPreviewRequest request,Map<String,Object> content) {
        var submittedContent=new LinkedHashMap<>(content);
        if(request.getModel()==null)submittedContent.put("model",previous.getModel());
        if(!compatibleContentHashes(request,submittedContent,contentHash(submittedContent)).contains(previous.getContentHash())) {
            throw new BusinessException("同一生成请求对应不同内容，请重新发起");
        }
    }

    private Set<String> compatibleContentHashes(RenderPreviewRequest request,Map<String,Object> content,String currentHash) {
        if(RenderPreviewScene.AUTOMATIC_VIEW.equals(request.getView()))
            return request.getViewImage()==null||request.getViewImage().isBlank()?Set.of(currentHash):Set.of();
        Set<String> hashes=new HashSet<>();
        boolean currentShape="ISOMETRIC".equals(request.getView())&&(request.getViewImage()==null||request.getViewImage().isBlank());
        if(currentShape)hashes.add(currentHash);
        Map<String,Object> legacy=new LinkedHashMap<>(content);legacy.remove("generation");
        // Hash used by the earlier agent pipeline, before generation options were persisted.
        if(request.getViewImage()==null||request.getViewImage().isBlank())hashes.add(contentHash(legacy));
        // Hash used by upstream/main: decoded viewImage SHA-256, without generation options.
        String viewImageHash=legacyViewImageHash(request.getViewImage());
        if(viewImageHash!=null) { legacy.put("viewImage",viewImageHash);hashes.add(contentHash(legacy)); }
        return hashes;
    }
    private String legacyViewImageHash(String value) {
        if(value==null||value.isBlank())return "";
        String prefix="data:image/png;base64,";
        if(!value.startsWith(prefix)||value.length()>14_000_000)return null;
        try {
            byte[] bytes=Base64.getDecoder().decode(value.substring(prefix.length()));
            if(bytes.length<100||bytes.length>10_000_000)return null;
            return VisionImagePreparer.sha256(bytes);
        } catch(IllegalArgumentException e) { return null; }
    }
    private String contentHash(Object content) {
        return VisionImagePreparer.sha256(encode(RenderPreviewScene.canonical(json.valueToTree(content))).getBytes(StandardCharsets.UTF_8));
    }
    private void project(String value) { id(value,"项目 ID"); }
    private void id(String value,String label) { if (value==null || !value.matches("[A-Za-z0-9_-]{1,128}")) throw new BusinessException(label+"无效"); }
    private String encode(Object value) { try { return json.writeValueAsString(value); } catch (Exception e) { throw new BusinessException("效果预览快照无法保存"); } }
    private JsonNode decode(String value) { try { return RenderPreviewScene.canonical(json.readTree(value)); } catch (Exception e) { throw new BusinessException("效果预览快照无法读取"); } }
}
