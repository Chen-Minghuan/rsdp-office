package com.rsdp.officeproduct.importer.office.service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.rsdp.officeproduct.importer.office.dto.L2AssetJobDto;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Stream;

/** L2 按需生成：产物只存在本服务临时目录，停止服务即删除，不写前端持久资产库。 */
@Slf4j
@Service
@RequiredArgsConstructor
public class L2AssetJobService {
    private static final Pattern PRODUCT_ID = Pattern.compile("[A-Za-z0-9_-]{1,96}");
    private static final Pattern ASSET_KEY = Pattern.compile("[A-Za-z0-9_-]{1,180}");
    private static final Pattern PROBLEM_MESSAGE = Pattern.compile("\\\"problem\\\"\\s*:\\s*\\\"([^\\\"]+)\\\"");
    private static final Pattern ERROR_MESSAGE = Pattern.compile("Error: ([^\\r\\n]+)");
    private static final ObjectMapper OBJECT_MAPPER = new ObjectMapper();
    private static final Duration JOB_TIMEOUT = Duration.ofMinutes(8);
    static final int GENERATOR_VERSION = 8;

    private final JdbcTemplate jdbc;
    private final Path assetRoot = createAssetRoot();
    private final ExecutorService executor = Executors.newSingleThreadExecutor(runnable -> {
        Thread thread = new Thread(runnable, "l2-asset-worker");
        thread.setDaemon(true);
        return thread;
    });

    public L2AssetJobDto enqueue(String productId) {
        String id = normalize(productId);
        L2AssetJobDto current = find(id);
        if (current != null && ("pending".equals(current.getStatus()) || "running".equals(current.getStatus())) && currentVersion(id) == GENERATOR_VERSION) return current;
        if (current != null && java.util.Set.of("pipeline_valid", "approved").contains(current.getStatus()) && hasCurrentAsset(id)) return current;

        jdbc.update("""
            insert into office_l2_asset_job(product_id, status, message, updated_at, generator_version)
            values (?, 'pending', null, now(), ?)
            on conflict (product_id) do update set status = 'pending', message = null, updated_at = now(), generator_version = excluded.generator_version
            """, id, GENERATOR_VERSION);
        executor.submit(() -> run(id));
        return find(id);
    }

    public List<L2AssetJobDto> statuses(List<String> productIds) {
        List<String> ids = productIds.stream().map(this::normalize).distinct().toList();
        if (ids.isEmpty()) return List.of();
        String placeholders = String.join(",", java.util.Collections.nCopies(ids.size(), "?"));
        return jdbc.query("select product_id, status, message, updated_at from office_l2_asset_job where product_id in ("
            + placeholders + ") order by updated_at", (rs, row) -> {
            L2AssetJobDto dto = new L2AssetJobDto();
            dto.setProductId(rs.getString("product_id"));
            dto.setStatus(rs.getString("status"));
            dto.setMessage(rs.getString("message"));
            dto.setUpdatedAt(rs.getObject("updated_at", java.time.OffsetDateTime.class));
            return dto;
        }, ids.toArray());
    }

    private L2AssetJobDto find(String productId) {
        List<L2AssetJobDto> rows = statuses(List.of(productId));
        return rows.isEmpty() ? null : rows.get(0);
    }

    public Map<String, Object> preview(String productId) {
        return preview(productId, false);
    }

    private Map<String, Object> preview(String productId, boolean currentOnly) {
        String id = normalize(productId);
        if (!Files.isDirectory(assetRoot)) throw new IllegalArgumentException("该商品尚未生成 L2 资产");
        try (Stream<Path> paths = Files.list(assetRoot)) {
            return paths.map(path -> path.resolve("asset.json"))
                .filter(Files::isRegularFile)
                .map(this::readAsset)
                .filter(Objects::nonNull)
                .filter(asset -> id.equals(asset.get("productId")))
                .filter(asset -> !currentOnly || GENERATOR_VERSION == ((Number) asset.getOrDefault("generatorVersion", 1)).intValue())
                .max(Comparator.comparing(asset -> String.valueOf(asset.getOrDefault("generatedAt", ""))))
                .orElseThrow(() -> new IllegalArgumentException("该商品尚未生成 L2 资产"));
        } catch (IOException failure) {
            throw new IllegalStateException("读取 L2 生成预览失败", failure);
        }
    }

    public Path assetFile(String productId, String view) {
        Map<String, Object> asset = preview(productId, true);
        String key = String.valueOf(asset.get("key"));
        if (!ASSET_KEY.matcher(key).matches()) throw new IllegalArgumentException("L2 资产键不合法");
        String fileName = switch (view) {
            case "model" -> key + ".glb";
            case "top", "front", "side", "3q" -> key + "_" + view + ".png";
            default -> throw new IllegalArgumentException("L2 文件类型不合法");
        };
        Path directory = assetRoot.resolve(key).normalize();
        Path file = directory.resolve(fileName).normalize();
        if (!file.startsWith(directory) || !Files.isRegularFile(file)) throw new IllegalArgumentException("L2 文件不存在");
        return file;
    }

