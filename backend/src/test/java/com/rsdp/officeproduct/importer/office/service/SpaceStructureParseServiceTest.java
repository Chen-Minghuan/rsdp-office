package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.common.BusinessException;
import com.rsdp.officeproduct.importer.config.SpaceStructureProperties;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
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
    private SpaceStructureService structureService;
    private SpaceStructureParseService service;

    @BeforeEach
    void setup() {
        access = mock(OfficeProjectAccessService.class);
        properties = new SpaceStructureProperties();
        properties.setMaxFileBytes(1024 * 1024);
        properties.setMaxExtractedTextChars(100_000);
        extractor = mock(SpaceStructureDocumentTextExtractor.class);
        client = mock(SpaceStructureClient.class);
        structureService = mock(SpaceStructureService.class);
        service = new SpaceStructureParseService(access, properties, extractor, client, structureService);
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
        when(structureService.get(PROJECT_ID)).thenReturn(new SpaceStructureDto(PROJECT_ID, List.of(
            new SpaceStructureDto.Floor("OFLR-1", "1F", 0, List.of(
                new SpaceStructureDto.Zone("Z1", "会议区", "#FACC15", 0, List.of()),
                new SpaceStructureDto.Zone("Z2", "接待区", "#22C55E", 1, List.of())), List.of()),
            new SpaceStructureDto.Floor("OFLR-2", "2F", 1, List.of(), List.of()))));
        when(client.parseStructure(anyString(), any())).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("1F", List.of(
                new SpaceStructureDraftDto.Zone("会议区", null, List.of("会议室")),
                new SpaceStructureDraftDto.Zone("接待区", null, List.of("前台"))),
                List.of("储物间")))));
        MockMultipartFile file = new MockMultipartFile("file", "需求.pdf", "application/pdf", pdf);

        var draft = service.parse(PROJECT_ID, file, "1-2");

        verify(access).requirePermission(PROJECT_ID, OfficeProjectPermission.EDIT);
        verify(extractor).extract("pdf", pdf, "1-2");
        verify(client).transcribePage(any());
        verify(structureService).get(PROJECT_ID);
        verify(client).parseStructure(argThat(text ->
            text != null && text.contains("1F 会议区 会议室") && text.contains("1F 接待区 前台")),
            argThat(existing -> existing != null
                && existing.floors().size() == 2
                && existing.floors().get(0).floorName().equals("1F")
                && existing.floors().get(0).zoneNames().equals(List.of("会议区", "接待区"))
                && existing.floors().get(1).floorName().equals("2F")
                && existing.floors().get(1).zoneNames().isEmpty()));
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
        when(client.parseStructure(anyString(), any())).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("1F", zones, List.of()))));
        when(structureService.get(PROJECT_ID)).thenReturn(new SpaceStructureDto(PROJECT_ID, List.of()));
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
        verify(structureService, never()).get(anyString());
        verifyNoInteractions(client);
    }

    @Test
    void parseStillWorksWhenExistingStructureCannotBeLoaded() {
        byte[] docx = "PK-docx".getBytes(StandardCharsets.UTF_8);
        when(extractor.extract(eq("docx"), any(), any())).thenReturn(new SpaceStructureDocumentTextExtractor.ExtractedDocument(0, List.of(
            new SpaceStructureDocumentTextExtractor.PageText(0, "一楼 会议区 会议室", null))));
        when(structureService.get(PROJECT_ID)).thenThrow(new BusinessException("空间结构读取失败"));
        when(client.parseStructure(anyString(), any())).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("一楼", List.of(
                new SpaceStructureDraftDto.Zone("会议区", null, List.of("会议室"))), List.of()))));
        MockMultipartFile file = new MockMultipartFile("file", "空间.docx",
            "application/vnd.openxmlformats-officedocument.wordprocessingml.document", docx);

        var draft = service.parse(PROJECT_ID, file, null);

        assertEquals("一楼", draft.floors().get(0).floorName());
        verify(client).parseStructure(eq("一楼 会议区 会议室"), argThat(existing ->
            existing != null && existing.floors().isEmpty()));
    }
}
