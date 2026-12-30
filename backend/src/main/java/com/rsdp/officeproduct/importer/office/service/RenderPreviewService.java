package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import com.rsdp.officeproduct.importer.office.dto.RenderPreviewRequest;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceLockMapper;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.service.*;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.DeliveryType;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.ExecutionMode;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel.GenerationParameters;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelResolver;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler.RejectionReason;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;
import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.TimeUnit;
import static com.rsdp.officeproduct.importer.office.service.RenderGenerationImages.ImageRole.*;

@Service
@RequiredArgsConstructor
@Slf4j
public class RenderPreviewService {
    private static final String QUEUE_TIMEOUT = "等待生成超时，请重新生成";
    private final OfficeService office;
    private final RenderProductReferences productReferences;
    private final RenderProductAuditService productAudit;
    private final RenderGeometryAuditService geometryAudit;
    private final RenderInstanceAuditService instanceAudit;
    private final RenderLayoutContext layoutContext;
    private final OfficeWorkspaceLockMapper workspaceLocks;
    private final RenderPreviewMapper previews;
    private final RenderImageModelResolver models;
    private final RenderTaskScheduler scheduler;
    private final RenderPreviewDownloads downloads;
    private final RenderPreviewFiles files;
    private final ObjectMapper json;
    private final OfficeProposalConfirmationService confirmations;
    private final OfficeProjectAccessService access;
    private final TransactionOperations transactions;
    private final VisionTaskExecutors visionTasks;
    private final RenderProductLocationService productLocation;
    private final Set<String> reviewingInstances=java.util.concurrent.ConcurrentHashMap.newKeySet();

    public RenderImageModelResolver.Options modelOptions() { return models.options(); }

    public ObjectNode create(String projectId, RenderPreviewRequest request) {
        project(projectId);
        access.requireFloorAccess(projectId);
        validateRequest(request);
        String model=models.requestedId(request.getModel());
        boolean preserve=request.isPreserveLayout();
        var options = RenderGenerationPolicy.requested(request);
        long requestStartedAt=System.currentTimeMillis();
        var capture=RenderSceneReference.decode(request.getSceneReference());
        JsonNode expected=RenderPreviewScene.canonical(request.getExpectedSnapshot());
        Map<String,Object> content=new LinkedHashMap<>();content.put("snapshot",expected);content.put("style",request.getStyle());content.put("view",request.getView());content.put("instructions",request.getInstructions());content.put("model",model);
        if(capture!=null)content.put("sceneReference",Map.of("sha256",capture.imageHash(),"frame",request.getSceneReference().frame()));
        if(capture!=null && request.getSceneReference().labelPoints()!=null)content.put("sceneLabelPoints",request.getSceneReference().labelPoints());
        if(capture!=null && request.getSceneReference().instanceProjections()!=null)content.put("instanceProjections",request.getSceneReference().instanceProjections());
        if(preserve)content.put("preserveLayout",true);
        if(request.getDecoration()!=null)content.put("decoration",request.getDecoration());
        if (request.getDecoration()!=null && request.getExpectedDecorationRegions()!=null) {
            if (!request.getExpectedDecorationRegions().isArray() || encode(request.getExpectedDecorationRegions()).length()>1_000_000) {
                throw new BusinessException("软装避让区数据无效");
            }
            content.put("decorationRegions",RenderPreviewScene.canonical(request.getExpectedDecorationRegions()));
        }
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

        var binding = models.resolve(model);
        var capabilities = binding.capabilities();
        boolean local = binding.option().executionMode() == ExecutionMode.LOCAL_SYNC;
        var plan = RenderGenerationPolicy.resolve(binding, request, options);
        var initial = initialEntry(projectId,request,selection,plan,binding,capture);
        initial.setContentHash(currentHash);
        if (request.getDecoration() != null) {
            return reserveDecor(initial,request,selection,plan,binding,capture,content,requestStartedAt);
        }
        var actor = new RenderActor(CurrentUserContext.currentUsername(),access.currentUserId());
        if (initial.getConfirmationId() != null) recheckCatalog(initial,selection.scene());
        PreparedSubmission prepared=prepareSubmission(initial,request,selection,plan,requestStartedAt,binding,capture);
        if (prepared.referenceImages().size() > capabilities.maxReferences()) {
            throw new BusinessException("当前模型最多支持 " + capabilities.maxReferences() + " 张参考图，请减少商品或更换模型");
        }
        if (!local) recheckCatalog(initial,selection.scene());
        Reservation reservation=inTransaction(()->{
            workspaceLocks.lockWorkspace(projectId);
            RenderPreview previous=previews.byChange(projectId,request.getClientChangeId());
            if(previous!=null) {
                requireSameRequest(previous,request,content);
                return new Reservation(previous,false);
            }
            // Product understanding can be slow. Recheck the design after the remote work and before reserving submission.
            requireActor(projectId,actor);
            currentScene(projectId,request);
            if (local) {
                long now = System.currentTimeMillis();
                updateTiming(prepared.entry(), timing -> timing.put("queuedAt", now)
                    .put("queueDeadlineAt", scheduler.deadline(now)));
            }
            previews.insert(prepared.entry());
            return new Reservation(prepared.entry(),true);
        });
        if(!reservation.created())return response(reservation.entry());

        var entry = reservation.entry();
        var parameters = plan.parameters();
        if (!local) {
            return response(submit(entry, binding, prepared.referenceImages(), parameters));
        }
        return enqueue(entry,parameters,actor);
    }

    private ObjectNode enqueue(RenderPreview entry, GenerationParameters parameters, RenderActor actor) {
        String projectId = entry.getProjectId(), model = entry.getModel();
        ObjectNode reserved = response(entry);
        String previewId = entry.getPreviewId();
        long deadline = reserved.at("/generationTiming/queueDeadlineAt").asLong();
        boolean accepted = scheduler.schedule(model, previewId, deadline,
            () -> runAs(actor, () -> runBackground(projectId, previewId, model, parameters, actor)),
            reason -> rejectBackground(projectId, previewId, reason));
        if (accepted) return reserved;
        RenderPreview rejected = previews.findByFloorAndId(projectId, previewId);
        if (rejected == null) throw new BusinessException("效果预览任务在提交前被移除");
        return response(rejected);
    }

    private ObjectNode reserveDecor(RenderPreview entry, RenderPreviewRequest request, SceneSelection selection,
                                    RenderGenerationPolicy.Plan plan, RenderImageModel binding, RenderSceneReference capture,
                                    Map<String,Object> content, long started) {
        String floor = entry.getProjectId();
        access.requireFloorPermission(floor, OfficeProjectPermission.EDIT);
        var stored = (ObjectNode)decode(entry.getSnapshotJson());
        var references = (ObjectNode)stored.path("renderProductReferences");
        recordDecoration(references,selection,request);
        references.put("decorWorkflow","v1").put("sourceType","decoratedThreeScene").put("submissionState","SUBMITTING");
        references.putArray("items");
        references.putArray("sheetUrls");
        if (plan.mode()==RenderPromptMode.DECOR_PRODUCTS) references.set("generationExperiment",plan.manifest(binding.settings()));
        var actor = new RenderActor(CurrentUserContext.currentUsername(),access.currentUserId());
        var input = references.putObject("decorInput").put("username",actor.username())
            .put("userId",actor.userId()).put("sha256",capture.imageHash());
        var scene = request.getSceneReference();
        input.set("camera",json.valueToTree(new RenderPreviewRequest.SceneReference(null,scene.frame(),scene.labelPoints(),scene.instanceProjections())));
        entry.setPrompt("");
        var reservation = inTransaction(() -> {
            workspaceLocks.lockWorkspace(floor);
            var previous = previews.byChange(floor,request.getClientChangeId());
            if (previous!=null) {
                requireSameRequest(previous,request,content);
                return new Reservation(previous,false);
            }
            requireDecorCurrent(floor,request,selection);
            references.put("guideUrl",files.reference(entry.getPreviewId()+"-decor-guide",capture.png()));
            long now = System.currentTimeMillis(), deadline = scheduler.deadline(now);
            references.putObject("generationTiming").put("requestStartedAt",started).put("guideMs",now-started)
                .put("queuedAt",now).put("queueDeadlineAt",deadline).put("deadlineAt",deadline);
            entry.setSnapshotJson(encode(stored));
            previews.insert(entry);
            return new Reservation(entry,true);
        });
        return reservation.created() ? enqueue(entry,plan.parameters(),actor) : response(reservation.entry());
    }

