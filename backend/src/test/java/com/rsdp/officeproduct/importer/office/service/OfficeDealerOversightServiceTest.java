package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.Mockito.*;

class OfficeDealerOversightServiceTest {
    private final CurrentUserService current = mock(CurrentUserService.class);
    private final JdbcTemplate jdbc = mock(JdbcTemplate.class);
    private final OfficeAuditService audit = mock(OfficeAuditService.class);
    private final OfficeDealerOversightService service = new OfficeDealerOversightService(current, jdbc, audit);

    @Test void disabledAuthenticationMustNotOpenGlobalReads() {
        when(current.authEnabled()).thenReturn(false);
        assertDeniedBeforeQuery();
    }

    @Test void everyReadChecksTheAdministratorBeforeQuerying() {
        when(current.authEnabled()).thenReturn(true);
        doThrow(new AccessDeniedException("无监管权限")).when(current).requireAdmin();
        assertDeniedBeforeQuery();
        verify(current, times(3)).requireAdmin();
    }

    private void assertDeniedBeforeQuery() {
        assertThrows(AccessDeniedException.class, service::list);
        assertThrows(AccessDeniedException.class, () -> service.detail("W"));
        assertThrows(AccessDeniedException.class, () -> service.project("W", "P"));
        verifyNoInteractions(jdbc, audit);
    }
}
