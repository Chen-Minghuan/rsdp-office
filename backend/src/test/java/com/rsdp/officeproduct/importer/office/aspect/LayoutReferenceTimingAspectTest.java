package com.rsdp.officeproduct.importer.office.aspect;

import org.aspectj.lang.ProceedingJoinPoint;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class LayoutReferenceTimingAspectTest {

    private final LayoutReferenceTimingAspect aspect = new LayoutReferenceTimingAspect();

    @AfterEach
    void clearRequestContext() {
        RequestContextHolder.resetRequestAttributes();
    }

    @Test
    void writesElapsedHeaderOnSuccess() throws Throwable {
        MockHttpServletResponse response = new MockHttpServletResponse();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest(), response));
        ProceedingJoinPoint joinPoint = mock(ProceedingJoinPoint.class);
        when(joinPoint.getArgs()).thenReturn(new Object[]{"floor-1", "a1", 1, null, null, null, "gemini-4-neon"});
        when(joinPoint.proceed()).thenReturn("ok");

        Object result = aspect.timeRecognize(joinPoint);

        assertEquals("ok", result);
        String header = response.getHeader(LayoutReferenceTimingAspect.ELAPSED_HEADER);
        assertNotNull(header);
        assertTrue(Long.parseLong(header) >= 0L);
    }

    @Test
    void writesElapsedHeaderAndRethrowsOnFailure() throws Throwable {
        MockHttpServletResponse response = new MockHttpServletResponse();
        RequestContextHolder.setRequestAttributes(new ServletRequestAttributes(new MockHttpServletRequest(), response));
        ProceedingJoinPoint joinPoint = mock(ProceedingJoinPoint.class);
        when(joinPoint.getArgs()).thenReturn(new Object[]{"floor-1", "a1", 1, null, null, null, null});
        RuntimeException failure = new RuntimeException("boom");
        when(joinPoint.proceed()).thenThrow(failure);

        RuntimeException thrown = assertThrows(RuntimeException.class, () -> aspect.timeRecognize(joinPoint));

        assertEquals(failure, thrown);
        String header = response.getHeader(LayoutReferenceTimingAspect.ELAPSED_HEADER);
        assertNotNull(header);
        assertTrue(Long.parseLong(header) >= 0L);
    }
}
