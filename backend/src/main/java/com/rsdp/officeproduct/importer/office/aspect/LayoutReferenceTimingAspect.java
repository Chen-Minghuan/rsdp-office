package com.rsdp.officeproduct.importer.office.aspect;

import jakarta.servlet.http.HttpServletResponse;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/** 参考图布局识别接口的 AOP 端到端耗时切面，不侵入 Controller / Service 业务逻辑。 */
@Slf4j
@Aspect
@Component
public class LayoutReferenceTimingAspect {

    public static final String ELAPSED_HEADER = "X-Layout-Reference-Elapsed-Ms";

    @Around("execution(* com.rsdp.officeproduct.importer.office.controller.OfficeLayoutReferenceController.recognize(..))"
        + " || execution(* com.rsdp.officeproduct.importer.office.controller.OfficeLayoutReferenceController.source(..))")
    public Object timeRecognize(ProceedingJoinPoint joinPoint) throws Throwable {
        long startedAt = System.nanoTime();
        String methodName = joinPoint.getSignature() != null ? joinPoint.getSignature().getName() : "unknown";
        Object[] args = joinPoint.getArgs();
        String floorId = args.length > 0 && args[0] != null ? String.valueOf(args[0]) : "";
        String modelName = "recognize".equals(methodName) && args.length > 6 && args[6] != null && !String.valueOf(args[6]).isBlank()
            ? String.valueOf(args[6]) : ("recognize".equals(methodName) ? "default" : "-");
        String status = "OK";
        try {
            return joinPoint.proceed();
        } catch (Throwable ex) {
            status = "FAILED";
            throw ex;
        } finally {
            long elapsedMs = Math.max(0L, (System.nanoTime() - startedAt) / 1_000_000L);
            if (RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs) {
                HttpServletResponse response = attrs.getResponse();
                if (response != null && !response.isCommitted()) {
                    response.setHeader(ELAPSED_HEADER, String.valueOf(elapsedMs));
                }
            }
            log.info("[AOP 耗时] OfficeLayoutReferenceController.{} floorId={}, model={}, status={}, elapsedMs={}ms",
                methodName, floorId, modelName, status, elapsedMs);
        }
    }
}
