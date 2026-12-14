package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.rsdp.officeproduct.importer.auth.AuthService;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.entity.OfficeUser;
import com.rsdp.officeproduct.importer.mapper.OfficeUserMapper;
import com.rsdp.officeproduct.importer.office.dto.CreateWorkspaceRequest;
import com.rsdp.officeproduct.importer.office.dto.CreateWorkspaceUserRequest;
import com.rsdp.officeproduct.importer.office.entity.OfficeAuditLog;
import com.rsdp.officeproduct.importer.office.entity.OfficeDesignProject;
import com.rsdp.officeproduct.importer.office.entity.OfficeWorkspace;
import com.rsdp.officeproduct.importer.office.mapper.OfficeAuditLogMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeDesignProjectMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeProjectMemberMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeSalespersonMapper;
import com.rsdp.officeproduct.importer.office.mapper.OfficeWorkspaceMapper;
import com.rsdp.officeproduct.importer.office.product.LocalProductService;
import com.rsdp.officeproduct.importer.util.CurrentUserContext;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.dao.DuplicateKeyException;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

class OfficeWorkspaceServiceTest {
    private final Map<String, OfficeUser> users = new LinkedHashMap<>();
    private final Map<String, OfficeWorkspace> workspaces = new LinkedHashMap<>();
    private final Map<String, OfficeDesignProject> projects = new LinkedHashMap<>();
    private final List<OfficeAuditLog> auditLogs = new ArrayList<>();
    private AuthService authService;
    private OfficeWorkspaceService service;
    private OfficeSalespersonService salesService;
    private OfficeSalespersonMapper salesMapper;

    @BeforeEach void setup() {
        users.clear();
        workspaces.clear();
        projects.clear();
        auditLogs.clear();
        authService = mock(AuthService.class);
        OfficeUserMapper userMapper = mock(OfficeUserMapper.class);
        OfficeWorkspaceMapper workspaceMapper = mock(OfficeWorkspaceMapper.class);
        when(workspaceMapper.lockWorkspaceType(anyString())).thenAnswer(call -> {
            OfficeWorkspace workspace = workspaces.get(call.getArgument(0));
            return workspace == null ? null : workspace.getWorkspaceType();
        });
        when(workspaceMapper.nextDealerSlot()).thenAnswer(call -> workspaces.size() < 20 ? workspaces.size() + 1 : null);
        OfficeDesignProjectMapper projectMapper = mock(OfficeDesignProjectMapper.class);
        OfficeAuditLogMapper auditLogMapper = mock(OfficeAuditLogMapper.class);

        when(userMapper.insert(any(OfficeUser.class))).thenAnswer(call -> {
            OfficeUser user = call.getArgument(0);
            boolean duplicate = users.values().stream().anyMatch(existing -> existing.getUsername().equals(user.getUsername()));
            if (duplicate) {
                throw new DuplicateKeyException("duplicate username");
            }
            users.put(user.getUserId(), user);
            return 1;
        });
        when(userMapper.updateById(any(OfficeUser.class))).thenAnswer(call -> {
            OfficeUser user = call.getArgument(0);
            users.put(user.getUserId(), user);
            return 1;
        });
        when(userMapper.selectById(anyString())).thenAnswer(call -> users.get(call.getArgument(0)));
        when(userMapper.selectOne(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return users.values().stream().filter(user -> params.contains(user.getUsername())).findFirst().orElse(null);
        });
        when(userMapper.selectBatchIds(any(Collection.class))).thenAnswer(call -> users.values().stream()
            .filter(user -> ((Collection<?>) call.getArgument(0)).contains(user.getUserId())).toList());
        when(userMapper.selectList(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return users.values().stream()
                .filter(user -> params.isEmpty() || params.contains(user.getWorkspaceId())).toList();
        });
        when(userMapper.selectCount(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return users.values().stream().filter(user -> params.contains(user.getWorkspaceId())).count();
        });
        when(workspaceMapper.insert(any(OfficeWorkspace.class))).thenAnswer(call -> {
            OfficeWorkspace workspace = call.getArgument(0);
            workspaces.put(workspace.getWorkspaceId(), workspace);
            return 1;
        });
        when(workspaceMapper.selectById(anyString())).thenAnswer(call -> workspaces.get(call.getArgument(0)));
        when(workspaceMapper.selectOne(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return workspaces.values().stream().filter(workspace -> params.contains(workspace.getOwnerUserId()))
                .findFirst().orElse(null);
        });
        when(workspaceMapper.selectList(any())).thenAnswer(call -> new ArrayList<>(workspaces.values()));
        when(projectMapper.selectCount(any())).thenAnswer(call -> {
            List<String> params = params(call.getArgument(0));
            return projects.values().stream().filter(project -> params.contains(project.getWorkspaceId())).count();
        });
        when(auditLogMapper.insert(any(OfficeAuditLog.class))).thenAnswer(call -> {
            auditLogs.add(call.getArgument(0));
            return 1;
        });

        var currentUserService = new CurrentUserService(authService, userMapper);
        var audit = new OfficeAuditService(auditLogMapper, currentUserService);
        service = new OfficeWorkspaceService(workspaceMapper, userMapper, projectMapper, currentUserService, audit);
        salesMapper = mock(OfficeSalespersonMapper.class);
        salesService = new OfficeSalespersonService(currentUserService, service, workspaceMapper, userMapper,
            salesMapper, mock(OfficeProjectMemberMapper.class), audit);
    }

