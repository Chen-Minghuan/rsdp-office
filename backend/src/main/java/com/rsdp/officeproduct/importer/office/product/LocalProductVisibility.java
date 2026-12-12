package com.rsdp.officeproduct.importer.office.product;

/** Shared dealer catalog visibility; workspace_id on a product still records its origin. */
public final class LocalProductVisibility {
    public static final String WRITE_LOCK = "office-local-products:catalog";

    private LocalProductVisibility() {}

    /** Column names are fixed internal SQL fragments, never request parameters. */
    static String predicate(String column) {
        return "(:allWorkspaces or " + column + " = :workspace or (:sharedDealers and exists ("
            + "select 1 from office_workspace viewer join office_workspace origin on origin.workspace_id = " + column
            + " where viewer.workspace_id = :workspace and viewer.workspace_type = 'DEALER'"
            + " and origin.workspace_type = 'DEALER')))";
    }
}
