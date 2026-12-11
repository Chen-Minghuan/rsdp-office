package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.office.dto.SaveDealerTeamRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDealerTeamMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.util.Arrays;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class OfficeDealerTeamServiceTest {
    private final CurrentUserService users = mock(CurrentUserService.class);
    private final OfficeWorkspaceMapper workspaces = mock(OfficeWorkspaceMapper.class);
    private final OfficeDealerTeamMapper teams = mock(OfficeDealerTeamMapper.class);
    private final OfficeAuditService audit = mock(OfficeAuditService.class);
    private final OfficeDealerTeamService service = new OfficeDealerTeamService(users, workspaces, teams, audit);
    private final OfficeUser actor = new OfficeUser();
    private final OfficeWorkspace workspace = new OfficeWorkspace();
    private final SaveDealerTeamRequest request = new SaveDealerTeamRequest("方案组", "a", List.of("a", "b"), 1);

    @BeforeEach void setup() {
        actor.setUserId("owner");
        actor.setRole("DEALER");
        actor.setWorkspaceId("W");
        actor.setStatus("active");
        workspace.setOwnerUserId("owner");
        workspace.setWorkspaceType("DEALER");
        when(users.currentUser()).thenReturn(actor);
        when(workspaces.selectById("W")).thenReturn(workspace);
        when(workspaces.lockWorkspaceType("W")).thenReturn("DEALER");
    }

    @Test void ownerRoleAloneAndFactoryWorkspaceCannotGrantTeamAccess() {
        workspace.setOwnerUserId("someone-else");
        assertThrows(AccessDeniedException.class, service::list);
        assertThrows(AccessDeniedException.class, () -> service.create(request));
        workspace.setOwnerUserId("owner");
        workspace.setWorkspaceType("FACTORY");
        assertThrows(AccessDeniedException.class, () -> service.delete("T", 1));
        assertThrows(AccessDeniedException.class, service::list);
        when(users.currentUser()).thenReturn(null);
        assertThrows(AccessDeniedException.class, service::list);
        verifyNoInteractions(teams, audit);
    }

    @Test void ordinaryEmployeeCannotWriteEvenWhenTheyLeadATeam() {
        actor.setRole("USER");
        actor.setSource("DEALER_STAFF");
        actor.setUserId("a");
        service.list();
        verify(teams).listRows("W", null, "a");
        assertThrows(AccessDeniedException.class, () -> service.create(request));
        assertThrows(AccessDeniedException.class, () -> service.update("T", request));
        assertThrows(AccessDeniedException.class, () -> service.delete("T", 1));
        actor.setSource("FACTORY_SALES");
        assertThrows(AccessDeniedException.class, service::list);
        actor.setSource("DEALER_STAFF");
        actor.setIsSystemAdmin(true);
        assertThrows(AccessDeniedException.class, service::list);
        verifyNoMoreInteractions(teams);
        verifyNoInteractions(audit);
    }

    @Test void rejectInvalidLeaderAndDuplicateOrEmptyEmployeeIdsBeforeWriting() {
        for (var invalid : List.of(
                new SaveDealerTeamRequest("  ", "a", List.of("a"), null),
                new SaveDealerTeamRequest("组".repeat(101), "a", List.of("a"), null),
                new SaveDealerTeamRequest("组", null, List.of("a"), null),
                new SaveDealerTeamRequest("组", "a", List.of("b"), null),
                new SaveDealerTeamRequest("组", "a", List.of(), null),
                new SaveDealerTeamRequest("组", "a", List.of("a", " a "), null),
                new SaveDealerTeamRequest("组", "a", Arrays.asList("a", null), null))) {
            assertThrows(BusinessException.class, () -> service.create(invalid));
        }
        assertThrows(BusinessException.class, () -> service.update("T", new SaveDealerTeamRequest("组", "a", List.of("a"), null)));
        assertThrows(BusinessException.class, () -> service.delete("T", null));
        verifyNoInteractions(teams, audit);
    }

    @Test void staleUpdateAndDeleteFailBeforeAnyChanges() {
        when(teams.lockVersion("W", "T")).thenReturn(2);
        assertEquals(409, assertThrows(BusinessException.class, () -> service.update("T", request)).getCode());
        assertEquals(409, assertThrows(BusinessException.class, () -> service.delete("T", 1)).getCode());
        verify(teams, times(2)).lockVersion("W", "T");
        verifyNoMoreInteractions(teams);
        verifyNoInteractions(audit);
    }
}