    @AfterEach void tearDown() {
        CurrentUserContext.clear();
    }

    private OfficeUser addUser(String username, String role, String workspaceId) {
        OfficeUser user = new OfficeUser();
        user.setUserId("USR-" + username);
        user.setUsername(username);
        user.setDisplayName(username + " 显示名");
        user.setRole(role);
        user.setIsSystemAdmin("ADMIN".equals(role));
        user.setStatus("active");
        user.setWorkspaceId(workspaceId);
        user.setCreatedAt(LocalDateTime.now());
        users.put(user.getUserId(), user);
        return user;
    }

    private void loginAs(String username) {
        when(authService.isEnabled()).thenReturn(true);
        CurrentUserContext.set(username);
    }

    private CreateWorkspaceRequest workspaceRequest(String name, String ownerUsername) {
        CreateWorkspaceRequest request = new CreateWorkspaceRequest();
        request.setName(name);
        request.setOwnerUsername(ownerUsername);
        request.setOwnerDisplayName("经销商主号 " + ownerUsername);
        request.setOwnerPassword("secret1");
        return request;
    }

    private CreateWorkspaceUserRequest accountRequest(String username, String source) {
        CreateWorkspaceUserRequest request = new CreateWorkspaceUserRequest();
        request.setUsername(username);
        request.setDisplayName("员工 " + username);
        request.setPassword("secret1");
        request.setSource(source);
        return request;
    }

    @Test void adminCreatesWorkspaceAndDealerAccountAtomically() {
        var dto = service.adminCreateWorkspace(workspaceRequest("华东经销商", "dealer-east"));
        assertTrue(dto.getWorkspaceId().startsWith("OWKS-"));
        assertEquals("华东经销商", dto.getName());
        assertEquals("DEALER", dto.getWorkspaceType());
        assertEquals("dealer-east", dto.getOwnerUsername());
        assertEquals(1, dto.getUserCount());
        assertEquals(0, dto.getProjectCount());

        OfficeUser owner = users.get(dto.getOwnerUserId());
        assertEquals("DEALER", owner.getRole());
        assertEquals(dto.getWorkspaceId(), owner.getWorkspaceId());
        assertEquals(OfficeWorkspaceService.SOURCE_DEALER_STAFF, owner.getSource());
        assertNotEquals("secret1", owner.getPasswordHash());

        assertEquals(1, auditLogs.size());
        assertEquals("WORKSPACE_CREATED", auditLogs.get(0).getAction());
        assertEquals(dto.getWorkspaceId(), auditLogs.get(0).getTargetId());

        var listed = service.adminListWorkspaces();
        assertEquals(1, listed.size());
        assertEquals(dto.getWorkspaceId(), listed.get(0).getWorkspaceId());
    }

