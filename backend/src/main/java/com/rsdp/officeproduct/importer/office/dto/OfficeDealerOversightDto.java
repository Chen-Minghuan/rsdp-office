package com.rsdp.officeproduct.importer.office.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.List;

/** 监管专用字段白名单。不要复用包含客户、图纸、报价和编辑权限的业务 DTO。 */
public final class OfficeDealerOversightDto {
    private OfficeDealerOversightDto() {}

    public record Overview(String workspaceId, String name, String ownerDisplayName, String ownerUsername,
                           String ownerStatus, int employeeCount, int activeEmployeeCount, int teamCount,
                           int salespersonCount, int projectCount, int designingCount, int deliveringCount,
                           int completedCount) {}

    public record Detail(Overview overview, List<Person> employees, List<Team> teams, List<Person> salespeople,
                         List<Project> projects, boolean businessEnabled, boolean financeEnabled) {}

    public record Person(String userId, String username, String displayName, String status) {}

    public record Team(String teamId, String name, String leaderUserId, List<String> memberUserIds) {}

    public record Project(String projectId, String name, String status, LocalDateTime updatedAt, String leaderUserId,
                          String leaderName, int memberCount, List<String> teamIds, int floorCount) {}

    @JsonInclude(JsonInclude.Include.NON_NULL)
    public record ProjectDetail(String projectId, List<Member> members, Business business, Finance finance) {}

    public record Member(String userId, String displayName, String role, boolean factorySales) {}

    public record Business(String customerRequirements, List<Floor> floors) {}

    public record Floor(String name, LocalDateTime confirmedAt) {}

    public record Finance(Quotation quotation) {}

    public record Quotation(int revision, LocalDateTime createdAt, BigDecimal totalAmount, String pricingMode,
                            BigDecimal pricingValue, BigDecimal productGrossProfit) {}
}
