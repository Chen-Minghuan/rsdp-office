package com.rsdp.officeproduct.importer.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.config.RenderProperties.Connection;

/**
 * @deprecated The request implementation is provider-neutral. Use {@link RenderImageProviderClient}.
 * This alias remains for old test fixtures and integrations during the migration period.
 */
@Deprecated
public class TtapiImageClient extends RenderImageProviderClient {
    public TtapiImageClient(Connection connection, ObjectMapper json) { super(connection, json); }
}
