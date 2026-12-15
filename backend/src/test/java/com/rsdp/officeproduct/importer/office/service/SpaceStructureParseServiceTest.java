package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.service.SpaceStructureClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockMultipartFile;

import java.nio.charset.StandardCharsets;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class SpaceStructureParseServiceTest {
    private static final String PROJECT_ID = "OPRJ-1";

    private OfficeProjectAccessService access;
    private SpaceStructureProperties properties;
    private SpaceStructureDocumentTextExtractor extractor;
    private SpaceStructureClient client;
    private SpaceStructureParseService service;

    @BeforeEach
    void setup() {
        access = mock(OfficeProjectAccessService.class);
        properties = new SpaceStructureProperties();
        properties.setMaxFileBytes(1024 * 1024);
        properties.setMaxExtractedTextChars(100_000);
        extractor = mock(SpaceStructureDocumentTextExtractor.class);
        client = mock(SpaceStructureClient.class);
        service = new SpaceStructureParseService(access, properties, extractor, client);
    }

    @Test
    void inspectReturnsPdfPageCountWithProjectReadPermission() {
        byte[] pdf = "%PDF-1.4\ncontent".getBytes(StandardCharsets.UTF_8);
        when(extractor.inspectPageCount("pdf", pdf)).thenReturn(4);
        MockMultipartFile file = new MockMultipartFile("file", "需求.pdf", "application/pdf", pdf);

        var result = service.inspect(PROJECT_ID, file);

        assertEquals(4, result.pageCount());
        verify(access).requireProjectRead(PROJECT_ID);
    }

    @Test
    void parseCombinesTextPagesAndOcrForScannedPagesAndAssignsDistinctZoneColors() {
        byte[] pdf = "%PDF-1.4\ncontent".getBytes(StandardCharsets.UTF_8);
        when(extractor.extract("pdf", pdf, "1-2")).thenReturn(new SpaceStructureDocumentTextExtractor.ExtractedDocument(4, List.of(
            new SpaceStructureDocumentTextExtractor.PageText(1, "1F 会议区 会议室", null),
            new SpaceStructureDocumentTextExtractor.PageText(2, "", new byte[200]))));
        when(client.transcribePage(any())).thenReturn("1F 接待区 前台");
        when(client.parseStructure(anyString())).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("1F", List.of(
                new SpaceStructureDraftDto.Zone("会议区", null, List.of("会议室")),
                new SpaceStructureDraftDto.Zone("接待区", null, List.of("前台"))),
                List.of("储物间")))));
        MockMultipartFile file = new MockMultipartFile("file", "需求.pdf", "application/pdf", pdf);

        var draft = service.parse(PROJECT_ID, file, "1-2");

        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        verify(extractor).extract("pdf", pdf, "1-2");
        verify(client).transcribePage(any());
        verify(client).parseStructure(argThat(text ->
            text != null && text.contains("1F 会议区 会议室") && text.contains("1F 接待区 前台")));
        assertEquals(2, draft.floors().get(0).zones().size());
        String firstColor = draft.floors().get(0).zones().get(0).color();
        String secondColor = draft.floors().get(0).zones().get(1).color();
        assertNotNull(firstColor);
        assertNotNull(secondColor);
        assertNotEquals(firstColor, secondColor);
    }

    @Test
    void parseAssignsDistinctColorsBeyondTheBuiltInPalette() {
        byte[] docx = "PK-docx".getBytes(StandardCharsets.UTF_8);
        when(extractor.extract(eq("docx"), any(), any())).thenReturn(new SpaceStructureDocumentTextExtractor.ExtractedDocument(0, List.of(
            new SpaceStructureDocumentTextExtractor.PageText(0, "空间清单", null))));
        List<SpaceStructureDraftDto.Zone> zones = new java.util.ArrayList<>();
        for (int index = 0; index < 13; index++) {
            zones.add(new SpaceStructureDraftDto.Zone("分区" + index, null, List.of("空间" + index)));
        }
        when(client.parseStructure(anyString())).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("1F", zones, List.of()))));
        MockMultipartFile file = new MockMultipartFile("file", "空间.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx);

        var draft = service.parse(PROJECT_ID, file, null);

        assertEquals(13, draft.floors().get(0).zones().size());
        assertEquals(13, draft.floors().get(0).zones().stream().map(SpaceStructureDraftDto.Zone::color).distinct().count());
    }

    @Test
    void parseRejectsUnsupportedFilesAndEmptyDocuments() {
        MockMultipartFile txt = new MockMultipartFile("file", "需求.txt", "text/plain", "hello".getBytes(StandardCharsets.UTF_8));
        BusinessException unsupported = assertThrows(BusinessException.class, () -> service.parse(PROJECT_ID, txt, null));
        assertTrue(unsupported.getMessage().contains("仅支持 PDF、DOC、DOCX"));

        MockMultipartFile pdf = new MockMultipartFile("file", "需求.pdf", "application/pdf", "%PDF-1.4".getBytes(StandardCharsets.UTF_8));
        when(extractor.extract(eq("pdf"), any(), any())).thenReturn(new SpaceStructureDocumentTextExtractor.ExtractedDocument(1, List.of(
            new SpaceStructureDocumentTextExtractor.PageText(1, "  ", null))));
        BusinessException empty = assertThrows(BusinessException.class, () -> service.parse(PROJECT_ID, pdf, null));
        assertTrue(empty.getMessage().contains("未读取到"));
        verifyNoInteractions(client);
    }
}
