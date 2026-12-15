package com.rsdp.officeproduct.importer.office.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.fasterxml.jackson.databind.JsonNode;

public record SaveCustomerCommentRequest(Integer baseCanvasRevision, String schemeToken,
    @JsonProperty(required = true) JsonNode customerComment) {}