    @Test void factoryOwnerIsNotASalespersonAndCannotCreateOne() {
        var request = workspaceRequest("伟豪办公", "weihao-office");
        request.setWorkspaceType("FACTORY");
        var workspace = service.adminCreateWorkspace(request);
        assertEquals("FACTORY", workspace.getWorkspaceType());
        assertEquals("DEALER", users.get(workspace.getOwnerUserId()).getRole());
        assertEquals("FACTORY_SALES", users.get(workspace.getOwnerUserId()).getSource());

        loginAs("weihao-office");
        assertEquals("FACTORY", service.myWorkspace().getWorkspaceType());
        assertTrue(LocalProductService.canWrite(users.get(workspace.getOwnerUserId()), mock(CurrentUserService.class)));
        assertThrows(AccessDeniedException.class, () -> service.createWorkspaceUser(accountRequest("weihao-staff", null)));
        assertThrows(AccessDeniedException.class,
            () -> service.adminUpdateWorkspaceType(workspace.getWorkspaceId(), "DEALER"));
    }

    @Test void adminCreateWorkspaceValidatesInput() {
        assertEquals("工作区名称不能为空", assertThrows(BusinessException.class,
            () -> service.adminCreateWorkspace(workspaceRequest(" ", "dealer1"))).getMessage());
        assertEquals("账号需为 2-32 位字母、数字或 _ . -", assertThrows(BusinessException.class,
            () -> service.adminCreateWorkspace(workspaceRequest("经销商", "坏 名"))).getMessage());
        var shortPassword = workspaceRequest("经销商", "dealer1");
        shortPassword.setOwnerPassword("123");
        assertEquals("初始密码至少 6 位", assertThrows(BusinessException.class,
            () -> service.adminCreateWorkspace(shortPassword)).getMessage());

        addUser("dealer1", "DEALER", null);
        assertEquals("账号已存在", assertThrows(BusinessException.class,
            () -> service.adminCreateWorkspace(workspaceRequest("经销商", "dealer1"))).getMessage());
        assertTrue(workspaces.isEmpty());
        assertTrue(auditLogs.isEmpty());
    }

    @Test void adminEndpointsRequireAdminWhenEnforced() {
        addUser("root", "ADMIN", null);
        addUser("bob", "USER", null);
        loginAs("bob");
        assertEquals("只有系统管理员可以管理用户", assertThrows(AccessDeniedException.class,
            () -> service.adminListWorkspaces()).getMessage());
        assertThrows(AccessDeniedException.class,
            () -> service.adminCreateWorkspace(workspaceRequest("经销商", "dealer1")));
        loginAs("root");
        assertDoesNotThrow(() -> service.adminListWorkspaces());
    }

