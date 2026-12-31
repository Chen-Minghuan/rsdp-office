package com.rsdp.officeproduct.importer.service;

import java.util.List;

public record ProductFilter(List<String> levels, List<String> spaceTypes, List<String> productTypes,
                            List<String> materials, List<String> colors, List<String> widthRanges,
                            List<String> legTypes, List<String> storageTypes, List<String> features) {

    public ProductFilter {
        levels = List.copyOf(levels);
        spaceTypes = List.copyOf(spaceTypes);
        productTypes = List.copyOf(productTypes);
        materials = List.copyOf(materials);
        colors = List.copyOf(colors);
        widthRanges = List.copyOf(widthRanges);
        legTypes = List.copyOf(legTypes);
        storageTypes = List.copyOf(storageTypes);
        features = List.copyOf(features);
    }

    public boolean matches(ProductFilterSupport.Attributes attributes) {
        return (levels.isEmpty() || levels.contains(attributes.productLevel()))
            && (spaceTypes.isEmpty() || spaceTypes.contains(attributes.spaceType()))
            && (productTypes.isEmpty() || productTypes.contains(attributes.productType()))
            && (colors.isEmpty() || attributes.colorNames().stream().anyMatch(colors::contains))
            && (legTypes.isEmpty() || attributes.legTypes().stream().anyMatch(legTypes::contains))
            && (storageTypes.isEmpty() || storageTypes.contains(attributes.storageType()))
            && (features.isEmpty() || attributes.features().stream().anyMatch(features::contains))
            && matchesMaterialAndWidth(attributes);
    }

    private boolean matchesMaterialAndWidth(ProductFilterSupport.Attributes attributes) {
        List<ProductFilterSupport.Source.Variant> variants = attributes.variants();
        // 派生材质标签属于商品整体，对任一规格生效；materialText 仍与尺寸落在同一规格上。
        boolean derivedMaterialMatches = attributes.derivedMaterials().stream().anyMatch(materials::contains);
        if (variants.isEmpty()) {
            boolean materialMatches = materials.isEmpty() || derivedMaterialMatches;
            return materialMatches && (widthRanges.isEmpty() || widthRanges.contains("UNSPECIFIED"));
        }
        return variants.stream().anyMatch(variant -> matchesVariant(variant, derivedMaterialMatches));
    }

    private boolean matchesVariant(ProductFilterSupport.Source.Variant variant, boolean derivedMaterialMatches) {
        boolean materialMatches = materials.isEmpty() || materials.contains(variant.materialText()) || derivedMaterialMatches;
        return materialMatches && ProductFilterSupport.widthInRanges(variant.widthMm(), widthRanges);
    }
}
