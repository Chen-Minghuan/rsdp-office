package com.rsdp.officeproduct.importer.office.product;

import com.rsdp.officeproduct.importer.common.BusinessException;
import org.apache.poi.openxml4j.exceptions.InvalidFormatException;
import org.apache.poi.ss.usermodel.DataFormatter;
import org.apache.poi.ss.usermodel.Row;
import org.apache.poi.ss.util.CellRangeAddress;
import org.apache.poi.xssf.usermodel.XSSFSheet;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;

import java.io.IOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

import static com.rsdp.officeproduct.importer.office.product.LocalProductModels.*;
import static com.rsdp.officeproduct.importer.office.product.LocalProductWorkbook.*;
import static com.rsdp.officeproduct.importer.office.product.SupplierWorkbookMapping.Field.*;

final class SupplierProductWorkbook {
    private static final Set<String> MODEL_HEADERS = Set.of("产品编号", "商品编号", "itemno", "itemnumber");
    private static final Set<String> NAME_HEADERS = Set.of("产品名称", "商品名称", "itemname");
    private static final Set<String> PICTURE_HEADERS = Set.of("产品图形", "产品图片", "商品图片", "图片", "picture");
    private static final Set<String> SIZE_HEADERS = Set.of("规格", "尺寸", "规格长x宽x高", "尺寸长x宽x高", "spec", "size", "dimensions");
    private static final Set<String> COLOR_HEADERS = Set.of("颜色", "商品颜色", "产品颜色", "color", "colour");
    private static final Set<String> MATERIAL_HEADERS = Set.of("材质", "产品材质", "商品材质", "主要材质", "材料", "material", "materials");
    private static final Set<String> CATEGORY_HEADERS = Set.of("分类编码", "分类", "品类编码", "商品分类", "品类", "categorycode", "category");
    private static final Pattern MODEL_CODE = Pattern.compile("[a-zA-Z0-9][a-zA-Z0-9._/-]{0,63}");
    private static final Pattern PICTURE_DESCRIPTION_CODE = Pattern.compile("^([a-zA-Z0-9]+(?:[-_][a-zA-Z0-9]+)*)");
    private static final Pattern RANGE = Pattern.compile("^([a-zA-Z0-9]*[a-zA-Z])(\\d{1,5})-(?:\\1)?(\\d{1,5})$",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern MODEL_WITH_SUFFIX = Pattern.compile("^([a-zA-Z0-9]*[a-zA-Z]\\d{1,5})[a-zA-Z]$");
    private static final String DIMENSION = "(\\d{1,6}(?:\\.\\d{1,2})?)";
    private static final String TIMES = "\\s*[xX×*]\\s*";
    private static final String MILLIMETRES = "\\s*(?:mm|毫米)?\\s*";
    private static final Pattern THREE = Pattern.compile("^" + DIMENSION + TIMES + DIMENSION + "(?:" + TIMES + DIMENSION + ")?" + MILLIMETRES + "$", Pattern.CASE_INSENSITIVE);
    private static final Pattern CIRCULAR = Pattern.compile("^(?:[∅⌀ØøΦφ]|直径)\\s*" + DIMENSION + "(?:" + TIMES + DIMENSION + ")?" + MILLIMETRES + "$",
        Pattern.CASE_INSENSITIVE);
    private static final Pattern TWO_WIDTHS = Pattern.compile("^" + DIMENSION + "\\s*[/／]\\s*" + DIMENSION + TIMES + DIMENSION + TIMES + DIMENSION + MILLIMETRES + "$", Pattern.CASE_INSENSITIVE);
    private static final Pattern TWO_HEIGHTS = Pattern.compile("^" + DIMENSION + TIMES + DIMENSION + TIMES + DIMENSION + "\\s*[/／]\\s*" + DIMENSION + MILLIMETRES + "$", Pattern.CASE_INSENSITIVE);
    private static final Pattern SINGLE_DIMENSION = Pattern.compile("^" + DIMENSION + MILLIMETRES + "$", Pattern.CASE_INSENSITIVE);

    private record Columns(int model, int name, int picture, int size, int width, int depth, int height,
                           int color, int material, int category, int description, int referencePrice, int factoryPrice) {
        boolean hasSize() { return size >= 0 || width >= 0 || depth >= 0; }
    }
    private record Entry(Source source, String model, String name, Row row, Columns columns) {}
    private record Price(BigDecimal amount, Source cell) {}
    private record DimensionCells(String raw, String width, String depth, String height) {}
    private record LocatedRow(Entry entry, Map<String, Boolean> pictures, String description, Source descriptionCell,
                              Price price, Price factoryPrice, DimensionCells dimensions, String materialText) {}
    private record CatalogSection(List<Entry> rows, int start, int end) {}
    private record PictureDescription(String code, String qualifier) {}
    private record CatalogHeader(List<Integer> models, List<PriceHeader> prices) {}
    private record PriceRoles(int reference, List<Integer> factory) {}
    private record PriceHeader(List<String> layout, List<Integer> reference, List<Integer> ambiguous, List<Integer> factory) {
        int directlyRecognized() {
            if (reference.size() == 1) return reference.getFirst();
            return reference.isEmpty() && ambiguous.size() == 1 && !factory.isEmpty() ? ambiguous.getFirst() : -1;
        }
    }

    private final XSSFWorkbook workbook;
    private final DataFormatter formatter;
    private final boolean canPrice;
    private final List<RowError> errors = new ArrayList<>();
    private int sourceRows;
    private boolean unassignedPriceColumn;

    SupplierProductWorkbook(XSSFWorkbook workbook, DataFormatter formatter, boolean canPrice) {
        this.canPrice = canPrice;
        this.workbook = workbook;
        this.formatter = formatter;
    }

    Preview preview(SupplierWorkbookMapping.Selection mapping, WorkbookPreviewCache.Session cached) throws IOException, InvalidFormatException {
        var catalog = new LinkedHashMap<XSSFSheet, List<CatalogSection>>();
        if (mapping != null) {
            mapping.validate(workbook);
            var sheet = workbook.getSheetAt(mapping.sheetIndex());
            catalog.put(sheet, mappedSections(sheet, mapping));
        } else {
            for (var sheet : workbook) {
                var sections = sections((XSSFSheet) sheet);
                if (!sections.isEmpty()) catalog.put((XSSFSheet) sheet, sections);
            }
        }
        if (catalog.isEmpty()) return null;
        var pictures = new SupplierWorkbookImages(workbook, cached);
        var products = new LinkedHashMap<String, List<LocatedRow>>();
        for (var sheet : catalog.entrySet()) {
            var anchors = pictures.anchors(sheet.getKey());
            var merges = sheet.getKey().getMergedRegions();
            for (var section : sheet.getValue()) {
                for (var entry : section.rows()) {
                    var candidates = new LinkedHashMap<String, Boolean>();
                    int photo = entry.columns().picture();
                    if (photo >= 0) {
                        var merge = merges.stream().filter(range -> range.isInRange(entry.source().row() - 1, photo))
                            .findFirst().orElse(null);
                        int row = entry.source().row() - 1;
                        int first = merge == null ? row : Math.max(section.start(), merge.getFirstRow());
                        int last = merge == null ? row : Math.min(section.end(), merge.getLastRow());
                        SupplierWorkbookImages.Picture cell = null;
                        try {
                            cell = pictures.cellPicture(sheet.getKey(), first, photo);
                        } catch (BusinessException error) {
                            errors.add(entry.source().issue(error.getMessage()));
                        }
                        var groupCodes = selectedPictureCodes(merge, section, entry, anchors, cell);
                        if (cell != null) addPicture(candidates, pictures, cell, entry, true, groupCodes);
                        for (var anchor : anchors) {
                            if (anchor.column() != photo || anchor.row() < section.start() || anchor.row() > section.end()) continue;
                            boolean nearby = first <= anchor.row() && anchor.row() <= last;
                            addPicture(candidates, pictures, anchor.picture(), entry, nearby, groupCodes);
                        }
                    }
                    int descriptionColumn = entry.columns().description();
                    int descriptionRow = descriptionColumn < 0 ? entry.row().getRowNum()
                        : mergedValueRow(merges, entry.row().getRowNum(), descriptionColumn, section.start());
                    String description = WorkbookMaterial.description(text(sheet.getKey().getRow(descriptionRow), descriptionColumn));
                    Source descriptionCell = description.isEmpty() ? null
                        : new Source(entry.source().sheet(), descriptionRow, descriptionColumn);
                    int materialColumn = entry.columns().material();
                    int materialRow = materialColumn < 0 ? entry.row().getRowNum()
                        : mergedValueRow(merges, entry.row().getRowNum(), materialColumn, section.start());
                    products.computeIfAbsent(entry.model(), key -> new ArrayList<>())
                        .add(new LocatedRow(entry, candidates, description, descriptionCell,
                            readPrice(sheet.getKey(), entry, section, merges, entry.columns().referencePrice(), "售价"),
                            readPrice(sheet.getKey(), entry, section, merges, entry.columns().factoryPrice(), "出厂价"),
                            readDimensions(entry, merges, section.start()),
                            text(sheet.getKey().getRow(materialRow), materialColumn)));
                }
            }
        }
        if (products.isEmpty()) throw new BusinessException("已识别供应商表头，未找到可预览的商品行");
        var mappingSheets = canPrice && mapping == null && unassignedPriceColumn ? SupplierWorkbookMapping.inspect(workbook, formatter) : List.<SupplierWorkbookMapping.Sheet>of();
        return new Preview(List.of(), errors,
            new SupplierPreview(products.values().stream().map(this::product).toList(), pictures.includedImages()), mappingSheets);
    }

    private Price readPrice(XSSFSheet sheet, Entry entry, CatalogSection section, List<CellRangeAddress> merges,
                            int column, String label) {
        if (!canPrice || column < 0) return null;
        int row = mergedValueRow(merges, entry.row().getRowNum(), column, section.start());
        var cell = new Source(sheet.getSheetName(), row, column);
        try {
            BigDecimal value = WorkbookReferencePrice.parse(text(sheet.getRow(row), column), label);
            return value == null ? null : new Price(value, cell);
        } catch (BusinessException error) {
            errors.add(cell.issue(error.getMessage()));
            return null;
        }
    }

    private int mergedValueRow(List<CellRangeAddress> merges, int row, int column, int firstDataRow) {
        return merges.stream().filter(merge -> merge.getFirstColumn() == column && merge.getLastColumn() == column
                && row >= merge.getFirstRow() && row <= merge.getLastRow() && merge.getFirstRow() >= firstDataRow)
            .map(CellRangeAddress::getFirstRow).findFirst().orElse(row);
    }

    private List<CatalogSection> sections(XSSFSheet sheet) {
        var headers = catalogHeaders(sheet);
        var priceRoles = new HashMap<List<String>, Set<PriceRoles>>();
        for (var header : headers.values()) {
            for (var price : header.prices()) {
                int column = price.directlyRecognized();
                if (column >= 0 && !price.factory().isEmpty()) {
                    priceRoles.computeIfAbsent(price.layout(), key -> new HashSet<>()).add(new PriceRoles(column, price.factory()));
                }
            }
        }
        var sections = new ArrayList<CatalogSection>();
        List<Columns> columns = List.of();
        List<Entry> entries = new ArrayList<>();
        int start = 0;
        for (Row row : sheet) {
            var header = headers.get(row.getRowNum());
            if (header != null) {
                if (!columns.isEmpty() && !entries.isEmpty()) {
                    sections.add(new CatalogSection(entries, start, row.getRowNum() - 1));
                    entries = new ArrayList<>();
                }
                columns = columns(row, header, priceRoles);
                start = row.getRowNum() + 1;
                continue;
            }
            for (Columns block : columns) {
                appendEntry(sheet, entries, row, block);
            }
        }
        if (!columns.isEmpty()) sections.add(new CatalogSection(entries, start, sheet.getLastRowNum()));
        return sections;
    }

    private List<CatalogSection> mappedSections(XSSFSheet sheet, SupplierWorkbookMapping.Selection mapping) {
        var block = new Columns(mapping.column(MODEL), mapping.column(NAME), mapping.column(PICTURE), mapping.column(SIZE),
            mapping.column(WIDTH_MM), mapping.column(DEPTH_MM), mapping.column(HEIGHT_MM), mapping.column(COLOR),
            mapping.column(MATERIAL), mapping.column(CATEGORY), mapping.column(DESCRIPTION), mapping.column(REFERENCE_PRICE),
            mapping.column(FACTORY_PRICE));
        var header = sheet.getRow(mapping.headerRow() - 1);
        var sections = new ArrayList<CatalogSection>();
        var entries = new ArrayList<Entry>();
        int start = mapping.headerRow();
        for (Row row : sheet) {
            if (row.getRowNum() < start) continue;
            if (label(text(row, block.model())).equals(label(text(header, block.model())))
                    && label(text(row, block.name())).equals(label(text(header, block.name())))) {
                if (!entries.isEmpty()) sections.add(new CatalogSection(entries, start, row.getRowNum() - 1));
                entries = new ArrayList<>();
                start = row.getRowNum() + 1;
                continue;
            }
            appendEntry(sheet, entries, row, block);
        }
        sections.add(new CatalogSection(entries, start, sheet.getLastRowNum()));
        return sections;
    }

    private void appendEntry(XSSFSheet sheet, List<Entry> entries, Row row, Columns block) {
        String model = text(row, block.model());
        String name = text(row, block.name());
        if (model.isEmpty() && name.isEmpty()) return;
        if (++sourceRows > 500) throw new BusinessException("每次最多 500 条商品来源行");
        var source = new Source(sheet.getSheetName(), row.getRowNum(), block.model());
        if (!MODEL_CODE.matcher(model).matches() || name.isEmpty()) {
            errors.add(source.issue("缺少有效的产品编号或产品名称"));
            return;
        }
        entries.add(new Entry(source, model, name, row, block));
    }

    private List<Integer> modelColumns(Row row) {
        var codes = new ArrayList<Integer>();
        for (var cell : row) {
            int column = cell.getColumnIndex();
            if (MODEL_HEADERS.contains(label(text(row, column))) && NAME_HEADERS.contains(label(text(row, column + 1)))) {
                codes.add(column);
            }
        }
        return codes;
    }

    private Map<Integer, CatalogHeader> catalogHeaders(XSSFSheet sheet) {
        var modelsByRow = new HashMap<Integer, List<Integer>>();
        for (var row : sheet) {
            var models = modelColumns(row);
            if (!models.isEmpty()) modelsByRow.put(row.getRowNum(), models);
        }
        var headers = new HashMap<Integer, CatalogHeader>();
        modelsByRow.forEach((number, models) -> {
            var row = sheet.getRow(number);
            var partner = translatedHeader(row, models, modelsByRow);
            var primary = partner != null && englishModelHeader(row, models.getFirst()) ? partner : row;
            var secondary = primary == row ? partner : row;
            var prices = new ArrayList<PriceHeader>();
            for (int index = 0; index < models.size(); index++) {
                int end = index + 1 < models.size() ? models.get(index + 1) - 1 : Math.max(primary.getLastCellNum(),
                    secondary == null ? 0 : secondary.getLastCellNum());
                prices.add(priceHeader(primary, secondary, models.get(index), end));
            }
            headers.put(number, new CatalogHeader(models, prices));
        });
        return headers;
    }

    private Row translatedHeader(Row row, List<Integer> models, Map<Integer, List<Integer>> modelsByRow) {
        boolean english = englishModelHeader(row, models.getFirst());
        int adjacent = row.getRowNum() + (english ? -1 : 1);
        if (!models.equals(modelsByRow.get(adjacent))) return null;
        var candidate = row.getSheet().getRow(adjacent);
        return english != englishModelHeader(candidate, models.getFirst()) ? candidate : null;
    }

    private boolean englishModelHeader(Row row, int model) {
        return label(text(row, model)).startsWith("item");
    }

    private PriceHeader priceHeader(Row primary, Row secondary, int model, int end) {
        var layout = new ArrayList<String>();
        var reference = new ArrayList<Integer>();
        var ambiguous = new ArrayList<Integer>();
        var factory = new ArrayList<Integer>();
        boolean reachedPrice = false;
        for (int column = model; column < end; column++) {
            String first = label(text(primary, column));
            String second = label(text(secondary, column));
            if (WorkbookReferencePrice.FACTORY_PRICE_HEADERS.contains(first) || WorkbookReferencePrice.FACTORY_PRICE_HEADERS.contains(second)) {
                factory.add(column);
            } else if (WorkbookReferencePrice.factoryHeader(first) || WorkbookReferencePrice.factoryHeader(second)) {
                unassignedPriceColumn = true;
                if (!reachedPrice) layout.add(first.isEmpty() ? second : first);
                continue;
            } else if (WorkbookReferencePrice.HEADERS.contains(first) || WorkbookReferencePrice.HEADERS.contains(second)) {
                reference.add(column);
            } else if (WorkbookReferencePrice.AMBIGUOUS_HEADERS.contains(first) || WorkbookReferencePrice.AMBIGUOUS_HEADERS.contains(second)) {
                ambiguous.add(column);
            } else {
                if (!reachedPrice) layout.add(first.isEmpty() ? second : first);
                continue;
            }
            reachedPrice = true;
        }
        return new PriceHeader(layout, reference, ambiguous, factory);
    }

    private List<Columns> columns(Row row, CatalogHeader header, Map<List<String>, Set<PriceRoles>> priceRoles) {
        var codes = header.models();
        var result = new ArrayList<Columns>();
        for (int index = 0; index < codes.size(); index++) {
            int code = codes.get(index);
            int end = index + 1 == codes.size() ? row.getLastCellNum() : codes.get(index + 1) - 1;
            int photo = PICTURE_HEADERS.contains(label(text(row, code - 1))) ? code - 1 : -1;
            result.add(new Columns(code, code + 1, photo, field(row, code + 2, end, SIZE_HEADERS), -1, -1, -1,
                field(row, code + 2, end, COLOR_HEADERS), field(row, code + 2, end, MATERIAL_HEADERS),
                field(row, code + 2, end, CATEGORY_HEADERS), field(row, code + 2, end, WorkbookMaterial.DESCRIPTION_HEADERS),
                referencePriceColumn(header.prices().get(index), priceRoles), factoryPriceColumn(header.prices().get(index))));
        }
        return result;
    }

    private int field(Row row, int from, int end, Set<String> names) {
        for (int column = from; column < end; column++) {
            if (names.contains(label(text(row, column)))) return column;
        }
        return -1;
    }

    private int factoryPriceColumn(PriceHeader price) {
        if (price.factory().size() > 1) unassignedPriceColumn = true;
        return price.factory().size() == 1 ? price.factory().getFirst() : -1;
    }

    private int referencePriceColumn(PriceHeader price, Map<List<String>, Set<PriceRoles>> knownRoles) {
        int direct = price.directlyRecognized();
        if (direct >= 0) return direct;
        var matches = knownRoles.getOrDefault(price.layout(), Set.of());
        if (price.reference().isEmpty() && matches.size() == 1) {
            var known = matches.iterator().next();
            if (price.ambiguous().contains(known.reference()) && price.factory().stream().allMatch(known.factory()::contains)
                    && price.ambiguous().stream().allMatch(column -> column == known.reference() || known.factory().contains(column))) {
                return known.reference();
            }
        }
        if (!price.reference().isEmpty() || !price.ambiguous().isEmpty()) {
            unassignedPriceColumn = true;
        }
        return -1;
    }

    private String text(Row row, int column) {
        return row == null || column < 0 ? "" : formatter.formatCellValue(row.getCell(column)).strip();
    }

    static String label(String text) {
        return text.toLowerCase(Locale.ROOT).replaceAll("[\\s.()（）]", "").replace('×', 'x');
    }

    private Set<String> selectedPictureCodes(CellRangeAddress merge, CatalogSection section, Entry entry,
                                             List<SupplierWorkbookImages.Anchor> anchors, SupplierWorkbookImages.Picture cell) {
        int photo = entry.columns().picture();
        if (merge == null || merge.getFirstColumn() != photo || merge.getLastColumn() != photo
                || merge.getFirstRow() == merge.getLastRow() || merge.getFirstRow() < section.start()
                || merge.getLastRow() > section.end()) return Set.of();

        var descriptions = new HashSet<PictureDescription>();
        if (cell != null) descriptions.add(pictureDescription(cell));
        for (var anchor : anchors) {
            if (merge.isInRange(anchor.row(), anchor.column())) descriptions.add(pictureDescription(anchor.picture()));
        }
        descriptions.removeIf(description -> description.code().isEmpty());
        var codes = descriptions.stream().map(PictureDescription::code).distinct().toList();
        if (codes.isEmpty()) return Set.of();

        var group = section.rows().stream().filter(candidate -> candidate.columns().equals(entry.columns())
            && merge.isInRange(candidate.row().getRowNum(), photo)).toList();
        if (codes.size() == 1) {
            String code = codes.getFirst();
            // One model can label every view in a shared picture cell. A range names specific members.
            if (!RANGE.matcher(code).matches() && group.stream().anyMatch(row -> matchesGroupedCode(code, row.model()))) {
                return Set.of(code);
            }
        }
        var direct = new HashSet<String>();
        for (String code : codes) {
            if (matchesGroupedCode(code, entry.model())) direct.add(code);
        }
        if (!direct.isEmpty() || codes.size() == 1) return direct;

        // A picture can name a subgroup shared by several sizes, such as one type of desk leg.
        var qualified = descriptions.stream().filter(description -> matchesPictureQualifier(description, entry, group))
            .map(PictureDescription::code).distinct().toList();
        return qualified.size() == 1 ? Set.of(qualified.getFirst()) : Set.of();
    }

    private boolean matchesPictureQualifier(PictureDescription picture, Entry entry, List<Entry> group) {
        String qualifier = picture.qualifier();
        return !qualifier.isEmpty() && entry.name().contains(qualifier)
            && group.stream().anyMatch(row -> row.model().equalsIgnoreCase(picture.code()) && row.name().contains(qualifier))
            && group.stream().anyMatch(row -> !row.name().contains(qualifier));
    }

    private PictureDescription pictureDescription(SupplierWorkbookImages.Picture picture) {
        String description = picture.description().strip();
        var code = PICTURE_DESCRIPTION_CODE.matcher(description);
        if (!code.find() || code.group().length() < 5 || code.group().chars().noneMatch(Character::isDigit)) {
            return new PictureDescription("", "");
        }
        return new PictureDescription(code.group().toUpperCase(Locale.ROOT), description.substring(code.end()).strip());
    }

    private void addPicture(Map<String, Boolean> candidates, SupplierWorkbookImages pictures,
                            SupplierWorkbookImages.Picture picture, Entry entry, boolean nearby, Set<String> groupCodes) throws IOException {
        String code = pictureDescription(picture).code();
        boolean matches = !code.isEmpty() && matchesCode(code, entry.model());
        if (!nearby && !matches) return;
        try {
            String key = pictures.include(picture);
            candidates.merge(key, code.isEmpty() || matches || (nearby && groupCodes.contains(code)), Boolean::logicalOr);
        } catch (WorkbookPreviewCache.Limit error) {
            throw error;
        } catch (BusinessException error) {
            errors.add(entry.source().issue(error.getMessage()));
        }
    }

    private static boolean matchesGroupedCode(String description, String model) {
        if (matchesCode(description, model)) return true;
        var suffix = MODEL_WITH_SUFFIX.matcher(model);
        return suffix.matches() && matchesCode(description, suffix.group(1));
    }

    private static boolean matchesCode(String description, String model) {
        if (description.equalsIgnoreCase(model)) return true;
        var range = RANGE.matcher(description);
        if (!range.matches() || range.group(2).length() != range.group(3).length()) return false;
        if (!model.regionMatches(true, 0, range.group(1), 0, range.group(1).length())) return false;
        String suffix = model.substring(range.group(1).length());
        if (suffix.length() != range.group(2).length() || !suffix.matches("\\d{1,5}")) return false;
        int number = Integer.parseInt(suffix);
        return number >= Integer.parseInt(range.group(2)) && number <= Integer.parseInt(range.group(3));
    }

    /** 每个价格独立处理同一规格的重复行。有冲突的一列留空待核对。 */
    private final class VariantPrices {
        private final String label;
        private final Map<Variant, Price> values = new HashMap<>();
        private final Set<Variant> conflicts = new HashSet<>();

        VariantPrices(String label) { this.label = label; }

        void add(Variant variant, Price price) {
            if (price == null) return;
            Price earlier = values.putIfAbsent(variant, price);
            if (earlier != null && earlier.amount().compareTo(price.amount()) != 0 && conflicts.add(variant)) {
                errors.add(price.cell().issue("同一规格有多个" + label + "，请在商品预览中核对"));
            }
        }

        Price get(Variant variant) { return conflicts.contains(variant) ? null : values.get(variant); }
    }

    private SupplierProduct product(List<LocatedRow> rows) {
        // A price-only layout can repeat a model already described in the main catalog.
        List<LocatedRow> detailed = rows.stream().filter(r -> r.entry().columns().hasSize()).toList();
        List<LocatedRow> specifications = detailed.isEmpty() ? rows : detailed;
        var first = specifications.getFirst().entry();
        var variants = new LinkedHashMap<Variant, VariantEvidence>();
        var prices = new VariantPrices("售价");
        var factoryPrices = new VariantPrices("出厂价");
        for (var row : specifications) {
            var entry = row.entry();
            String rawMaterial = row.materialText();
            String explicit = WorkbookMaterial.explicit(rawMaterial);
            String scoped = WorkbookMaterial.scopedDescription(row.description(), entry.name(), text(entry.row(), entry.columns().size()),
                text(entry.row(), entry.columns().color()));
            String material = explicit.isEmpty() ? WorkbookMaterial.fromDescription(scoped) : explicit;
            MaterialSource source = !explicit.isEmpty() ? MaterialSource.COLUMN : material.isEmpty() ? null : MaterialSource.DESCRIPTION;
            var evidence = new VariantEvidence(row.description(), row.descriptionCell(), source, null, rawMaterial,
                row.pictures().entrySet().stream().filter(Map.Entry::getValue).map(Map.Entry::getKey).toList(), entry.source(), null);
            for (Variant variant : variants(entry, row.dimensions(), material)) {
                variants.merge(variant, evidence, (firstEvidence, next) -> firstEvidence.description().isEmpty() ? next : firstEvidence);
                prices.add(variant, row.price());
                factoryPrices.add(variant, row.factoryPrice());
            }
        }
        var candidates = new LinkedHashMap<String, Boolean>();
        for (var row : specifications) row.pictures().forEach((key, selected) -> candidates.merge(key, selected, Boolean::logicalOr));
        for (var row : rows) row.pictures().forEach((key, selected) -> candidates.merge(key, selected, Boolean::logicalOr));
        var images = new ArrayList<ImageCandidate>();
        int selected = 0;
        for (var candidate : candidates.entrySet()) {
            boolean include = candidate.getValue() && selected < MAX_IMAGES;
            images.add(new ImageCandidate(candidate.getKey(), include));
            if (include) selected++;
        }
        var resolvedVariants = new ArrayList<Variant>();
        var resolvedEvidence = new ArrayList<VariantEvidence>();
        variants.forEach((variant, evidence) -> {
            Price price = prices.get(variant);
            Price factory = factoryPrices.get(variant);
            resolvedVariants.add(variant.withPrices(price == null ? null : price.amount(), factory == null ? null : factory.amount()));
            resolvedEvidence.add(new VariantEvidence(evidence.description(), evidence.descriptionCell(), evidence.materialSource(),
                price == null ? null : price.cell(), evidence.materialText(), evidence.imageKeys(), evidence.specificationCell(),
                factory == null ? null : factory.cell()));
        });
        var input = new Input(null, null, first.name(), "", "", first.model(), resolvedVariants, List.of());
        var categories = rows.stream().map(LocatedRow::entry).map(entry -> text(entry.row(), entry.columns().category()))
            .filter(value -> !value.isBlank()).distinct().toList();
        if (categories.size() > 1) errors.add(first.source().issue("同型号在原表有多个品类，请核对"));
        return new SupplierProduct(input, rows.stream().map(r -> r.entry().source()).toList(), images,
            categories.size() == 1 ? categories.getFirst() : null, resolvedEvidence);
    }

    private DimensionCells readDimensions(Entry entry, List<CellRangeAddress> merges, int firstDataRow) {
        var columns = entry.columns();
        String raw = dimensionCell(entry, columns.size(), merges, firstDataRow).replaceAll("\\s+", " ").strip();
        return new DimensionCells(raw,
            dimensionText(dimensionCell(entry, columns.width(), merges, firstDataRow)),
            dimensionText(dimensionCell(entry, columns.depth(), merges, firstDataRow)),
            dimensionText(dimensionCell(entry, columns.height(), merges, firstDataRow)));
    }

    private String dimensionCell(Entry entry, int column, List<CellRangeAddress> merges, int firstDataRow) {
        if (column < 0) return "";
        int row = mergedValueRow(merges, entry.row().getRowNum(), column, firstDataRow);
        return text(entry.row().getSheet().getRow(row), column);
    }

    private List<Variant> variants(Entry entry, DimensionCells dimensions, String material) {
        String raw = dimensions.raw();
        String width = dimensions.width();
        String depth = dimensions.depth();
        String height = dimensions.height();
        if (width != null && depth != null) return List.of(variant(entry, raw, width, depth, height, material));
        var alternatives = TWO_WIDTHS.matcher(raw);
        if (alternatives.matches()) {
            return List.of(variant(entry, raw, alternatives.group(1), alternatives.group(3), alternatives.group(4), material),
                variant(entry, raw, alternatives.group(2), alternatives.group(3), alternatives.group(4), material));
        }
        var exact = THREE.matcher(raw);
        if (exact.matches()) return List.of(variant(entry, raw, exact.group(1), exact.group(2), exact.group(3), material));
        var circular = CIRCULAR.matcher(raw);
        if (circular.matches()) return List.of(variant(entry, raw, circular.group(1), circular.group(1), circular.group(2), material));
        var heights = TWO_HEIGHTS.matcher(raw);
        if (heights.matches()) return List.of(variant(entry, raw, heights.group(1), heights.group(2), null, material));
        return List.of(variant(entry, raw, width, depth, height, material));
    }

    private String dimensionText(String value) {
        var match = SINGLE_DIMENSION.matcher(value);
        return match.matches() ? match.group(1) : null;
    }

    private Variant variant(Entry entry, String raw, String width, String depth, String height, String material) {
        String name = width == null || depth == null ? "默认规格"
            : String.join("×", height == null ? List.of(width, depth) : List.of(width, depth, height));
        return new Variant(null, name, mm(width), mm(depth), mm(height), raw,
            text(entry.row(), entry.columns().color()), material, null);
    }

    private BigDecimal mm(String value) {
        return value == null ? null : new BigDecimal(value).stripTrailingZeros();
    }
}
