package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.office.entity.RenderPreview;
import com.rsdp.officeproduct.importer.office.mapper.RenderPreviewMapper;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles;
import com.rsdp.officeproduct.importer.service.RenderPreviewFiles.DownloadFailure;
import com.rsdp.officeproduct.importer.service.render.RenderImageModel;
import com.rsdp.officeproduct.importer.service.render.RenderImageModelResolver;
import com.rsdp.officeproduct.importer.service.render.RenderTaskScheduler;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionOperations;

import java.time.LocalDateTime;
import java.util.UUID;
import java.util.function.Consumer;

@Service
@RequiredArgsConstructor
class RenderPreviewDownloads {
    private static final int[] BACKOFF_SECONDS = {5, 15, 30};
    private static final String PENDING = "DOWNLOAD_PENDING";
    private static final String DOWNLOADING = "DOWNLOADING";
    private static final String FINAL_MESSAGE = "平台已返回生成结果，但图片未能保存。请先核对平台记录，重新生成可能产生额外费用。";
    private final RenderPreviewMapper previews;
    private final RenderImageModelResolver models;
    private final RenderTaskScheduler scheduler;
    private final RenderPreviewFiles files;
    private final ObjectMapper json;
    private final TransactionOperations transactions;

    private record Claim(String projectId, String previewId, String token, int attempts) {}
    private record Download(RenderImageModel client, RenderPreview entry) {}

    RenderPreview persistDownloadPending(RenderPreview submitted, String url, Consumer<RenderPreview> audit) {
        return persistDownload(submitted,url,null,audit);
    }

    RenderPreview persistPolledDownload(RenderPreview polled, String url, long pollStartedAt, Consumer<RenderPreview> audit) {
        return persistDownload(polled,url,pollStartedAt,audit);
    }

    private RenderPreview persistDownload(RenderPreview submitted, String url, Long pollStartedAt, Consumer<RenderPreview> audit) {
        RenderPreview saved = transactions.execute(transaction -> {
            var current = previews.lock(submitted.getProjectId(), submitted.getPreviewId());
            if (current == null) return null;
            if (pollStartedAt!=null) {
                if (!"POLLING".equals(current.getStatus()) || snapshot(current)
                    .at("/renderProductReferences/generationTiming/lastPollStartedAt").asLong()!=pollStartedAt) return current;
            } else if (!"SUBMITTING".equals(current.getStatus())) return current;
            current.setProviderRequestId(submitted.getProviderRequestId());
            current.setProviderImageUrl(url);
            current.setSnapshotJson(submitted.getSnapshotJson());
            current.setStatus(PENDING);
            current.setNextDownloadAt(LocalDateTime.now());
            save(current);
            return current;
        });
        if (saved == null || !PENDING.equals(saved.getStatus())) return saved;
        return resumeDownloadIfDue(saved, true, audit);
    }

    RenderPreview resumeDownloadIfDue(RenderPreview entry, boolean inline, Consumer<RenderPreview> audit) {
        if (!due(entry, LocalDateTime.now())) return entry;
        Claim claim = transactions.execute(transaction -> claimDownload(entry.getProjectId(), entry.getPreviewId()));
        if (claim != null) {
            if (inline) executeDownload(claim, audit);
            else scheduler.schedule(entry.getModel(), claim.previewId(), System.currentTimeMillis() + 30_000,
                () -> executeDownload(claim, audit), reason -> releaseRejected(claim));
        }
        var current = previews.findByFloorAndId(entry.getProjectId(), entry.getPreviewId());
        if (current == null) throw new BusinessException("效果预览不存在或不属于当前项目");
        return current;
    }

    private boolean due(RenderPreview entry, LocalDateTime now) {
        if (DOWNLOADING.equals(entry.getStatus())) return !leased(entry, now);
        return PENDING.equals(entry.getStatus()) && (expired(entry, now) || entry.getNextDownloadAt() == null
            || !entry.getNextDownloadAt().isAfter(now));
    }

    private boolean expired(RenderPreview entry, LocalDateTime now) {
        return !entry.getCreatedAt().plusHours(23).isAfter(now);
    }

    private boolean leased(RenderPreview entry, LocalDateTime now) {
        return entry.getDownloadLeaseUntil() != null && entry.getDownloadLeaseUntil().isAfter(now);
    }

    private Claim claimDownload(String projectId, String previewId) {
        var current = previews.lock(projectId, previewId);
        var now = LocalDateTime.now();
        if (current == null || !due(current, now)) return null;
        if (expired(current, now) || current.getDownloadAttempts() > BACKOFF_SECONDS.length) {
            fail(current, "下载已超过时限或次数上限。");
            return null;
        }
        current.setStatus(DOWNLOADING);
        current.setDownloadToken(UUID.randomUUID().toString());
        current.setDownloadLeaseUntil(now.plusMinutes(2));
        current.setNextDownloadAt(null);
        current.setErrorMessage(null);
        save(current);
        return new Claim(projectId, previewId, current.getDownloadToken(), current.getDownloadAttempts());
    }

