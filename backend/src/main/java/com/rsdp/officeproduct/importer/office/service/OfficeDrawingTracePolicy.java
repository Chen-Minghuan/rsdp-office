package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.rsdp.officeproduct.importer.common.BusinessException;

import java.util.Base64;
import java.util.regex.Pattern;

/** 有界的栅格底图和版本化描摹元数据随楼层画布保存。 */
final class OfficeDrawingTracePolicy {
    private static final int MAX_INLINE_LENGTH = 600_000;
    private static final Pattern ID = Pattern.compile("TRACE-[a-zA-Z0-9_-]{1,80}");
    private static final Pattern ASSET = Pattern.compile("/uploads/floor-plan/[a-zA-Z0-9_-]+\\.(?i:png|jpe?g|webp)");

    private OfficeDrawingTracePolicy() {
    }

    static void requireValid(JsonNode files) {
        if (!files.isArray() || files.isEmpty()) return;
        JsonNode file = files.get(0);
        JsonNode trace = file.path("trace");
        if (trace.isMissingNode() || trace.isNull()) return;
        JsonNode bounds = trace.path("previewBounds");
        JsonNode scale = trace.path("mmPerSourceUnit");
        String yAxis = trace.path("sourceYAxis").asText();
        if (!trace.isObject() || !trace.path("version").isIntegralNumber() || trace.path("version").intValue() != 1
            || file.path("drawingId").asText().isBlank() || !ID.matcher(trace.path("id").asText()).matches()
            || (!"up".equals(yAxis) && !"down".equals(yAxis))
            || !validSpan(bounds.path("minX"), bounds.path("maxX")) || !validSpan(bounds.path("minY"), bounds.path("maxY"))
            || (!scale.isMissingNode() && (!scale.isNumber() || !Double.isFinite(scale.doubleValue()) || scale.doubleValue() <= 0))
            || !validImage(trace.path("previewUrl").asText())) {
            throw new BusinessException("描摹底图格式、大小或坐标无效");
        }
    }

    private static boolean validSpan(JsonNode min, JsonNode max) {
        double span = max.doubleValue() - min.doubleValue();
        return min.isNumber() && max.isNumber() && Double.isFinite(span) && span > 0;
    }

    private static boolean validImage(String image) {
        if (image.startsWith("/")) return image.length() <= 256 && ASSET.matcher(image).matches();
        int comma = image.indexOf(',');
        if (image.length() > MAX_INLINE_LENGTH || comma < 0) return false;
        try {
            byte[] bytes = Base64.getDecoder().decode(image.substring(comma + 1));
            if (bytes.length < 12) return false;
            return switch (image.substring(0, comma)) {
                case "data:image/png;base64" -> prefix(bytes, 0, 137, 80, 78, 71, 13, 10, 26, 10);
                case "data:image/jpeg;base64" -> prefix(bytes, 0, 255, 216, 255);
                case "data:image/webp;base64" -> prefix(bytes, 0, 'R', 'I', 'F', 'F')
                    && prefix(bytes, 8, 'W', 'E', 'B', 'P');
                default -> false;
            };
        } catch (IllegalArgumentException invalidBase64) {
            return false;
        }
    }

    private static boolean prefix(byte[] bytes, int start, int... values) {
        for (int i = 0; i < values.length; i++) {
            if (Byte.toUnsignedInt(bytes[start + i]) != values[i]) return false;
        }
        return true;
    }
}
