package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.common.AccessDeniedException;
import com.rsdp.officeproduct.importer.common.BusinessException;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.ResultSetExtractor;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
public class OfficeHomepageService {
    private static final int MAX_IMAGE_BYTES = 5 * 1024 * 1024;
    private static final Set<String> CASE_IDS = Set.of(
        "lobby", "oriental", "nordic", "office", "meeting", "lounge", "industrial", "tech",
        "hospitality", "focus", "training", "booth", "townhall", "executive", "materials"
    );
    private static final Map<String, Integer> COPY_LIMITS = Map.ofEntries(
        Map.entry("brandCaption", 18), Map.entry("navGallery", 14), Map.entry("navStyles", 14),
        Map.entry("navWorkbench", 14), Map.entry("heroLabel", 34), Map.entry("heroCaption", 28),
        Map.entry("heroTitle", 36), Map.entry("heroDescription", 140), Map.entry("heroWorkbench", 12),
        Map.entry("heroCreate", 12), Map.entry("galleryTitle", 24), Map.entry("galleryDescription", 120),
        Map.entry("stylesTitle", 24), Map.entry("nextTitle", 32), Map.entry("nextDescription", 100),
        Map.entry("nextCreate", 12), Map.entry("nextWorkbench", 12), Map.entry("footerNote", 80)
    );
    private static final TypeReference<Map<String, String>> COPY_TYPE = new TypeReference<>() {};

    private final JdbcTemplate jdbc;
    private final ObjectMapper json;
    private final CurrentUserService users;

    public Snapshot read() {
        ResultSetExtractor<Snapshot> snapshot = row -> {
            Map<String, Entry<CaseContent>> cases = new LinkedHashMap<>();
            Map<String, String> images = new LinkedHashMap<>();
            List<String> removedCases = new ArrayList<>();
            Entry<Map<String, String>> copy = null;
            while (row.next()) {
                String slot = row.getString(1);
                String revision = row.getString(2);
                String payload = row.getString(3);
                if (slot.equals("copy")) {
                    copy = new Entry<>(revision, readCopy(payload));
                } else if (slot.startsWith("case/")) {
                    cases.put(slot.substring(5), new Entry<>(revision, readCase(payload)));
                } else if (slot.startsWith("image/")) {
                    images.put(slot.substring(6), revision);
                } else if (slot.startsWith("removed/")) {
                    removedCases.add(slot.substring(8));
                }
            }
            removedCases.forEach(id -> { cases.remove(id); images.remove(id); });
            return new Snapshot(copy, cases, images, removedCases);
        };
        return jdbc.query("SELECT slot, revision, payload::text FROM office_homepage_entry ORDER BY created_at, slot", snapshot);
    }

    public Entry<Map<String, String>> saveCopy(Edit<Map<String, String>> edit) {
        requireAdmin();
        return saveCopyContent(edit == null ? null : edit.value(), edit == null ? null : edit.revision());
    }

    @Transactional(rollbackFor = IOException.class)
    public CopyUpdate editCopyAndCover(CopyEdit edit, MultipartFile file) throws IOException {
        requireAdmin();
        if (edit == null) throw new BusinessException("首页文案字段不完整");
        lockEntry("hero");
        String imageRevision = saveEditedImage("hero", edit.imageRevision(), edit.restoreDefaultImage(), file);
        return new CopyUpdate(saveCopyContent(edit.value(), edit.revision()), imageRevision);
    }

    private Entry<Map<String, String>> saveCopyContent(Map<String, String> value, String revision) {
        if (value == null || !value.keySet().equals(COPY_LIMITS.keySet())) {
            throw new BusinessException("首页文案字段不完整");
        }
        Map<String, String> normalized = new LinkedHashMap<>();
        COPY_LIMITS.forEach((key, max) -> normalized.put(key, text(value.get(key), max, "首页文案")));
        return new Entry<>(save("copy", revision, serialize(normalized), null, null), normalized);
    }

    @Transactional
    public Entry<CaseContent> saveCase(String id, Edit<CaseContent> edit) {
        requireAdmin();
        lockActiveCase(id);
        CaseContent normalized = normalizeCase(edit == null ? null : edit.value());
        return saveCaseContent(id, edit.revision(), normalized);
    }

    @Transactional(rollbackFor = IOException.class)
    public CaseUpdate createCase(CaseContent content, MultipartFile file) throws IOException {
        requireAdmin();
        CaseContent normalized = normalizeCase(content);
        Image image = uploadedImage(file);
        String id = UUID.randomUUID().toString().replace("-", "");
        Entry<CaseContent> entry = saveCaseContent(id, null, normalized);
        return new CaseUpdate(id, entry, saveImage(id, null, image));
    }

