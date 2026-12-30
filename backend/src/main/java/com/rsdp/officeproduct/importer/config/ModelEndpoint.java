package com.rsdp.officeproduct.importer.config;

import java.net.URI;

public final class ModelEndpoint {
    private ModelEndpoint() {}

    public static boolean validHttps(String baseUrl) {
        if (baseUrl == null) return false;
        try {
            var uri = URI.create(baseUrl);
            return "https".equalsIgnoreCase(uri.getScheme()) && uri.getHost() != null && uri.getUserInfo() == null
                && uri.getQuery() == null && uri.getFragment() == null;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }
}
