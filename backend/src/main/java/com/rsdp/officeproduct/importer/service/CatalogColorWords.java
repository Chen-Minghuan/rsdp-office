package com.rsdp.officeproduct.importer.service;

import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * 商品颜色文本的拆词规则。导入商品的颜色字段是自由文本，既有「胡桃色 黑色」「暮山黑橡+电力轨道」
 * 这样的复合写法，也混有配置、工艺和图样说明。筛选按单个颜色词进行：一个商品含多个颜色词时，
 * 选其中任意一个词都应命中该商品，配置类词条不作为颜色选项。
 */
public final class CatalogColorWords {
    private static final Pattern SEPARATORS = Pattern.compile("[+\\s/／，,、]+");
    /** 硬件、配置、工艺与图样说明都不是颜色，含这些词的词条整体排除。 */
    private static final Pattern NON_COLOR = Pattern.compile(
        "灯带|带灯|电力轨道|轨道|独立副柜|副柜|独立升降台|升降台|双电机|电机|烧水壶|乌金石|茶盘"
            + "|铝框|钢脚|生态皮|图样|手绘|不统一");
    /** 词尾的工艺后缀不属于颜色本身，剥掉后再判断颜色词。 */
    private static final List<String> FINISH_SUFFIXES = List.of("实色漆", "混纺");

    private CatalogColorWords() {
    }

    /** 拆出一段颜色文本里的全部颜色词，保持出现顺序并去重。 */
    public static Set<String> words(String raw) {
        Set<String> words = new LinkedHashSet<>();
        if (raw == null) return words;
        for (String part : SEPARATORS.split(raw)) {
            String word = stripFinish(part.strip());
            if (word.isEmpty() || NON_COLOR.matcher(word).find()) continue;
            words.add(word);
        }
        return words;
    }

    /**
     * 商品颜色文本是否包含筛选值的颜色词。「黑」与「黑色」等同义写法视为同一颜色。
     * 筛选值同样用 words() 拆词并要求全部颜色词命中（AND），兼容旧缓存/旧链接里的整段原始颜色值；
     * 筛选值拆词后为空（空串或全是配置词）时不匹配。
     */
    public static boolean matches(String raw, String color) {
        if (color == null || color.isBlank()) return false;
        Set<String> wantedKeys = new LinkedHashSet<>();
        for (String word : words(color)) {
            wantedKeys.add(key(word));
        }
        if (wantedKeys.isEmpty()) return false;
        Set<String> actualKeys = new LinkedHashSet<>();
        for (String word : words(raw)) {
            actualKeys.add(key(word));
        }
        return actualKeys.containsAll(wantedKeys);
    }

    /** 展开多段原始颜色文本，按同义颜色归并成单色选项列表。 */
    public static List<String> expand(Collection<String> raws) {
        Map<String, String> displayByKey = new LinkedHashMap<>();
        for (String raw : raws) {
            for (String word : words(raw)) {
                String key = key(word);
                String current = displayByKey.get(key);
                // 同义写法只保留一个选项，优先展示带「色」的写法（如「黑色」而不是「黑」）。
                if (current == null || !current.endsWith("色") && word.endsWith("色")) {
                    displayByKey.put(key, display(key, word));
                }
            }
        }
        return List.copyOf(displayByKey.values());
    }

    /** 在原始颜色文本里挑出包含选中颜色词的条目，用于把它们下推成数据库的精确匹配集合。 */
    public static List<String> rawsContaining(Collection<String> raws, String color) {
        return raws.stream().filter(raw -> matches(raw, color)).toList();
    }

    /** 匹配键：忽略末尾「色」字，让「黑/黑色」「灰/灰色」「胡桃/胡桃色」归为同一颜色。 */
    private static String key(String word) {
        return word.length() > 1 && word.endsWith("色") ? word.substring(0, word.length() - 1) : word;
    }

    private static String display(String key, String word) {
        if (key.length() == 1) return key + "色";
        return word.endsWith("色") ? word : key;
    }

    private static String stripFinish(String word) {
        String result = word;
        boolean stripped = true;
        while (stripped) {
            stripped = false;
            for (String suffix : FINISH_SUFFIXES) {
                if (result.length() > suffix.length() && result.endsWith(suffix)) {
                    result = result.substring(0, result.length() - suffix.length()).strip();
                    stripped = true;
                }
            }
        }
        return result;
    }
}