    private void requireDecorCurrent(String floor, RenderPreviewRequest request, SceneSelection expected) {
        try {
            var current = currentScene(floor,request,false);
            if (current.decorationRegions().equals(expected.decorationRegions())) return;
        } catch (BusinessException changed) {
            log.info("Decor design no longer current for floor {}",floor);
        }
        throw new BusinessException("空间或方案已变化，请按最新设计重新生成");
    }

    private JsonNode submissionReferences(RenderPreview entry) {
        if (entry == null || !"SUBMITTING".equals(entry.getStatus())) return com.fasterxml.jackson.databind.node.MissingNode.getInstance();
        return decode(entry.getSnapshotJson()).path("renderProductReferences");
    }

    private boolean waiting(JsonNode timing) {
        return timing.has("queueDeadlineAt") && !timing.has("executionStartedAt") && !timing.has("preparationStartedAt");
    }

    private void rejectBackground(String projectId, String previewId, RejectionReason reason) {
        inTransaction(() -> {
            RenderPreview entry = previews.lock(projectId, previewId);
            if (waiting(submissionReferences(entry).path("generationTiming"))) failWaiting(entry, switch (reason) {
                case FULL -> "生成任务较多，请稍后重新生成";
                case TIMEOUT -> QUEUE_TIMEOUT;
                case STOPPED -> "生图服务正在关闭，请稍后重新生成";
            });
            return null;
        });
    }

    private void failWaiting(RenderPreview entry, String message) {
        failSubmission(entry, message);
        entry.setUpdatedAt(LocalDateTime.now());
        previews.update(entry);
    }

    private record RenderActor(String username, String userId) {}

    private static void runAs(RenderActor actor, Runnable task) {
        String previous = CurrentUserContext.currentUsername();
        try {
            CurrentUserContext.set(actor.username());
            task.run();
        } finally {
            CurrentUserContext.clear();
            if (!"system".equals(previous)) CurrentUserContext.set(previous);
        }
    }

    private void runBackground(String projectId, String previewId, String model, GenerationParameters parameters, RenderActor actor) {
        RenderPreview entry = inTransaction(() -> {
            RenderPreview current = previews.lock(projectId, previewId);
            var queued = submissionReferences(current).path("generationTiming");
            if (!waiting(queued) || !model.equals(current.getModel())) return null;
            long now = System.currentTimeMillis();
            if (now >= queued.path("queueDeadlineAt").asLong()) {
                failWaiting(current, QUEUE_TIMEOUT);
                return null;
            }
            updateTiming(current, timing -> {
                if (queued.has("deadlineAt")) timing.put("preparationStartedAt",now).put("deadlineAt",now+TimeUnit.MINUTES.toMillis(15));
                else timing.put("executionStartedAt", now);
                timing.put("queueWaitMs", Math.max(0, now - timing.path("queuedAt").asLong()));
            });
            current.setUpdatedAt(LocalDateTime.now());
            return previews.updateSnapshot(current) == 1 ? current : null;
        });
        if (entry == null) return;
        if (submissionReferences(entry).has("decorInput")) {
            runDecor(entry);
            return;
        }
        RenderImageModel client;
        long started = submissionReferences(entry).at("/generationTiming/executionStartedAt").asLong();
        List<byte[]> references;
        try {
            requireActor(projectId,actor);
            client = models.resolve(model);
            references = loadReferences(entry, client.capabilities().maxReferences());
            var expected = (ObjectNode)decode(entry.getSnapshotJson());
            expected.remove("renderProductReferences");
            RenderPreviewScene.removeProductPrices(expected);
            recheckCatalog(entry, expected);
            boolean ready = inTransaction(() -> {
                workspaceLocks.lockWorkspace(projectId);
                requireActor(projectId,actor);
                requireStandardCurrent(entry,expected);
                var current = previews.lock(projectId,previewId);
                if (!ownsSubmission(current,entry,started)) return false;
                if (!submissionLeaseActive(current,submissionReferences(current).path("generationTiming"))) {
                    failWaiting(current,"生成准备超时，请重新生成");
                    return false;
                }
                return true;
            });
            if (!ready) return;
        } catch (RuntimeException failure) {
            inTransaction(() -> {
                var current = previews.lock(projectId,previewId);
                if (ownsSubmission(current,entry,started)) failWaiting(current,preparationError(failure));
                return null;
            });
            return;
        }
        submit(entry, client, references, parameters);
    }

    private boolean ownsSubmission(RenderPreview current, RenderPreview entry, long started) {
        return current != null && started > 0 && Objects.equals(entry.getContentHash(),current.getContentHash())
            && entry.getModel().equals(current.getModel())
            && submissionReferences(current).at("/generationTiming/executionStartedAt").asLong() == started;
    }

    private void requireStandardCurrent(RenderPreview entry, ObjectNode expected) {
        String floor = entry.getProjectId();
        var canvas = office.getCanvas(floor);
        boolean matches;
        try {
            matches = canvas != null && expected.equals(RenderPreviewScene.snapshot(json.valueToTree(canvas.getObjects()),entry.getZoneId()));
        } catch (BusinessException changed) {
            matches = false;
        }
        if (!matches) throw new BusinessException("空间设计已变化，请按当前设计重新生成");
        if (entry.getConfirmationId() == null) return;
        try {
            matches = expected.equals(confirmations.requireConfirmedScene(floor,entry.getZoneId(),entry.getConfirmationId()));
        } catch (BusinessException changed) {
            matches = false;
        }
        if (!matches) throw new BusinessException("方案确认已失效，请重新确认后生成");
    }

    private void recheckCatalog(RenderPreview entry, JsonNode scene) {
        try {
            if (entry.getConfirmationId() != null) office.checkProposalCatalog(entry.getProjectId());
            else productReferences.recheckProducts(scene);
        } catch (BusinessException failure) {
            throw new BusinessException(failure.getCode() >= 500 ? "暂时无法核验商品信息，请稍后重试" : "已选商品或规格不可用，请重新核对");
        }
    }

    private String preparationError(RuntimeException failure) {
        if (failure instanceof AccessDeniedException) return "账号或项目权限已变化，请重新登录后核对";
        return failure instanceof BusinessException ? failure.getMessage() : "生成准备失败，请重试";
    }

    private void requireActor(String floor, RenderActor actor) {
        if (!Objects.equals(actor.username(),CurrentUserContext.currentUsername()) || !Objects.equals(actor.userId(),access.currentUserId())) {
            throw new AccessDeniedException("生成账号已变化");
        }
        access.requireFloorPermission(floor, OfficeProjectPermission.EDIT);
    }

