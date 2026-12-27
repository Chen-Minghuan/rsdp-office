package com.rsdp.officeproduct.importer.office.service;

record CompiledRenderPrompt(String prompt, String negativePrompt) {
    static final String VERSION = "render-prompt-v1";
}