    @Test void dedicatedEntryRequiresAdminAndCatalogWithoutChangingEmployeeRoles() {
        var dealer = service.adminCreateWorkspace(workspaceRequest("华东经销商", "dealer-east"));
        var factoryRequest = workspaceRequest("工厂", "factory");
        factoryRequest.setWorkspaceType("FACTORY");
        var factory = service.adminCreateWorkspace(factoryRequest);
        var request = new OfficeWorkspaceService.CreateDataEntryRequest(dealer.getWorkspaceId(), "entry", "录入员", "secret1");
        assertThrows(AccessDeniedException.class, () -> service.adminCreateDataEntryUser(request));
        loginAs("dealer-east");
        assertThrows(AccessDeniedException.class, () -> service.adminCreateDataEntryUser(request));
        assertThrows(AccessDeniedException.class, () -> service.createWorkspaceUser(accountRequest("entry", "DATA_ENTRY")));
        OfficeUser previous = addUser("staff", "USER", dealer.getWorkspaceId());
        previous.setProductEntryEnabled(true);
        assertEquals("USER", previous.accountRole());

        addUser("admin", "ADMIN", null);
        loginAs("admin");
        for (String workspaceId : List.of("missing", "")) {
            assertThrows(BusinessException.class, () -> service.adminCreateDataEntryUser(
                new OfficeWorkspaceService.CreateDataEntryRequest(workspaceId, "entry", "录入员", "secret1")));
        }
        var factoryEntry = service.adminCreateDataEntryUser(new OfficeWorkspaceService.CreateDataEntryRequest(
            factory.getWorkspaceId(), "entry-factory", "工厂录入员", "secret1"));
        assertEquals(factory.getWorkspaceId(), users.get(factoryEntry.getUserId()).getWorkspaceId());
        assertFalse(OfficeProjectAccessService.isFactorySales(users.get(factoryEntry.getUserId())));
        var result = service.adminCreateDataEntryUser(request);
        OfficeUser entry = users.get(result.getUserId());
        assertEquals("DATA_ENTRY", result.getRole());
        assertEquals("DATA_ENTRY", entry.accountRole());
        assertEquals("DATA_ENTRY", entry.getSource());
        assertTrue(result.isProductEntryEnabled());
        assertTrue(LocalProductService.canWrite(entry, mock(CurrentUserService.class)));
        assertEquals(dealer.getWorkspaceId(), entry.getWorkspaceId());
        assertFalse(OfficeProjectAccessService.isFactorySales(entry));
        assertNotEquals(request.password(), entry.getPasswordHash());
        assertEquals("USR-admin", auditLogs.getLast().getActorUserId());
        assertEquals("ACCOUNT_CREATED", auditLogs.getLast().getAction());
        assertFalse(auditLogs.getLast().getDetail().contains(request.password()));
        assertThrows(BusinessException.class, () -> service.adminCreateDataEntryUser(request));
        assertEquals(2, workspaces.size());
        loginAs("entry");
        assertThrows(AccessDeniedException.class, service::myWorkspace);
        assertThrows(AccessDeniedException.class, () -> service.adminCreateDataEntryUser(request));
    }

    @Test void dealerCanOnlyCreateDealerEmployees() {
        var workspace = service.adminCreateWorkspace(workspaceRequest("华东经销商", "dealer-east"));
        loginAs("dealer-east");

        var staff = service.createWorkspaceUser(accountRequest("alice", null));
        assertEquals("USER", staff.getRole());
        assertEquals(OfficeWorkspaceService.SOURCE_DEALER_STAFF, staff.getSource());
        assertEquals(workspace.getWorkspaceId(), users.get(staff.getUserId()).getWorkspaceId());

        assertThrows(AccessDeniedException.class, () -> service.createWorkspaceUser(accountRequest("bob", "factory_sales")));
        assertThrows(AccessDeniedException.class, () -> service.createWorkspaceUser(accountRequest("carol", "ADMIN")));
        assertEquals("账号已存在", assertThrows(BusinessException.class,
            () -> service.createWorkspaceUser(accountRequest("alice", null))).getMessage());

        // 其他工作区账号不出现在本工作区列表
        addUser("outsider", "USER", "OWKS-OTHER");
        var list = service.listWorkspaceUsers();
        assertEquals(2, list.size()); // 主号 + alice
        assertTrue(list.stream().noneMatch(user -> user.getUsername().equals("outsider")));

        assertEquals(1, auditLogs.stream().filter(log -> "ACCOUNT_CREATED".equals(log.getAction())).count());
        assertEquals(workspace.getOwnerUserId(), auditLogs.get(auditLogs.size() - 1).getActorUserId());
    }