    boolean hasAsset(String productId) {
        try { assetFile(productId, "model"); return true; }
        catch (IllegalArgumentException missing) { return false; }
    }

    boolean hasCurrentAsset(String productId) {
        return hasAsset(productId) && currentVersion(productId) == GENERATOR_VERSION;
    }

    int currentVersion(String productId) {
        List<Integer> versions = jdbc.query("select generator_version from office_l2_asset_job where product_id = ?",
            (rs, row) -> rs.getInt("generator_version"), productId);
        return versions.isEmpty() ? 0 : versions.get(0);
    }

    private Map<String, Object> readAsset(Path path) {
        try {
            return OBJECT_MAPPER.readValue(Files.readString(path), new TypeReference<>() {});
        } catch (IOException failure) {
            log.warn("忽略无法读取的 L2 资产记录 {}", path, failure);
            return null;
        }
    }

    private void run(String productId) {
        update(productId, "running", null);
        String message = "数值检查通过，自动示意待复核";
        String status = "pipeline_valid";
        try {
            ProcessBuilder builder = new ProcessBuilder("node", "scripts/l2/l2-asset-worker.mjs", "--product", productId)
                .directory(frontendDir().toFile())
                .redirectErrorStream(true);
            builder.environment().put("RSDP_L2_OUTPUT_DIR", assetRoot.toString());
            Process process = builder.start();
            byte[] output = process.getInputStream().readAllBytes();
            boolean finished = process.waitFor(JOB_TIMEOUT.toSeconds(), TimeUnit.SECONDS);
            if (!finished) {
                process.destroyForcibly();
                status = "failed";
                message = "生成超时";
            } else if (process.exitValue() != 0) {
                status = process.exitValue() == 2 ? "rejected" : "failed";
                message = tail(new String(output, StandardCharsets.UTF_8));
            }
            log.info("L2 任务结束 product={} status={} message={}", productId, status, message);
        } catch (IOException | InterruptedException failure) {
            if (failure instanceof InterruptedException) Thread.currentThread().interrupt();
            status = "failed";
            message = failure.getMessage();
            log.warn("L2 任务失败 product={}", productId, failure);
        }
        update(productId, status, message);
    }

    private Path frontendDir() {
        Path cwd = Paths.get("").toAbsolutePath();
        for (Path candidate : candidatePaths(cwd)) {
            if (Files.exists(candidate.resolve("scripts/l2/l2-asset-worker.mjs"))) return candidate;
        }
        throw new IllegalStateException("找不到 frontend/scripts/l2/l2-asset-worker.mjs");
    }

    private List<Path> candidatePaths(Path cwd) {
        List<Path> paths = new ArrayList<>();
        paths.add(cwd.resolve("frontend"));
        if (cwd.getParent() != null) paths.add(cwd.getParent().resolve("frontend"));
        paths.add(cwd);
        return paths;
    }

    private static Path createAssetRoot() {
        try { return Files.createTempDirectory("rsdp-office-l2-").toAbsolutePath().normalize(); }
        catch (IOException failure) { throw new IllegalStateException("创建 L2 临时目录失败", failure); }
    }

    private void update(String productId, String status, String message) {
        String text = message == null ? null : message.substring(0, Math.min(500, message.length()));
        jdbc.update("update office_l2_asset_job set status = ?, message = ?, updated_at = now() where product_id = ?",
            status, text, productId);
    }

    private String normalize(String productId) {
        String id = productId == null ? "" : productId.trim();
        if (!PRODUCT_ID.matcher(id).matches()) throw new IllegalArgumentException("商品 ID 不合法");
        return id;
    }

    private String tail(String text) {
        var problem = PROBLEM_MESSAGE.matcher(text);
        if (problem.find()) return problem.group(1);
        var error = ERROR_MESSAGE.matcher(text);
        if (error.find()) return error.group(1).trim();
        String compact = text.replaceAll("\\s+", " ").trim();
        return compact.length() <= 400 ? compact : compact.substring(compact.length() - 400);
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
        try {
            if (!Files.isDirectory(assetRoot)) return;
            List<Path> paths;
            try (Stream<Path> walk = Files.walk(assetRoot)) { paths = new ArrayList<>(walk.toList()); }
            paths.sort(Comparator.reverseOrder());
            for (Path path : paths) Files.deleteIfExists(path);
        } catch (IOException failure) {
            log.warn("清理 L2 临时目录失败 {}", assetRoot, failure);
        }
    }
}
