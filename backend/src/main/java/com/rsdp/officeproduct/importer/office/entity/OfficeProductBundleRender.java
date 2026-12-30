package com.rsdp.officeproduct.importer.office.entity;

import lombok.Data;

import java.time.LocalDateTime;

/** Latest free-combination render owned by one user. */
@Data
public class OfficeProductBundleRender {
    private String renderId;
    private String bundleId;
    private String userId;
    private String clientChangeId;
    private String contentHash;
    private String itemsHash;
    private int bundleRevision;
    private String status;
    private String prompt;
    private String instructions;
    private String style;
    private String angle;
    private String lighting;
    private String model;
    private String providerBaseUrl;
    private String providerTaskId;
    private String providerRequestId;
    private String imageUrl;
    private String providerImageUrl;
    private LocalDateTime nextDownloadAt;
    private long stateVersion;
    private String manifestJson;
    private String errorMessage;
    private LocalDateTime createdAt;
    private LocalDateTime updatedAt;
}
