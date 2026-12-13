package com.rsdp.officeproduct.importer.office.service;

public interface RequirementDocumentParser {

    ParsedRequirementDocument parse(String extension, byte[] content);

    record ParsedRequirementDocument(String text, String parserVersion) {
    }
}
