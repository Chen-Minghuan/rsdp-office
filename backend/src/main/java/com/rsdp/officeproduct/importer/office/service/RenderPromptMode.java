package com.rsdp.officeproduct.importer.office.service;

enum RenderPromptMode {
    TECHNICAL, CONCISE, FIXED_SCENE, PRESERVE_LAYOUT, DECOR_SINGLE, DECOR_PRODUCTS;

    boolean fixedScene() {
        return this != TECHNICAL && this != CONCISE;
    }
}