    private RenderPreview lockOwner(Claim claim) {
        var current = previews.lock(claim.projectId(), claim.previewId());
        return current != null && DOWNLOADING.equals(current.getStatus()) && claim.token().equals(current.getDownloadToken())
            && leased(current, LocalDateTime.now()) ? current : null;
    }

    private void releaseRejected(Claim claim) {
        transactions.execute(transaction -> {
            var current = lockOwner(claim);
            if (current != null && current.getDownloadAttempts() == claim.attempts()) {
                defer(current, 5, "下载任务较多，稍后将自动重试");
            }
            return null;
        });
    }

    private Download beginAttempt(Claim claim) {
        var current = lockOwner(claim);
        if (current == null || current.getDownloadAttempts() != claim.attempts()) return null;
        if (expired(current, LocalDateTime.now())) {
            fail(current, "下载已超过时限。");
            return null;
        }
        if (current.getProviderImageUrl() == null || current.getProviderImageUrl().isBlank()) {
            fail(current, "下载地址缺失。");
            return null;
        }
        RenderImageModel client;
        try {
            var references = snapshot(current).path("renderProductReferences");
            var route = references.path("modelRoute");
            client = current.getProviderTaskId()!=null && "v1".equals(references.path("decorWorkflow").asText())
                ? models.polling(current.getModel(),current.getProviderBaseUrl(),route)
                : models.download(current.getModel(), current.getProviderBaseUrl(), route);
        } catch (BusinessException invalid) {
            fail(current, "请核对生图模型和下载配置。");
            return null;
        }
        current.setDownloadAttempts(current.getDownloadAttempts() + 1);
        current.setDownloadLeaseUntil(LocalDateTime.now().plusMinutes(2));
        save(current);
        return new Download(client, current);
    }

    private void executeDownload(Claim claim, Consumer<RenderPreview> audit) {
        var attempt = transactions.execute(transaction -> beginAttempt(claim));
        if (attempt == null) return;
        RenderPreview completed;
        try {
            attempt.client().download(files, claim.token(), attempt.entry().getProviderImageUrl());
            completed = transactions.execute(transaction -> completeDownload(claim));
        } catch (DownloadFailure failure) {
            handleDownloadFailure(claim, failure);
            return;
        } finally {
            files.discardDownload(claim.token());
        }
        if (completed != null) audit.accept(completed);
    }

    private RenderPreview completeDownload(Claim claim) {
        var current = lockOwner(claim);
        if (current == null) return null;
        current.setImageUrl(files.publishDownload(claim.token(), claim.previewId()));
        current.setStatus("SUCCEEDED");
        current.setErrorMessage(null);
        finish(current, "readyAt");
        return current;
    }

    private void handleDownloadFailure(Claim claim, DownloadFailure failure) {
        transactions.execute(transaction -> {
            var current = lockOwner(claim);
            if (current == null) return null;
            int attempts = current.getDownloadAttempts();
            if (failure.retryable() && attempts <= BACKOFF_SECONDS.length && !expired(current, LocalDateTime.now())) {
                defer(current, BACKOFF_SECONDS[attempts - 1], "图片暂未下载成功，将自动重试，无需重新生成。");
            } else {
                fail(current, failure.retryable() ? "" : failure.getMessage() + "。");
            }
            return null;
        });
    }

    private void defer(RenderPreview entry, int seconds, String message) {
        entry.setStatus(PENDING);
        entry.setErrorMessage(message);
        entry.setNextDownloadAt(LocalDateTime.now().plusSeconds(seconds));
        entry.setDownloadLeaseUntil(null);
        entry.setDownloadToken(null);
        save(entry);
    }

    private void fail(RenderPreview entry, String reason) {
        entry.setStatus("FAILED");
        entry.setErrorMessage(reason + FINAL_MESSAGE);
        finish(entry, "failedAt");
    }

    private void finish(RenderPreview entry, String timestamp) {
        var stored = snapshot(entry);
        var timing = stored.withObject("/renderProductReferences/generationTiming");
        timing.put(timestamp, System.currentTimeMillis());
        if ("FAILED".equals(entry.getStatus())) timing.put("failureStage", "DOWNLOAD");
        entry.setSnapshotJson(stored.toString());
        entry.setProviderImageUrl(null);
        entry.setNextDownloadAt(null);
        entry.setDownloadLeaseUntil(null);
        entry.setDownloadToken(null);
        save(entry);
    }

    private ObjectNode snapshot(RenderPreview entry) {
        try { return json.readValue(entry.getSnapshotJson(), ObjectNode.class); }
        catch (JsonProcessingException invalid) { throw new BusinessException("效果预览快照无法读取"); }
    }

    private void save(RenderPreview entry) {
        entry.setUpdatedAt(LocalDateTime.now());
        if (previews.update(entry) != 1) throw new BusinessException("效果图下载状态保存失败，请核对平台记录");
    }
}