    private void runDecor(RenderPreview reserved) {
        String floor = reserved.getProjectId(), id = reserved.getPreviewId();
        try {
            var entry = new RenderPreview();
            org.springframework.beans.BeanUtils.copyProperties(reserved,entry);
            var scene = (ObjectNode)decode(entry.getSnapshotJson());
            var references = (ObjectNode)scene.remove("renderProductReferences");
            var input = references.path("decorInput");
            var actor = new RenderActor(input.path("username").asText(),input.path("userId").asText(null));
            requireActor(floor,actor);
            var client = models.resolve(entry.getModel());
            var request = new RenderPreviewRequest();
            request.setZoneId(entry.getZoneId());
            request.setConfirmationId(entry.getConfirmationId());
            request.setView(entry.getView());
            request.setExpectedSnapshot(scene);
            request.setDecoration(json.convertValue(references.path("decoration"),RenderPreviewRequest.Decoration.class));
            request.setSceneReference(json.convertValue(input.path("camera"),RenderPreviewRequest.SceneReference.class));
            if (references.has("generationExperiment")) {
                request.setPromptMode("CONCISE_V11");
                request.setReferenceMode("GUIDE_PRODUCT");
            }
            var selection = new SceneSelection(scene,entry.getCanvasRevision(),(ArrayNode)references.path("decorationRegions"),null);
            requireDecorCurrent(floor,request,selection);
            var plan = RenderGenerationPolicy.resolve(client,request,RenderGenerationPolicy.requested(request));
            var png = files.read(references.path("guideUrl").asText());
            if (!VisionImagePreparer.sha256(png).equals(input.path("sha256").asText())) {
                throw new BusinessException("装修底图与提交快照不一致，请重新生成");
            }
            var capture = RenderSceneReference.fromPng(request.getSceneReference(),png);
            long started = references.at("/generationTiming/requestStartedAt").asLong();
            var prepared = prepareSubmission(entry,request,selection,plan,started,client,capture);
            if (prepared.referenceImages().size()>client.capabilities().maxReferences()) {
                throw new BusinessException("参考图数量超出当前模型限制，请减少商品或更换模型");
            }
            if (entry.getConfirmationId()!=null) office.checkProposalCatalog(floor);
            else if (plan.mode()==RenderPromptMode.DECOR_PRODUCTS) productReferences.recheckProducts(scene);
            boolean claimed = inTransaction(() -> {
                workspaceLocks.lockWorkspace(floor);
                requireActor(floor,actor);
                requireDecorCurrent(floor,request,selection);
                var current = previews.lock(floor,id);
                var active = submissionReferences(current);
                if (!active.has("decorInput")) return false;
                long now = System.currentTimeMillis();
                if (now >= active.at("/generationTiming/deadlineAt").asLong()) throw new BusinessException("软装准备超时，请重新生成");
                var stored = (ObjectNode)decode(entry.getSnapshotJson());
                var ready = (ObjectNode)stored.path("renderProductReferences");
                ready.remove("decorInput");
                ready.withObject("/generationTiming").put("executionStartedAt",now).put("submitStartedAt",now)
                    .put("deadlineAt",now+TimeUnit.MINUTES.toMillis(client.leaseMinutes()));
                entry.setSnapshotJson(encode(stored));
                entry.setUpdatedAt(LocalDateTime.now());
                return previews.finishPreparation(entry)==1;
            });
            if (claimed) submit(entry,client,prepared.referenceImages(),plan.parameters());
        } catch (RuntimeException failure) {
            log.warn("Decor task {} failed ({})",id,failure.getClass().getSimpleName());
            inTransaction(() -> {
                var current = previews.lock(floor,id);
                if (submissionReferences(current).has("decorInput")) {
                    failWaiting(current,preparationError(failure));
                }
                return null;
            });
        }
    }

    private List<byte[]> loadReferences(RenderPreview entry, int maxReferences) {
        var images = submissionReferences(entry).path("generationImages");
        if (!images.isArray() || images.isEmpty() || images.size() > maxReferences) {
            throw new BusinessException("生图参考图清单无效，请重新生成");
        }
        List<byte[]> references = new ArrayList<>();
        for (var image : images) {
            byte[] bytes = files.read(image.path("url").asText());
            if (!VisionImagePreparer.sha256(bytes).equals(image.path("sha256").asText())) {
                throw new BusinessException("生图参考图与提交快照不一致，请重新生成");
            }
            references.add(bytes);
        }
        return references;
    }

