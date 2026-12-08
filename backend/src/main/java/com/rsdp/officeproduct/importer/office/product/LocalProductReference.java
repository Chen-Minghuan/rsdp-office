package com.rsdp.officeproduct.importer.office.product;

/** Keeps Office product and variant references distinct from RSDP IDs. */
public final class LocalProductReference {
    public static final String PREFIX = "OFFICE-LOCAL-";

    private LocalProductReference() {}

    public static boolean isLocal(String reference) {
        return reference != null && reference.startsWith(PREFIX);
    }

    public static String productId(String reference) {
        return reference.substring(PREFIX.length());
    }

    public static String reference(String id) {
        return PREFIX + id;
    }

    public static String imagePath(String imageId) {
        return "/api/v1/office/local-products/images/" + imageId;
    }
}
