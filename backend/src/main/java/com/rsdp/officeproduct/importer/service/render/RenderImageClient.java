package com.rsdp.officeproduct.importer.service.render;

public interface RenderImageClient extends AutoCloseable {
    interface Factory {
        java.util.Set<String> formats();
        RenderImageClient create(com.rsdp.officeproduct.importer.config.RenderProperties.Connection connection);
    }
    String format();
    @Override default void close() {}
}
