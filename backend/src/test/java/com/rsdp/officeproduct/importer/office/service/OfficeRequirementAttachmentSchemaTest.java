package com.rsdp.officeproduct.importer.office.service;

import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.ClassPathResource;

import java.io.IOException;
import java.lang.reflect.Field;
import java.lang.reflect.ParameterizedType;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.LocalDateTime;
import java.util.Arrays;
import java.util.Map;
import java.util.stream.Collectors;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

class OfficeRequirementAttachmentSchemaTest {

    private static final String MIGRATION_PATH =
        "db/migrations/20261212_office_project_requirement_attachment.sql";

    @Test
    void attachmentSchemaAndJavaContractsMatchTheRequiredBoundary() throws Exception {
        String migration = readResource(MIGRATION_PATH);
        assertAttachmentTable(migration);
        assertAttachmentTable(readResource("db/schema.sql"));
        assertMigrationIsRegistered();

        Class<?> entity = Class.forName(
            "com.rsdp.officeproduct.importer.office.entity.OfficeRequirementAttachment");
        TableName tableName = entity.getAnnotation(TableName.class);
        assertNotNull(tableName);
        assertEquals("office_project_requirement_attachment", tableName.value());
        assertNotNull(entity.getDeclaredField("attachmentId").getAnnotation(TableId.class));
        assertFields(entity, Map.ofEntries(
            Map.entry("attachmentId", String.class),
            Map.entry("projectId", String.class),
            Map.entry("originalFilename", String.class),
            Map.entry("fileExtension", String.class),
            Map.entry("mediaType", String.class),
            Map.entry("sizeBytes", Long.class),
            Map.entry("sha256", String.class),
            Map.entry("storageKey", String.class),
            Map.entry("parseStatus", String.class),
            Map.entry("extractedText", String.class),
            Map.entry("textLength", Integer.class),
            Map.entry("parserVersion", String.class),
            Map.entry("parseError", String.class),
            Map.entry("uploadedBy", String.class),
            Map.entry("createdAt", LocalDateTime.class),
            Map.entry("updatedAt", LocalDateTime.class)
        ));

        Class<?> mapper = Class.forName(
            "com.rsdp.officeproduct.importer.office.mapper.OfficeRequirementAttachmentMapper");
        assertTrue(mapper.isInterface());
        assertTrue(BaseMapper.class.isAssignableFrom(mapper));
        ParameterizedType baseMapper = assertInstanceOf(ParameterizedType.class,
            mapper.getGenericInterfaces()[0]);
        assertEquals(BaseMapper.class, baseMapper.getRawType());
        assertEquals(entity, baseMapper.getActualTypeArguments()[0]);

        Class<?> dto = Class.forName(
            "com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentDto");
        assertFields(dto, Map.of(
            "attachmentId", String.class,
            "fileName", String.class,
            "fileType", String.class,
            "fileSize", Long.class,
            "parseStatus", String.class,
            "parseError", String.class,
            "uploadedAt", LocalDateTime.class
        ));

        Class<?> changeDto = Class.forName(
            "com.rsdp.officeproduct.importer.office.dto.OfficeRequirementAttachmentChangeDto");
        assertFields(changeDto, Map.of(
            "attachment", dto,
            "requirementsRevision", Integer.class
        ));
    }

    private void assertAttachmentTable(String sql) {
        String normalized = sql.toLowerCase().replaceAll("\\s+", " ");
        assertTrue(normalized.contains(
            "create table if not exists office_project_requirement_attachment ("));
        for (String column : new String[] {
            "attachment_id varchar(64) primary key",
            "project_id varchar(64) not null references office_design_project(project_id) on delete cascade",
            "original_filename varchar(255) not null",
            "file_extension varchar(8) not null",
            "media_type varchar(128) not null",
            "size_bytes bigint not null",
            "sha256 char(64) not null",
            "storage_key varchar(512) not null",
            "parse_status varchar(16) not null",
            "extracted_text text",
            "text_length integer not null default 0",
            "parser_version varchar(64)",
            "parse_error text",
            "uploaded_by varchar(64)",
            "created_at timestamp not null default now()",
            "updated_at timestamp not null default now()"
        }) {
            assertTrue(normalized.contains(column), () -> "Missing column contract: " + column);
        }
        assertTrue(normalized.contains(
            "create index if not exists idx_office_requirement_attachment_project " +
                "on office_project_requirement_attachment(project_id, created_at, attachment_id)"));
    }

    private void assertMigrationIsRegistered() throws IOException {
        Path source = Path.of("src/main/java/com/rsdp/officeproduct/importer/config/SchemaInitializer.java");
        if (!Files.exists(source)) {
            source = Path.of("backend").resolve(source);
        }
        assertTrue(Files.readString(source).contains('"' + MIGRATION_PATH + '"'));
    }

    private void assertFields(Class<?> type, Map<String, Class<?>> expected) {
        Map<String, Class<?>> actual = Arrays.stream(type.getDeclaredFields())
            .collect(Collectors.toMap(Field::getName, Field::getType));
        assertEquals(expected.keySet(), actual.keySet());
        expected.forEach((name, fieldType) -> assertEquals(fieldType, actual.get(name), name));
    }

    private String readResource(String path) throws IOException {
        ClassPathResource resource = new ClassPathResource(path);
        assertTrue(resource.exists(), () -> "Missing required resource: " + path);
        try (var input = resource.getInputStream()) {
            return new String(input.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
