package com.rsdp.officeproduct.importer.office.dto;

/** GET 与 PUT 使用同一份数据。workspaceId 仅用于核对页面与当前会话是否仍属同一区。 */
public record DealerOversightGrants(String workspaceId, Boolean businessEnabled, Boolean financeEnabled, Integer version) {}