    private RenderPreview submit(RenderPreview entry, RenderImageModel client, List<byte[]> references, GenerationParameters parameters) {
        String downloadUrl = null;
        try {
            String negativePrompt = submissionReferences(entry).at("/promptMetadata/negativePrompt").asText(null);
            var input = new RenderImageModel.Request(references, entry.getPrompt(), negativePrompt, parameters);
            boolean local = client.option().executionMode() == ExecutionMode.LOCAL_SYNC;
            if (local) updateTiming(entry,timing->timing.put("submittedAt",System.currentTimeMillis()));
            var result = client.submit(input);
            entry.setProviderRequestId(result.requestId());
            entry.setProviderTaskId(result.taskId());
            if (!local) updateTiming(entry,timing->timing.put("submittedAt",System.currentTimeMillis()));
            if (client.option().canDeferDownload() && result.deliveryType() == DeliveryType.REMOTE_URL) {
                updateTiming(entry, timing -> timing.put("providerCompletedAt", System.currentTimeMillis()));
                downloadUrl = result.imageUrl();
            } else {
                applyResult(entry, client, result, false);
            }
        } catch(BusinessException error) {
            if (error instanceof RenderImageModel.GatewayFailure failure) entry.setProviderRequestId(failure.requestId());
            failSubmission(entry,error.getMessage());
        } catch(RuntimeException error) {
            log.warn("Render {} failed ({})",entry.getPreviewId(),error.getClass().getSimpleName());
            failSubmission(entry,"效果图处理失败，请核对平台记录后重试");
        }
        if (downloadUrl != null) return downloads.persistDownloadPending(entry, downloadUrl, this::auditResult);
        RenderPreview saved=saveSubmission(entry);
        if("SUCCEEDED".equals(saved.getStatus()))auditResult(saved);
        return saved;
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
            if(current != entry && !"SUBMITTING".equals(current.getStatus())) return current;
            copySubmissionState(entry,current);previews.update(current);return current;
        });
    }

    private SceneSelection currentScene(String projectId,RenderPreviewRequest request) {
        return currentScene(projectId,request,request.getDecoration()==null || request.getExpectedDecorationRegions()==null);
    }

    private SceneSelection currentScene(String projectId,RenderPreviewRequest request,boolean requireRevision) {
        var canvas=office.getCanvas(projectId);
        if (canvas==null || canvas.getRevision()==null || (requireRevision && !Objects.equals(canvas.getRevision(),request.getCanvasRevision()))
            || (request.getCanvasRevision()!=null && request.getCanvasRevision()>canvas.getRevision())) {
            throw new BusinessException("排版版本已变化，请保存当前布局后重新生成");
        }
        JsonNode expected=RenderPreviewScene.canonical(request.getExpectedSnapshot());
        RenderPreviewScene.removeProductPrices(expected);
        JsonNode objects=json.valueToTree(canvas.getObjects());
        JsonNode scene=RenderPreviewScene.snapshot(objects,request.getZoneId());
        if(!scene.equals(expected))throw new BusinessException("当前保存的空间或家具已变化，请重新读取后生成");
        if(request.getConfirmationId()!=null) {
            scene=confirmations.requireConfirmedScene(projectId,request.getZoneId(),request.getConfirmationId());
            if(!scene.equals(expected))throw new BusinessException("当前房间与已确认方案不一致，请重新确认");
        }
        RenderPreviewScene.validate(scene);
        var decorationRegions=request.getDecoration()==null ? null : RenderPreviewScene.decorationRegions(objects,request.getZoneId());
        if (decorationRegions!=null && request.getExpectedDecorationRegions()!=null &&
            !decorationRegions.equals(RenderPreviewScene.canonical(request.getExpectedDecorationRegions()))) {
            throw new BusinessException("软装避让区已变化，请按最新设计重新生成");
        }
        return new SceneSelection(scene,canvas.getRevision(),decorationRegions,null);
    }

    private RenderPreview initialEntry(String projectId,RenderPreviewRequest request,SceneSelection selection,
                                       RenderGenerationPolicy.Plan plan,RenderImageModel binding,RenderSceneReference capture) {
        JsonNode scene=selection.scene();
        var bindings=RenderFurnitureBindings.from(scene);
        if (capture != null && request.getDecoration()!=null) {
            validateCapture(request,capture,RenderSpatialControl.prepare(scene,bindings,capture.frame()));
        }
        RenderPreview entry=new RenderPreview();
        entry.setPreviewId("RPRE-"+UUID.randomUUID());entry.setProjectId(projectId);entry.setZoneId(request.getZoneId());
        if(request.getConfirmationId()!=null) { entry.setPurpose("CONFIRMED_SCHEME");entry.setConfirmationId(request.getConfirmationId()); }
        entry.setZoneName(scene.path("zone").path("name").asText("未命名空间"));entry.setCanvasRevision(selection.canvasRevision());
        entry.setClientChangeId(request.getClientChangeId());
        entry.setStyle(request.getStyle());entry.setView(request.getView());entry.setInstructions(request.getInstructions());
        entry.setModel(binding.option().id());entry.setProviderBaseUrl(binding.settings().connection().baseUrl());entry.setStatus("SUBMITTING");
        ObjectNode storedScene=scene.deepCopy();
        ObjectNode references=storedScene.putObject("renderProductReferences");
        if (capture != null && request.getSceneReference().instanceProjections() != null) {
            if (!plan.decorOrientationPlan() || request.getSceneReference().labelPoints() == null) {
                throw new BusinessException("商品定位需要 Gemini 装修底图＋已选商品的同机位参考");
            }
            references.set("productHotspots", RenderProductHotspotService.prepare(bindings, request.getSceneReference().instanceProjections()));
        }
        references.putObject("modelRoute").put("format", binding.option().format()).put("modelName", binding.settings().modelName());
        references.set("modelOption", json.valueToTree(RenderImageModelResolver.ModelOption.from(binding.option())));
        entry.setCreatedAt(LocalDateTime.now());entry.setUpdatedAt(entry.getCreatedAt());
        entry.setSnapshotJson(encode(storedScene));
        return entry;
    }

    private void validateCapture(RenderPreviewRequest request, RenderSceneReference capture, RenderSpatialControl.Prepared spatial) {
        capture.requireFrameFor(spatial);
        if(request.getSceneReference().labelPoints()!=null)capture.requireLabelPointsFor(spatial);
    }

    private PreparedSubmission prepareSubmission(RenderPreview entry,RenderPreviewRequest request,SceneSelection selection,
                                                  RenderGenerationPolicy.Plan plan,long requestStartedAt,RenderImageModel binding,RenderSceneReference capture) {
        JsonNode scene=selection.scene();
        var storedScene=(ObjectNode)decode(entry.getSnapshotJson());
        var references=(ObjectNode)storedScene.path("renderProductReferences");
        var timing=references.withObject("/generationTiming");
        long drawingStarted=System.currentTimeMillis();
        var images = new RenderGenerationImages();
        var protocol = binding.settings().promptProtocol();
        RenderPromptContext context;
        if (plan.mode() == RenderPromptMode.DECOR_SINGLE) {
            prepareDecoration(entry, selection, request, capture, references, images);
            context = RenderPromptContext.decoration(scene, entry.getInstructions(), images.references(), protocol, plan.policy());
        } else {
            var bindings=RenderFurnitureBindings.from(scene);
            var spatial=RenderSpatialControl.prepare(scene,bindings,capture==null?null:capture.frame());
            if(capture!=null && request.getDecoration()==null)validateCapture(request,capture,spatial);
            var physical = layoutContext.prepare(entry.getProjectId(), scene);
            var products = prepareSceneImages(entry, selection, request, capture, plan, bindings, spatial, references, images);
            context = new RenderPromptContext(plan.mode(), entry.getView(), entry.getStyle(), entry.getInstructions(),
                scene, bindings, physical, products, spatial, images.references(), protocol, plan.policy());
            references.set("layoutContext", physical.facts());
            references.set("generationExperiment", plan.manifest(binding.settings()));
            references.withObject("/spatialControl/renderPolicy").put("lockCamera", context.lockCamera());
        }
        long compiling=System.currentTimeMillis();
        var compiled = RenderPromptCompiler.compile(context);
        if (request.getDecoration()!=null) {
            timing.put("drawingMs",Math.max(0,compiling-drawingStarted-timing.path("collectionMs").asLong()-timing.path("understandingMs").asLong()));
            timing.put("compilationMs",System.currentTimeMillis()-compiling);
        }
        entry.setPrompt(compiled.prompt());
        var metadata = references.putObject("promptMetadata").put("mode", context.mode().name()).put("version", CompiledRenderPrompt.VERSION);
        if (compiled.negativePrompt() != null) metadata.put("negativePrompt", compiled.negativePrompt());
        references.set("generationImages", images.manifest());
        timing.put("requestStartedAt",requestStartedAt).put("submitStartedAt",System.currentTimeMillis());
        entry.setSnapshotJson(encode(storedScene));
        return new PreparedSubmission(entry, images.bytes());
    }

    private RenderProductReferences.Prepared prepareSceneImages(RenderPreview entry, SceneSelection selection,
            RenderPreviewRequest request, RenderSceneReference capture, RenderGenerationPolicy.Plan plan,
            RenderFurnitureBindings.Prepared bindings, RenderSpatialControl.Prepared spatial,
            ObjectNode references, RenderGenerationImages images) {
        var scene = selection.scene();
        var options = plan.options();
        boolean preserve = plan.mode() == RenderPromptMode.PRESERVE_LAYOUT;
        boolean decorated = plan.mode() == RenderPromptMode.DECOR_PRODUCTS;
        boolean sceneReference = plan.sceneReference();
        var products=decorated ? productReferences.prepareDecor(scene,bindings,references.withObject("/generationTiming"))
            : productReferences.prepare(scene,bindings);
        if(decorated && products.boards().isEmpty()) throw new BusinessException("请先绑定至少一款有参考图的商品，或选择单图软装预览");
        var planGuide=RenderPlanGuide.render(spatial,sceneReference,sceneReference,plan.decorOrientationPlan());
        entry.setReferenceUrl(files.reference(entry.getPreviewId()+"-plan",planGuide.image()));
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
        String guideUrl=decorated ? references.path("guideUrl").asText() : files.reference(entry.getPreviewId()+"-space-guide",generationGuide);
        String bindingGuideUrl=files.reference(entry.getPreviewId()+"-space-binding-guide",bindingGuide.image());
        references.put("guideUrl",guideUrl);references.put("bindingGuideUrl",bindingGuideUrl);
        images.add(decorated ? DECORATED_THREE_SCENE : capture == null ? CLEAN_GUIDE : THREE_SCENE, guideUrl, generationGuide);
        if (preserve) {
            byte[] instanceGuide = RenderPlanGuide.instanceGuide(bindingGuide.image(), planGuide.image());
            images.add(INSTANCE_LAYOUT_GUIDE, files.reference(entry.getPreviewId()+"-instance-guide", instanceGuide), instanceGuide);
        } else if (decorated) {
            images.add(FURNITURE_BINDING_GUIDE, bindingGuideUrl, bindingGuide.image());
        } else if (options.includePlan()) {
            images.add(sceneReference ? SEMANTIC_PLAN : CLEAN_PLAN, entry.getReferenceUrl(), planGuide.image());
        }
        references.put("planGuideUrl",entry.getReferenceUrl());
        var sceneManifest=spatial.manifest();
        sceneManifest.put("sceneId",entry.getPreviewId());
        if(selection.canvasRevision()!=null)sceneManifest.put("layoutRevision",selection.canvasRevision());
        sceneManifest.putObject("renderPolicy").put("lockArchitecture",true).put("lockFurnitureLayout",true)
            .put("lockSelectedProducts",true);
        references.set("spatialControl",sceneManifest);
        var guideLabels=references.putArray("guideLabels");
        for(var label:bindingGuide.labels())guideLabels.addObject().put("referenceId",label.referenceId()).put("furnitureId",label.furnitureId()).put("x",label.x()).put("y",label.y());
        references.put("version",options.concise()||options.promptExtend()?RenderGenerationOptions.EXPERIMENT_VERSION:RenderProductReferences.VERSION);
        references.set("items",products.manifest());references.set("productUnderstanding",products.understanding());
        var urls=references.putArray("sheetUrls");
        for (int index = 0; index < products.boards().size(); index++) {
            byte[] board = products.boards().get(index).bytes();
            String url = files.reference(entry.getPreviewId() + "-products-" + (index + 1), board);
            urls.add(url);
            images.addBoard(index, url, board);
        }
        if (plan.decorOrientationPlan()) images.add(SEMANTIC_PLAN, entry.getReferenceUrl(), planGuide.image());
        return products;
    }

    private void prepareDecoration(RenderPreview entry, SceneSelection selection, RenderPreviewRequest request,
                                   RenderSceneReference capture, ObjectNode references, RenderGenerationImages images) {
        String guideUrl = references.path("guideUrl").asText();
        references.put("version","decor-single-image-v1").put("sourceType","decoratedThreeScene")
            .put("submissionState","SUBMITTING").put("guideUrl",guideUrl);
        recordDecoration(references,selection,request);
        references.putArray("items");
        references.putArray("sheetUrls");
        images.add(DECORATED_THREE_SCENE, guideUrl, capture.png());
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
        RenderPreview saved = requireSavedPreview(projectId, previewId);
        if (access.isSystemAdminView() || managedDecor(saved)) return response(saved);
        return response(advance(projectId,previewId));
    }

    private RenderPreview requireSavedPreview(String projectId, String previewId) {
        var saved = previews.findByFloorAndId(projectId, previewId);
        if (saved == null) throw new BusinessException("效果预览不存在或不属于当前项目");
        return saved;
    }

    private boolean managedDecor(RenderPreview entry) {
        return "v1".equals(decode(entry.getSnapshotJson()).at("/renderProductReferences/decorWorkflow").asText());
    }

    void advanceDecor(String projectId,String previewId) {
        var saved = previews.findByFloorAndId(projectId,previewId);
        if (saved != null && managedDecor(saved)) advance(projectId,previewId);
    }

    private RenderPreview advance(String projectId, String previewId) {
        PollStart start=inTransaction(()->beginPoll(projectId,previewId));
        RenderPreview entry=start.entry();
        if(!start.poll())return downloads.resumeDownloadIfDue(entry, false, this::auditResult);

        try {
            var route = decode(entry.getSnapshotJson()).path("renderProductReferences").path("modelRoute");
            var client = models.polling(entry.getModel(), entry.getProviderBaseUrl(), route);
            var result = client.poll(entry.getProviderTaskId());
            if (result.requestId()!=null) entry.setProviderRequestId(result.requestId());
            if (result.deliveryType()==DeliveryType.REMOTE_URL && managedDecor(entry)) {
                updateTiming(entry,timing->timing.put("providerCompletedAt",System.currentTimeMillis()));
                return downloads.persistPolledDownload(entry,result.imageUrl(),start.startedAt(),this::auditResult);
            }
            applyResult(entry, client, result, true);
        } catch(RuntimeException error) { restorePoll(projectId,previewId,start);throw error; }
        entry.setUpdatedAt(LocalDateTime.now());
        RenderPreview finished=inTransaction(()->{
            RenderPreview current=previews.lock(projectId,previewId);
            if(current==null)throw new BusinessException("效果预览不存在或不属于当前项目");
            if (current!=entry && !ownsPoll(current,start)) return current;
            current.setStatus(entry.getStatus());current.setImageUrl(entry.getImageUrl());current.setErrorMessage(entry.getErrorMessage());
            current.setProviderRequestId(entry.getProviderRequestId());current.setSnapshotJson(entry.getSnapshotJson());current.setUpdatedAt(entry.getUpdatedAt());
            previews.update(current);return current;
        });
        if("SUCCEEDED".equals(finished.getStatus()) && ownsToken(finished,start))auditResult(finished);
        return finished;
    }

    private void applyResult(RenderPreview entry, RenderImageModel client, RenderImageModel.Result result, boolean poll) {
        switch (result.status()) {
            case PENDING, RUNNING -> {
                entry.setStatus(result.status().name());
                if (poll) updateTiming(entry, timing -> {
                    timing.put("lastPolledAt", System.currentTimeMillis());
                    if (result.status() == RenderImageModel.Status.RUNNING && !timing.has("firstRunningAt")) {
                        timing.put("firstRunningAt", System.currentTimeMillis());
                    }
                });
            }
            case SUCCEEDED -> {
                updateTiming(entry, timing -> timing.put("providerCompletedAt", System.currentTimeMillis()));
                switch (result.deliveryType()) {
                    case INLINE_PNG -> entry.setImageUrl(files.savePngResult(entry.getPreviewId(), result.png()));
                    case REMOTE_URL -> entry.setImageUrl(client.download(files, entry.getPreviewId(), result.imageUrl()));
                    case NONE -> {
                        failSubmission(entry, "生图任务已结束，但没有返回图片，请核对" + client.platform() + "请求记录");
                        return;
                    }
                }
                entry.setStatus("SUCCEEDED");
                entry.setErrorMessage(null);
                updateTiming(entry, timing -> timing.put("readyAt", System.currentTimeMillis()));
            }
            case UNKNOWN -> failSubmission(entry, client.platform() + "任务不存在或已过期，请核对任务记录后重新生成");
            case FAILED, CANCELED -> failSubmission(entry, "生图任务失败或被取消，请检查" + client.platform() + "任务详情、内容要求及额度后重试");
        }
    }

    private PollStart beginPoll(String projectId,String previewId) {
        RenderPreview entry=previews.lock(projectId,previewId);
        if(entry==null)throw new BusinessException("效果预览不存在或不属于当前项目");
        String status=entry.getStatus();
        if(!List.of("SUBMITTING","PENDING","RUNNING","POLLING").contains(status))return new PollStart(entry,false,null);
        if("POLLING".equals(status)&&entry.getUpdatedAt()!=null&&entry.getUpdatedAt().isAfter(LocalDateTime.now().minusMinutes(2)))return new PollStart(entry,false,null);
        var references = submissionReferences(entry);
        var timing = references.path("generationTiming");
        if (models.hasRetiredProtocol(decode(entry.getSnapshotJson()).at("/renderProductReferences/modelRoute"))) {
            failSubmission(entry, "原生图协议已停用，请选择当前可用模型重新生成");
        } else if(entry.getCreatedAt().isBefore(LocalDateTime.now().minusHours(23))) {
            failSubmission(entry, "任务已超过可查询时限，请重新生成");
        } else if (waiting(timing)) {
            if (System.currentTimeMillis() >= timing.path("queueDeadlineAt").asLong()) {
                failWaiting(entry, QUEUE_TIMEOUT);
            }
            return new PollStart(entry,false,null);
        } else if (references.has("decorInput")) {
            if (System.currentTimeMillis() >= timing.path("deadlineAt").asLong()) failWaiting(entry,"软装准备超时，请重新生成");
            return new PollStart(entry,false,null);
        } else if ("SUBMITTING".equals(references.path("submissionState").asText()) && submissionLeaseActive(entry, timing)) {
            return new PollStart(entry,false,null);
        } else if(entry.getProviderTaskId()==null) {
            String platform=models.platform(entry.getModel());
            failSubmission(entry,"提交结果未知，请核对"+platform+"请求记录后重试");
        } else {
            String previousStatus="POLLING".equals(status)?"RUNNING":status;
            entry.setStatus("POLLING");
            long started=System.currentTimeMillis();
            updateTiming(entry,values->values.put("lastPollStartedAt",started));
            entry.setUpdatedAt(LocalDateTime.now());previews.update(entry);
            return new PollStart(entry,true,previousStatus,started);
        }
        entry.setUpdatedAt(LocalDateTime.now());previews.update(entry);return new PollStart(entry,false,null);
    }

    private boolean submissionLeaseActive(RenderPreview entry, JsonNode timing) {
        long started = timing.path("executionStartedAt").asLong();
        if (started > 0) return System.currentTimeMillis() - started < TimeUnit.MINUTES.toMillis(models.leaseMinutes(entry.getModel()));
        LocalDateTime reservedAt=entry.getUpdatedAt()!=null?entry.getUpdatedAt():entry.getCreatedAt();
        return reservedAt!=null&&reservedAt.isAfter(LocalDateTime.now().minusMinutes(models.leaseMinutes(entry.getModel())));
    }

    private boolean ownsToken(RenderPreview current,PollStart start) {
        return decode(current.getSnapshotJson()).at("/renderProductReferences/generationTiming/lastPollStartedAt").asLong()==start.startedAt();
    }

    private boolean ownsPoll(RenderPreview current,PollStart start) {
        return current!=null && "POLLING".equals(current.getStatus()) && ownsToken(current,start);
    }

    private void restorePoll(String projectId,String previewId,PollStart start) {
        inTransaction(()->{
            RenderPreview current=previews.lock(projectId,previewId);
            if(ownsPoll(current,start)) { current.setStatus(start.previousStatus());current.setUpdatedAt(LocalDateTime.now());previews.update(current); }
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
        if (references instanceof ObjectNode visible) {
            if (supportsLocation(entry, references)) result.put("canRetryLocation", true);
            if (visible.get("modelRoute") instanceof ObjectNode route) {
                String gateway = new Connection(entry.getProviderBaseUrl(), null).gatewayHost();
                if (gateway != null) route.put("gatewayHost", gateway);
            }
            if ("v1".equals(visible.path("decorWorkflow").asText())) {
                var timing = visible.path("generationTiming");
                switch (entry.getStatus()) {
                    case "SUBMITTING" -> result.put("generationStage",waiting(timing) ? "QUEUED" : visible.has("decorInput") ? "PREPARING" : "GENERATING");
                    case "PENDING","RUNNING","POLLING" -> result.put("generationStage","GENERATING");
                    case "DOWNLOAD_PENDING","DOWNLOADING" -> result.put("generationStage","SAVING");
                }
            }
            visible.remove(List.of("promptMetadata","decorInput"));
        }
        if ("FAILED".equals(entry.getStatus()) && references != null
            && "DOWNLOAD".equals(references.at("/generationTiming/failureStage").asText())) result.put("failureStage", "DOWNLOAD");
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
        JsonNode option = historicalOption(entry, references);
        if (!option.isNull()) result.set("modelOption", option);
        if ("SUCCEEDED".equals(entry.getStatus()) && references instanceof ObjectNode visible) {
            boolean recent = entry.getUpdatedAt() != null && entry.getUpdatedAt().isAfter(LocalDateTime.now().minusMinutes(11));
            if (visible.has("qualityRun")) {
                if (active(visible.path("qualityRun"))) result.put("auditPending", true);
                else result.set("qualityAudit", unavailableAudit(visible.path("qualityRun"), "TIMEOUT"));
            } else if (!"product-hotspots-v2".equals(visible.at("/productHotspots/version").asText())
                && (option.at("/capabilities/background").asBoolean() || result.path("preserveLayout").asBoolean() || visible.has("productHotspots"))
                && recent && !visible.has("locationRun") && !visible.has("locationError") && needsAudit(entry, visible)) result.put("auditPending", true);
            boolean pending = "PENDING".equals(visible.at("/productHotspots/status").asText());
            if (active(visible.path("locationRun")) || !visible.has("locationRun") && pending && recent) {
                result.put("locationPending", true);
                if (!visible.has("locationRun") && pending && !visible.has("qualityAudit") && !visible.has("qualityRun")) result.put("auditPending", true);
            }
            else if (pending || visible.has("locationRun")) {
                if (pending) visible.set("productHotspots", RenderProductHotspotService.unavailable((ObjectNode)visible.get("productHotspots"), "TIMEOUT"));
                result.put("locationError", "TIMEOUT");
            } else if (visible.has("locationError")) result.set("locationError", visible.get("locationError"));
            boolean qualityPending = result.path("auditPending").asBoolean()
                && (active(visible.path("qualityRun")) || !visible.has("qualityAudit"));
            result.put("qualityAuditPending", qualityPending);
            if (supportsQualityAudit(entry, visible) && !qualityPending
                && retryableQualityAudit(result.path("qualityAudit"))) result.put("canRetryQualityAudit", true);
        }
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

    private JsonNode historicalOption(RenderPreview entry, JsonNode references) {
        if (references != null && references.hasNonNull("modelOption")) return references.path("modelOption");
        return json.valueToTree(models.historicalOption(entry.getModel()));
    }

    private record VisionRun(String projectId, String previewId, String imageUrl, String contentHash, String renderModelId,
                             String id, long deadline, ObjectNode stored, ObjectNode references, ObjectNode pending) {}

    private static boolean active(JsonNode run) {
        return run.path("deadline").asLong() > System.currentTimeMillis();
    }

    private static boolean supportsLocation(RenderPreview entry, JsonNode references) {
        return "SUCCEEDED".equals(entry.getStatus()) && entry.getImageUrl() != null && !entry.getImageUrl().isBlank()
            && !references.path("bindingGuideUrl").asText("").isBlank() && references.path("furnitureBindings").isArray()
            && !references.path("furnitureBindings").isEmpty() && !references.hasNonNull("layoutSafeImageUrl")
            && !references.path("preserveLayout").asBoolean() && isLocationSource(entry.getModel(),references);
    }

    private static boolean isLocationSource(String model, JsonNode references) {
        var name = references.at("/modelRoute/modelName");
        var mode = references.at("/promptMetadata/mode");
        if (!name.isMissingNode() && !"gemini-nano-banana-3".equals(name.asText())) return false;
        if (!mode.isMissingNode() && !"DECOR_PRODUCTS".equals(mode.asText())) return false;
        if (!name.isMissingNode() && !mode.isMissingNode()) return true;
        if (!"gemini-nano-banana-3".equals(model) || !references.path("decoration").isObject()
            || !"decoratedThreeScene".equals(references.path("sourceType").asText())) return false;
        var roles = new HashSet<String>();
        for (var image : references.path("generationImages")) {
            String url = image.path("url").asText("");
            String role = image.path("role").asText();
            if (url.isBlank()) continue;
            if ("FURNITURE_BINDING_GUIDE".equals(role) && !url.equals(references.path("bindingGuideUrl").asText())) return false;
            roles.add(role);
        }
        return roles.containsAll(List.of("DECORATED_THREE_SCENE","FURNITURE_BINDING_GUIDE","PRODUCT_BOARD"));
    }

    private static boolean supportsQualityAudit(RenderPreview entry, JsonNode references) {
        return "SUCCEEDED".equals(entry.getStatus()) && entry.getImageUrl() != null && !entry.getImageUrl().isBlank()
            && hasAuditBindings(references) && !auditGuide(references).isBlank() && references.path("items").isArray()
            && (references.path("items").isEmpty() || !references.path("sheetUrls").isEmpty());
    }

    private static boolean retryableQualityAudit(JsonNode audit) {
        return !audit.isObject() || "UNAVAILABLE".equals(audit.path("status").asText());
    }

    private static boolean hasAuditBindings(JsonNode references) {
        return List.of("furniture-product-v1","furniture-product-v2").contains(references.path("bindingVersion").asText());
    }

    private static String auditGuide(JsonNode references) {
        return references.path("bindingGuideUrl").asText(references.path("guideUrl").asText());
    }

    public ObjectNode retryLocation(String projectId, String previewId) {
        project(projectId); id(previewId, "预览 ID");
        access.requireFloorPermission(projectId, OfficeProjectPermission.EDIT);
        startVision(projectId, previewId, null);
        return response(requireSavedPreview(projectId, previewId));
    }

    public ObjectNode retryQualityAudit(String projectId, String previewId) {
        project(projectId); id(previewId, "预览 ID");
        access.requireFloorPermission(projectId, OfficeProjectPermission.EDIT);
        enqueueVision(claimQualityAudit(projectId, previewId, null), false);
        return response(requireSavedPreview(projectId, previewId));
    }

    private ObjectNode retryTargets(ObjectNode stored, ObjectNode references) {
        var bindings = RenderFurnitureBindings.from(stored);
        var saved = references.path("furnitureBindings");
        var invalid = new BusinessException("原家具绑定不完整，无法重新定位");
        if (bindings.items().size() != saved.size() || bindings.selectedProducts().isEmpty()) throw invalid;
        var projections = new HashMap<String,JsonNode>();
        for (var item : references.at("/productHotspots/items")) {
            if (item.hasNonNull("projectedBbox1000")) projections.put(item.path("furnitureId").asText(), item.get("projectedBbox1000"));
        }
        var inputs = new ArrayList<RenderPreviewRequest.SceneReference.InstanceProjection>();
        for (int index = 0; index < saved.size(); index++) {
            var binding = bindings.items().get(index);
            var original = saved.get(index);
            if (!binding.furnitureId().equals(original.path("furnitureId").asText()) || !binding.referenceId().equals(original.path("referenceId").asText())
                || !binding.productId().equals(original.path("productId").asText()) || !binding.productReferenceId().equals(original.path("productReferenceId").asText())) throw invalid;
            var box = projections.get(binding.furnitureId());
            inputs.add(new RenderPreviewRequest.SceneReference.InstanceProjection(binding.furnitureId(), box == null ? "NOT_VISIBLE" : "VISIBLE", box));
        }
        return RenderProductHotspotService.prepare(bindings, inputs);
    }

    private void startVision(String projectId, String previewId, RenderPreview initial) {
        var task = inTransaction(() -> {
            var current = previews.lock(projectId, previewId);
            if (current == null) {
                if (initial != null) return null;
                throw new BusinessException("效果预览不存在或不属于当前项目");
            }
            var stored = (ObjectNode)decode(current.getSnapshotJson());
            if (!(stored.get("renderProductReferences") instanceof ObjectNode references) || !supportsLocation(current, references)) {
                if (initial != null) return null;
                throw new BusinessException("该效果图缺少原始资料或不支持重新定位");
            }
            ObjectNode pending;
            if (initial != null) {
                if (!sameCompletedImage(current, initial.getImageUrl(), initial.getContentHash())
                    || references.has("locationRun") || !"PENDING".equals(references.at("/productHotspots/status").asText())) return null;
                pending = (ObjectNode)references.get("productHotspots");
            } else {
                if (active(references.path("locationRun")) || !references.has("locationRun") && "PENDING".equals(references.at("/productHotspots/status").asText())
                    && current.getUpdatedAt() != null && current.getUpdatedAt().isAfter(LocalDateTime.now().minusMinutes(11)))
                    throw new BusinessException(409, "商品正在定位，请稍后刷新记录");
                pending = retryTargets(stored, references);
                if (!references.has("productHotspots") || "PENDING".equals(references.at("/productHotspots/status").asText())) references.set("productHotspots", pending);
            }
            String batch = UUID.randomUUID().toString();
            long deadline = System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(11);
            references.putObject("locationRun").put("id", batch).put("deadline", deadline);
            if (initial != null && supportsQualityAudit(current, references) && !references.has("qualityAudit") && !references.has("qualityRun"))
                recordQualityRun(references, batch, deadline);
            references.remove("locationError");
            current.setSnapshotJson(encode(stored));
            current.setUpdatedAt(LocalDateTime.now());
            previews.updateSnapshot(current);
            return new VisionRun(projectId, previewId, current.getImageUrl(), current.getContentHash(), current.getModel(),
                batch, deadline, stored, references, pending);
        });
        if (task == null) return;
        enqueueVision(task, true);
        if (initial != null && task.id().equals(task.references().at("/qualityRun/id").asText())) enqueueVision(task, false);
    }

    private VisionRun claimQualityAudit(String projectId, String previewId, RenderPreview initial) {
        return inTransaction(() -> {
            var current = previews.lock(projectId, previewId);
            if (current == null) {
                if (initial != null) return null;
                throw new BusinessException("效果预览不存在或不属于当前项目");
            }
            var stored = (ObjectNode)decode(current.getSnapshotJson());
            if (!(stored.get("renderProductReferences") instanceof ObjectNode references) || !supportsQualityAudit(current, references)) {
                if (initial != null) return null;
                throw new BusinessException("该效果图缺少原始资料或不支持重新审核");
            }
            if (initial != null) {
                if (!sameCompletedImage(current, initial.getImageUrl(), initial.getContentHash())
                    || references.has("qualityRun") || references.has("qualityAudit")) return null;
            } else {
                if (active(references.path("qualityRun"))) throw new BusinessException(409, "效果图正在审核，请稍后刷新记录");
                if (!retryableQualityAudit(references.path("qualityAudit"))) throw new BusinessException("该效果图已有审核结论");
            }
            String batch = UUID.randomUUID().toString();
            long deadline = System.currentTimeMillis() + TimeUnit.MINUTES.toMillis(11);
            recordQualityRun(references, batch, deadline);
            current.setSnapshotJson(encode(stored));
            current.setUpdatedAt(LocalDateTime.now());
            previews.updateSnapshot(current);
            return new VisionRun(projectId, previewId, current.getImageUrl(), current.getContentHash(), current.getModel(),
                batch, deadline, stored, references, null);
        });
    }

    private void recordQualityRun(ObjectNode references, String id, long deadline) {
        var run = references.putObject("qualityRun").put("id", id).put("deadline", deadline);
        var route = productAudit.route();
        if (route != null) run.set("route", route);
    }

    private ObjectNode unavailableAudit(JsonNode run, String code) {
        var outcome = productAudit.unavailable().deepCopy().put("failureCode", code);
        if (run.has("route")) outcome.set("route", run.get("route"));
        return outcome;
    }

    private void enqueueVision(VisionRun task, boolean location) {
        try {
            visionTasks.executeJob(() -> runVision(task, location));
        } catch (java.util.concurrent.RejectedExecutionException rejected) {
            saveVision(task, location, visionUnavailable(task, location, "QUEUE_FULL"));
        }
    }

    private void runVision(VisionRun task, boolean location) {
        var current = previews.findByFloorAndId(task.projectId(), task.previewId());
        String key = location ? "locationRun" : "qualityRun";
        if (!sameCompletedImage(current, task.imageUrl(), task.contentHash())) return;
        if (!ownsVisionRun(decode(current.getSnapshotJson()).path("renderProductReferences").path(key), task)) return;
        ObjectNode result;
        try {
            var references = task.references();
            if (location) {
                result = productLocation.locate(task.pending(), () -> files.read(task.imageUrl()),
                    () -> files.read(references.path("bindingGuideUrl").asText()), task.deadline(), task.renderModelId());
            } else {
                var image = files.read(task.imageUrl());
                List<byte[]> boards = new ArrayList<>();
                for (var url : references.path("sheetUrls")) boards.add(files.read(url.asText()));
                boolean freeCamera = RenderPreviewScene.AUTOMATIC_VIEW.equals(current.getView())
                    && !references.path("preserveLayout").asBoolean() && !references.has("decoration");
                result = productAudit.audit(image, files.read(auditGuide(references)), boards, RenderFurnitureBindings.from(task.stored()),
                    (ArrayNode)references.path("items"), references.path("layoutContext"), freeCamera);
            }
        } catch (RuntimeException failure) {
            log.warn("{} unavailable for {} ({})", location ? "Location" : "Audit", task.previewId(), failure.getClass().getSimpleName());
            result = visionUnavailable(task, location, "UNAVAILABLE");
        }
        saveVision(task, location, result);
    }

    private ObjectNode visionUnavailable(VisionRun task, boolean location, String code) {
        return location ? RenderProductHotspotService.unavailable(task.pending(), code)
            : unavailableAudit(task.references().path("qualityRun"), code);
    }

    private static boolean ownsVisionRun(JsonNode run, VisionRun task) {
        return task.id().equals(run.path("id").asText()) && active(run);
    }

    private void saveVision(VisionRun task, boolean location, ObjectNode outcome) {
        inTransaction(() -> {
            var current = previews.lock(task.projectId(), task.previewId());
            if (!sameCompletedImage(current, task.imageUrl(), task.contentHash())) return null;
            var latest = (ObjectNode)decode(current.getSnapshotJson());
            String key = location ? "locationRun" : "qualityRun";
            if (!(latest.get("renderProductReferences") instanceof ObjectNode target) || !ownsVisionRun(target.path(key), task)) return null;
            target.remove(key);
            if (!location) {
                if (target.path("qualityAudit").equals(task.references().path("qualityAudit"))) {
                    target.set("qualityAudit", outcome);
                    if (layoutAuditsPassed(target)) target.remove(List.of("layoutSafeImageUrl", "layoutSafeTone"));
                }
            }
            else {
                var old = target.path("productHotspots");
                boolean retain = old.path("locatedCount").asInt() + old.path("candidateCount").asInt() > 0;
                outcome.put("batchId", task.id());
                if ("UNAVAILABLE".equals(outcome.path("status").asText())) {
                    target.put("locationError", outcome.path("reason").asText("NO_BOXES"));
                    target.set(retain ? "failedLocation" : "productHotspots", outcome);
                } else {
                    if (retain) target.set("previousProductHotspots", old);
                    target.set("productHotspots", outcome);
                    target.remove("failedLocation");
                }
            }
            current.setSnapshotJson(encode(latest));
            current.setUpdatedAt(LocalDateTime.now());
            previews.updateSnapshot(current);
            return null;
        });
    }

    private void auditResult(RenderPreview entry) {
        var initialReferences = decode(entry.getSnapshotJson()).path("renderProductReferences");
        if (!needsAudit(entry, initialReferences)) return;
        if (initialReferences.get("productHotspots") instanceof ObjectNode pending && "PENDING".equals(pending.path("status").asText())) {
            if ("product-hotspots-v2".equals(pending.path("version").asText())) startVision(entry.getProjectId(), entry.getPreviewId(), entry);
            return;
        }
        var task = claimQualityAudit(entry.getProjectId(), entry.getPreviewId(), entry);
        if (task != null) runVision(task, false);
        var refreshed = previews.findByFloorAndId(entry.getProjectId(), entry.getPreviewId());
        if (!sameCompletedImage(refreshed, entry.getImageUrl(), entry.getContentHash())) return;
        entry.setSnapshotJson(refreshed.getSnapshotJson());
        entry.setUpdatedAt(refreshed.getUpdatedAt());
        var stored = decode(entry.getSnapshotJson());
        var references = stored.path("renderProductReferences");
        var updates = json.createObjectNode();
        boolean preserve = references.path("preserveLayout").asBoolean();
        JsonNode instance = references.path("instanceAudit");
        if (preserve && !instance.isObject()) {
            instance = inspectInstances(entry, stored, true);
            updates.set("instanceAudit", instance);
        }
        if (preserve && (!auditPassed(instance) || !auditPassed(references.path("qualityAudit")))) {
            String guide=references.path("guideUrl").asText();
            try {
                byte[] safe=RenderLayoutTone.apply(files.read(guide),files.read(entry.getImageUrl()));
                updates.put("layoutSafeImageUrl",files.reference(entry.getPreviewId()+"-layout-safe",safe)).put("layoutSafeTone",true);
            } catch(BusinessException unavailable) { updates.put("layoutSafeImageUrl",guide).put("layoutSafeTone",false); }
        }
        if (!RenderPreviewScene.AUTOMATIC_VIEW.equals(entry.getView()) && !references.has("geometryAudit") && references.has("spatialControl")) try {
            var spatial=RenderSpatialControl.prepare(stored,RenderFurnitureBindings.from(stored));
            updates.set("geometryAudit",geometryAudit.audit(files.read(entry.getImageUrl()),files.read(references.path("guideUrl").asText(references.path("bindingGuideUrl").asText())),files.read(references.path("planGuideUrl").asText()),spatial));
        } catch(BusinessException e) { updates.set("geometryAudit",geometryAudit.unavailable()); }
        if (updates.isEmpty()) return;
        inTransaction(() -> {
            var current = previews.lock(entry.getProjectId(), entry.getPreviewId());
            if (!sameCompletedImage(current, entry.getImageUrl(), entry.getContentHash())) return null;
            var latest = (ObjectNode)decode(current.getSnapshotJson());
            if (!(latest.get("renderProductReferences") instanceof ObjectNode target)) return null;
            mergeAudit(target, references, updates);
            current.setSnapshotJson(encode(latest));
            current.setUpdatedAt(LocalDateTime.now());
            previews.updateSnapshot(current);
            entry.setSnapshotJson(current.getSnapshotJson());
            entry.setUpdatedAt(current.getUpdatedAt());
            return null;
        });
    }

    static void mergeAudit(ObjectNode target, JsonNode original, ObjectNode audited) {
        boolean unchanged = true;
        for (String field : List.of("qualityAudit","instanceAudit","geometryAudit")) {
            if (!target.path(field).equals(original.path(field))) {
                if (!field.equals("geometryAudit")) unchanged = false;
            } else if (audited.has(field) && !original.has(field)) target.set(field,audited.get(field));
        }
        if (unchanged && audited.has("layoutSafeImageUrl") && !original.has("layoutSafeImageUrl")
            && !target.has("layoutSafeImageUrl") && !target.has("layoutSafeTone") && !layoutAuditsPassed(target)) {
            target.set("layoutSafeImageUrl",audited.get("layoutSafeImageUrl"));
            target.set("layoutSafeTone",audited.get("layoutSafeTone"));
        }
    }

    private static boolean sameCompletedImage(RenderPreview current, String imageUrl, String contentHash) {
        return current != null && "SUCCEEDED".equals(current.getStatus()) && Objects.equals(current.getImageUrl(), imageUrl)
            && Objects.equals(current.getContentHash(), contentHash);
    }

    private static boolean auditPassed(JsonNode audit) {
        return "PASS".equals(audit.path("status").asText());
    }

    private static boolean layoutAuditsPassed(JsonNode references) {
        return auditPassed(references.path("qualityAudit")) && auditPassed(references.path("instanceAudit"));
    }

    private boolean needsAudit(RenderPreview entry,JsonNode references) {
        return hasAuditBindings(references)
            && (!references.has("qualityAudit") || references.path("preserveLayout").asBoolean()&&!references.has("instanceAudit") || !RenderPreviewScene.AUTOMATIC_VIEW.equals(entry.getView())
                &&references.has("spatialControl")&&!references.has("geometryAudit"));
    }

    public ObjectNode reviewInstances(String floorId,String previewId) {
        project(floorId);id(previewId,"预览 ID");access.requireFloorAccess(floorId);
        RenderPreview entry=previews.findByFloorAndId(floorId,previewId);
        if(entry==null || !"SUCCEEDED".equals(entry.getStatus())) {
            throw new BusinessException("请选择已经生成的效果图");
        }
        JsonNode stored=decode(entry.getSnapshotJson());
        JsonNode references=stored.path("renderProductReferences");
        if (!historicalOption(entry, references).path("capabilities").path("instanceAudit").asBoolean()) {
            throw new BusinessException("此效果图不支持逐件审核");
        }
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
    private record PollStart(RenderPreview entry,boolean poll,String previousStatus,long startedAt) {
        PollStart(RenderPreview entry,boolean poll,String previousStatus) { this(entry,poll,previousStatus,0); }
    }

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
    private void requireSameRequest(RenderPreview previous,RenderPreviewRequest request,Map<String,Object> content) {
        if(!compatibleContentHashes(request,content,contentHash(content)).contains(previous.getContentHash())) {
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