    @Transactional(rollbackFor = IOException.class)
    public CaseUpdate editCase(String id, CaseEdit edit, MultipartFile file) throws IOException {
        requireAdmin();
        lockActiveCase(id);
        CaseContent normalized = normalizeCase(edit == null ? null : edit.value());
        String imageRevision = saveEditedImage(id, edit.imageRevision(), edit.restoreDefaultImage(), file);
        return new CaseUpdate(id, saveCaseContent(id, edit.revision(), normalized), imageRevision);
    }

    private String saveEditedImage(String id, String expectedRevision, boolean restoreDefault, MultipartFile file) throws IOException {
        if (restoreDefault && (file != null || !("hero".equals(id) || CASE_IDS.contains(id)))) {
            throw new BusinessException("此操作无法恢复默认图片");
        }
        String imageRevision = version(imageSlot(id));
        if (!Objects.equals(imageRevision, expectedRevision)) requireChanged(0);
        if (file != null) return saveImage(id, imageRevision, uploadedImage(file));
        if (restoreDefault && imageRevision != null) {
            jdbc.update("DELETE FROM office_homepage_entry WHERE slot = ?", imageSlot(id));
            return null;
        }
        return imageRevision;
    }

    @Transactional
    public void removeCase(String id, String revision, String imageRevision) {
        requireAdmin();
        lockActiveCase(id);
        String caseSlot = "case/" + id;
        String imageSlot = imageSlot(id);
        if (!Objects.equals(version(caseSlot), revision) || !Objects.equals(version(imageSlot), imageRevision)) requireChanged(0);
        if (CASE_IDS.contains(id)) {
            save("removed/" + id, null, "{}", null, null);
        } else {
            jdbc.update("DELETE FROM office_homepage_entry WHERE slot IN (?, ?)", caseSlot, imageSlot);
        }
    }

    private Entry<CaseContent> saveCaseContent(String id, String revision, CaseContent normalized) {
        return new Entry<>(save("case/" + id, revision, serialize(normalized), null, null), normalized);
    }

    private static CaseContent normalizeCase(CaseContent value) {
        if (value == null || value.palette() == null || value.palette().size() != 3) {
            throw new BusinessException("请填写完整案例信息与三个色板颜色");
        }
        List<Swatch> palette = value.palette().stream().map(swatch -> {
            if (swatch == null || swatch.color() == null || !swatch.color().matches("#[0-9a-fA-F]{6}")) {
                throw new BusinessException("色板颜色格式应为 #RRGGBB");
            }
            return new Swatch(text(swatch.name(), 16, "色板名称"), swatch.color());
        }).toList();
        return new CaseContent(
            text(value.title(), 36, "案例名称"), text(value.space(), 18, "空间类型"),
            text(value.style(), 18, "风格名称"), text(value.alt(), 90, "图片描述"),
            text(value.note(), 280, "案例介绍"), text(value.material(), 120, "材质建议"),
            text(value.furniture(), 120, "家具搭配"), palette
        );
    }

    @Transactional
    public String replaceImage(String id, String revision, MultipartFile file) throws IOException {
        requireAdmin();
        if ("hero".equals(id)) lockEntry(id);
        else lockActiveCase(id);
        return saveImage(id, revision, uploadedImage(file));
    }

    private static Image uploadedImage(MultipartFile file) throws IOException {
        if (file == null || file.getSize() < 12 || file.getSize() > MAX_IMAGE_BYTES) {
            throw new BusinessException("单张图片须有效且不超过 5 MB");
        }
        byte[] bytes = file.getBytes();
        return new Image(imageType(bytes), bytes);
    }

    private String saveImage(String id, String revision, Image image) {
        return save(imageSlot(id), revision, null, image.bytes(), image.mediaType());
    }

    @Transactional
    public void restoreImage(String id, String revision) {
        requireAdmin();
        if ("hero".equals(id)) {
            lockEntry(id);
        } else {
            lockActiveCase(id);
            if (!CASE_IDS.contains(id)) throw new BusinessException("此案例必须保留一张图片");
        }
        int changed = jdbc.update("DELETE FROM office_homepage_entry WHERE slot = ? AND revision = ?",
            imageSlot(id), revision);
        requireChanged(changed);
    }

    public Image readImage(String id, String revision) {
        return jdbc.query("""
            SELECT image_type, image_bytes FROM office_homepage_entry WHERE slot = ? AND revision = ?
            AND NOT EXISTS (SELECT 1 FROM office_homepage_entry WHERE slot = ?)
            """, (row, index) -> new Image(row.getString(1), row.getBytes(2)), imageSlot(id), revision, "removed/" + id)
            .stream().findFirst().orElse(null);
    }

