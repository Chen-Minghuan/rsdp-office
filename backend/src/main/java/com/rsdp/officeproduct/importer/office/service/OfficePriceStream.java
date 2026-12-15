package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.event.TransactionalEventListener;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.LocalDateTime;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** 单实例项目清单订阅。只传失效信号，浏览器按自己的登录会话重新读取楼层商品。 */
@Component
@RequiredArgsConstructor
@Slf4j
public class OfficePriceStream {
    private final JdbcTemplate jdbc;
    private final Set<Subscription> subscriptions = ConcurrentHashMap.newKeySet();

    record Change(String projectId, String workspaceId) {
        static Change project(String id) { return new Change(id, null); }
        static Change workspace(String id) { return new Change(null, id); }
    }

    private record Subscription(String projectId, String workspaceId, String sessionId, SseEmitter emitter) {}

    public SseEmitter subscribe(String projectId, String sessionId) {
        String workspaceId = sessionId == null ? null : authorizedWorkspace(projectId, sessionId);
        if (workspaceId == null) throw new AccessDeniedException("无权订阅该项目清单");
        var emitter = new SseEmitter(30 * 60_000L);
        var subscription = new Subscription(projectId, workspaceId, sessionId, emitter);
        emitter.onCompletion(() -> subscriptions.remove(subscription));
        emitter.onError(error -> subscriptions.remove(subscription));
        emitter.onTimeout(() -> close(subscription));
        subscriptions.add(subscription);
        send(subscription, SseEmitter.event().reconnectTime(3000).comment("connected"));
        return emitter;
    }

    // 长连接不能沿用建连时的角色。发信号前复核原会话、经销区以及当前的项目查看权。
    private String authorizedWorkspace(String projectId, String sessionId) {
        return jdbc.query("""
            select w.workspace_id
            from office_user_session s join office_user u on u.user_id = s.user_id
            join office_workspace w on w.workspace_id = u.workspace_id
            join office_design_project p on p.workspace_id = w.workspace_id
            where s.session_id = ? and s.expires_at > ? and p.project_id = ?
              and w.workspace_type = 'DEALER' and u.status = 'active' and not u.is_system_admin
              and ((u.role = 'DEALER' and w.owner_user_id = u.user_id)
                or (u.role = 'USER' and (u.source is null or u.source = 'DEALER_STAFF') and exists (
                    select 1 from office_project_member m where m.project_id = p.project_id
                      and m.user_id = u.user_id and (m.permission_flags & 1) = 1)))
            """, (r, n) -> r.getString(1), sessionId, LocalDateTime.now(), projectId)
            .stream().findFirst().orElse(null);
    }

    /** 默认 AFTER_COMMIT，回滚不广播。网络写入不占用保存请求的线程或数据库事务。 */
    @TransactionalEventListener
    public void changed(Change change) {
        for (var sub : subscriptions) {
            if (!sub.projectId().equals(change.projectId()) && !sub.workspaceId().equals(change.workspaceId())) continue;
            Thread.startVirtualThread(() -> {
                try {
                    if (!sub.workspaceId().equals(authorizedWorkspace(sub.projectId(), sub.sessionId()))) {
                        close(sub);
                        return;
                    }
                    send(sub, SseEmitter.event().name("price-changed").data("1"));
                } catch (RuntimeException error) {
                    log.warn("清单订阅权限核验失败，关闭连接", error);
                    close(sub);
                }
            });
        }
    }

    @Scheduled(fixedDelay = 20_000)
    public void heartbeat() {
        for (var sub : subscriptions) {
            Thread.startVirtualThread(() -> send(sub, SseEmitter.event().comment("keepalive")));
        }
    }

    private void send(Subscription sub, SseEmitter.SseEventBuilder event) {
        if (!subscriptions.contains(sub)) return;
        try {
            sub.emitter().send(event);
        } catch (IOException | IllegalStateException disconnected) {
            subscriptions.remove(sub);
        }
    }

    private void close(Subscription sub) {
        if (subscriptions.remove(sub)) sub.emitter().complete();
    }
}