    @Test void onlyAdminCanOpenFactorySalesAccountsAndGrantDealerVisibility() {
        var factoryRequest = workspaceRequest("工厂", "factory");
        factoryRequest.setWorkspaceType("FACTORY");
        var factory = service.adminCreateWorkspace(factoryRequest);
        var dealer = service.adminCreateWorkspace(workspaceRequest("经销商", "dealer"));
        String dealerId = dealer.getWorkspaceId();
        var request = new OfficeSalespersonService.CreateRequest(factory.getWorkspaceId(), "sales", "厂家业务员", "secret1");
        assertThrows(AccessDeniedException.class, () -> salesService.create(request));
        loginAs("dealer");
        assertThrows(AccessDeniedException.class, salesService::list);
        assertThrows(AccessDeniedException.class, () -> salesService.create(request));
        assertThrows(AccessDeniedException.class, () -> salesService.setVisibility("sales", dealerId, true));

        addUser("admin", "ADMIN", null);
        loginAs("admin");
        assertThrows(BusinessException.class, () -> salesService.create(
            new OfficeSalespersonService.CreateRequest(dealerId, "sales", "厂家业务员", "secret1")));
        var created = salesService.create(request);
        OfficeUser sales = users.get(created.getUserId());
        assertEquals("FACTORY_SALES", sales.getSource());
        assertEquals("USER", sales.getRole());
        assertEquals(factory.getWorkspaceId(), sales.getWorkspaceId());
        assertFalse(created.isProductEntryEnabled());
        assertNotEquals(request.password(), sales.getPasswordHash());
        assertEquals("USR-admin", auditLogs.get(auditLogs.size() - 1).getActorUserId());
        sales.setProductEntryEnabled(true); // 历史录入标记不能绕过业务员限制
        assertFalse(LocalProductService.canWrite(sales, mock(CurrentUserService.class)));
        assertThrows(BusinessException.class, () -> salesService.setVisibility(factory.getOwnerUserId(), dealerId, true));
        assertThrows(BusinessException.class, () -> salesService.setVisibility(sales.getUserId(), factory.getWorkspaceId(), true));
        assertThrows(BusinessException.class, () -> salesService.setVisibility(sales.getUserId(), dealerId, null));
        sales.setStatus("disabled");
        assertThrows(BusinessException.class, () -> salesService.setVisibility(sales.getUserId(), dealerId, true));
        verifyNoInteractions(salesMapper);
    }

    @Test void dealerOwnerCannotDelegateProductEntryToEmployees() {
        var area = service.adminCreateWorkspace(workspaceRequest("华东经销区", "dealer-east"));
        var employee = addUser("employee", "USER", area.getWorkspaceId());
        loginAs("dealer-east");
        var error = assertThrows(AccessDeniedException.class, () -> service.setProductEntry(employee.getUserId(), true));
        assertTrue(error.getMessage().contains("不能分配商品录入权限"));
        assertFalse(Boolean.TRUE.equals(employee.getProductEntryEnabled()));
    }

    @Test void dealerEndpointsRejectNonDealerAndDevMode() {
        var workspace = service.adminCreateWorkspace(workspaceRequest("华东经销商", "dealer-east"));
        addUser("root", "ADMIN", null);
        addUser("plain", "USER", workspace.getWorkspaceId());

        loginAs("plain");
        assertEquals("只有经销商主号可以管理工作区账号", assertThrows(AccessDeniedException.class,
            () -> service.listWorkspaceUsers()).getMessage());
        assertThrows(AccessDeniedException.class,
            () -> service.createWorkspaceUser(accountRequest("alice", null)));
        loginAs("root");
        assertThrows(AccessDeniedException.class, () -> service.myWorkspace());

        // 开发模式（认证关闭）无法解析"我的工作区"，明确报错而非猜测
        when(authService.isEnabled()).thenReturn(false);
        CurrentUserContext.clear();
        assertEquals("工作区接口需要开启认证并登录经销商主号后使用", assertThrows(BusinessException.class,
            () -> service.listWorkspaceUsers()).getMessage());
    }

    private List<String> params(QueryWrapper<?> query) {
        query.getSqlSegment();
        return query.getParamNameValuePairs().values().stream().flatMap(value -> {
            if (value instanceof Collection<?> values) return values.stream();
            return Stream.of(value);
        }).filter(String.class::isInstance).map(String.class::cast).toList();
    }
}