    private void requireAdmin() {
        var user = users.currentUser();
        if (user == null || !Boolean.TRUE.equals(user.getIsSystemAdmin())) {
            throw new AccessDeniedException("只有系统管理员可以管理首页内容");
        }
    }

    private String save(String slot, String expectedRevision, String payload, byte[] bytes, String mediaType) {
        String revision = UUID.randomUUID().toString();
        int changed;
        if (expectedRevision == null) {
            changed = jdbc.update("""
                INSERT INTO office_homepage_entry (slot, revision, payload, image_bytes, image_type)
                VALUES (?, ?, CAST(? AS jsonb), ?, ?) ON CONFLICT (slot) DO NOTHING
                """, slot, revision, payload, bytes, mediaType);
        } else {
            changed = jdbc.update("""
                UPDATE office_homepage_entry
                SET revision = ?, payload = CAST(? AS jsonb), image_bytes = ?, image_type = ?, updated_at = current_timestamp
                WHERE slot = ? AND revision = ?
                """, revision, payload, bytes, mediaType, slot, expectedRevision);
        }
        requireChanged(changed);
        return revision;
    }

    private static void requireChanged(int changed) {
        if (changed != 1) throw new BusinessException(409, "内容已被更新，请刷新首页内容后再保存");
    }

    private static String caseId(String id) {
        if (id == null || !(CASE_IDS.contains(id) || id.matches("[0-9a-f]{32}"))) {
            throw new BusinessException(404, "案例不存在");
        }
        return id;
    }

    private void lockActiveCase(String id) {
        caseId(id);
        // 预置案例可能没有覆盖记录，按稳定 ID 锁定，防止保存或替换与删除交错。
        lockEntry(id);
        if (version("removed/" + id) != null || (!CASE_IDS.contains(id) && version("case/" + id) == null)) {
            throw new BusinessException(404, "案例不存在或已删除，请重新读取首页内容");
        }
    }

    private void lockEntry(String id) {
        jdbc.query("SELECT pg_advisory_xact_lock(hashtext(?))", (ResultSetExtractor<Void>) row -> null, "office-homepage/" + id);
    }

    private String version(String slot) {
        return jdbc.query("SELECT revision FROM office_homepage_entry WHERE slot = ?",
            (row, index) -> row.getString(1), slot).stream().findFirst().orElse(null);
    }

    private static String imageSlot(String id) {
        return "image/" + ("hero".equals(id) ? id : caseId(id));
    }

    private static String text(String value, int max, String field) {
        String cleaned = value == null ? "" : value.strip();
        if (cleaned.isBlank() || cleaned.length() > max || cleaned.indexOf('\0') >= 0) {
            throw new BusinessException(field + "须填写且不能超过 " + max + " 字");
        }
        return cleaned;
    }

    static String imageType(byte[] bytes) {
        if (bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) throw new BusinessException("图片大小无效");
        String header = HexFormat.of().formatHex(bytes, 0, 12);
        if (header.startsWith("89504e470d0a1a0a")) return "image/png";
        if (header.startsWith("ffd8ff")) return "image/jpeg";
        if (header.startsWith("52494646") && header.endsWith("57454250")) return "image/webp";
        throw new BusinessException("图片格式须为 JPG、PNG 或 WebP");
    }

    private String serialize(Object value) {
        try {
            return json.writeValueAsString(value);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("无法保存首页内容", error);
        }
    }

    private Map<String, String> readCopy(String payload) {
        try {
            return json.readValue(payload, COPY_TYPE);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("无法读取首页文案", error);
        }
    }

    private CaseContent readCase(String payload) {
        try {
            return json.readValue(payload, CaseContent.class);
        } catch (JsonProcessingException error) {
            throw new IllegalStateException("无法读取首页案例", error);
        }
    }

    public record Edit<T>(String revision, T value) {}
    public record Entry<T>(String revision, T value) {}
    public record CopyEdit(String revision, String imageRevision, boolean restoreDefaultImage, Map<String, String> value) {}
    public record CopyUpdate(Entry<Map<String, String>> copy, String imageRevision) {}
    public record CaseEdit(String revision, String imageRevision, boolean restoreDefaultImage, CaseContent value) {}
    public record CaseUpdate(String id, Entry<CaseContent> entry, String imageRevision) {}
    public record Swatch(String name, String color) {}
    public record CaseContent(String title, String space, String style, String alt, String note,
                              String material, String furniture, List<Swatch> palette) {}
    public record Snapshot(Entry<Map<String, String>> copy, Map<String, Entry<CaseContent>> cases,
                           Map<String, String> images, List<String> removedCases) {}
    public record Image(String mediaType, byte[] bytes) {}
}
