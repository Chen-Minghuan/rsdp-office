package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.controller.OfficeProjectSpaceStructureController;
import com.rsdp.officeproduct.importer.office.dto.SpaceDocumentInspectDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDraftDto;
import com.rsdp.officeproduct.importer.office.dto.SpaceStructureDto;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

class OfficeProjectSpaceStructureControllerTest {
    @Test
    void exposesStructureReadSaveInspectAndParseEndpoints() throws Exception {
        SpaceStructureService service = mock(SpaceStructureService.class);
        SpaceStructureParseService parseService = mock(SpaceStructureParseService.class);
        SpaceStructureDto dto = new SpaceStructureDto("OPRJ-1", List.of(
            new SpaceStructureDto.Floor("OFLR-1", "1F", 0,
                List.of(new SpaceStructureDto.Zone("OSZ-1", "会议区", "#FACC15", 0,
                    List.of(new SpaceStructureDto.Space("OSP-1", "会议室", 0, "CZ-1")))),
                List.of(new SpaceStructureDto.Space("OSP-2", "储物间", 1, null)))));
        when(service.get("OPRJ-1")).thenReturn(dto);
        when(service.save(eq("OPRJ-1"), any())).thenReturn(dto);
        when(parseService.inspect(eq("OPRJ-1"), any())).thenReturn(new SpaceDocumentInspectDto(5));
        when(parseService.parse(eq("OPRJ-1"), any(), eq("2-4"))).thenReturn(new SpaceStructureDraftDto(List.of(
            new SpaceStructureDraftDto.Floor("1F", List.of(
                new SpaceStructureDraftDto.Zone("会议区", "#FACC15", List.of("会议室"))), List.of()))));
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeProjectSpaceStructureController(service, parseService)).build();

        mvc.perform(get("/api/v1/office/projects/OPRJ-1/space-structure"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.floors[0].zones[0].spaces[0].canvasZoneId").value("CZ-1"))
            .andExpect(jsonPath("$.data.floors[0].ungroupedSpaces[0].name").value("储物间"));

        mvc.perform(put("/api/v1/office/projects/OPRJ-1/space-structure")
                .contentType(MediaType.APPLICATION_JSON)
                .content("""
                    {"projectId":"OPRJ-1","floors":[{"floorId":"OFLR-1","floorName":"1F","sortOrder":0,
                    "zones":[{"zoneId":"OSZ-1","name":"会议区","color":"#FACC15","sortOrder":0,
                    "spaces":[{"spaceId":"OSP-1","name":"会议室","sortOrder":0}]}],
                    "ungroupedSpaces":[]}]}
                    """))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.projectId").value("OPRJ-1"));
        ArgumentCaptor<SpaceStructureDto> saved = ArgumentCaptor.forClass(SpaceStructureDto.class);
        verify(service).save(eq("OPRJ-1"), saved.capture());
        assertEquals("会议区", saved.getValue().floors().get(0).zones().get(0).name());
        assertEquals("会议室", saved.getValue().floors().get(0).zones().get(0).spaces().get(0).name());

        MockMultipartFile pdf = new MockMultipartFile("file", "需求.pdf", "application/pdf", "%PDF-1.4".getBytes());
        mvc.perform(multipart("/api/v1/office/projects/OPRJ-1/space-structure/inspect").file(pdf))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.pageCount").value(5));

        mvc.perform(multipart("/api/v1/office/projects/OPRJ-1/space-structure/parse").file(pdf).param("pages", "2-4"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.floors[0].zones[0].spaces[0]").value("会议室"));
        verify(parseService).parse(eq("OPRJ-1"), any(), eq("2-4"));
    }

    @Test
    void exposesFloorSpaceOrderEndpoint() throws Exception {
        SpaceStructureService service = mock(SpaceStructureService.class);
        SpaceStructureParseService parseService = mock(SpaceStructureParseService.class);
        SpaceStructureDto dto = new SpaceStructureDto("OPRJ-1", List.of(
            new SpaceStructureDto.Floor("OFLR-1", "1F", 0, List.of(), List.of(
                new SpaceStructureDto.Space("OSP-2", "储物间", 0, "CZ-2"),
                new SpaceStructureDto.Space("OSP-1", "会议室", 1, "CZ-1")))));
        when(service.get("OPRJ-1")).thenReturn(dto);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeProjectSpaceStructureController(service, parseService)).build();

        mvc.perform(put("/api/v1/office/projects/OPRJ-1/space-structure/floors/OFLR-1/order")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"revision\":3,\"spaceIds\":[\"OSP-2\",\"OSP-1\"]}"))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.data.floors[0].ungroupedSpaces[0].name").value("储物间"))
            .andExpect(jsonPath("$.data.floors[0].ungroupedSpaces[1].name").value("会议室"));
        verify(service).reorderFloorSpaces("OPRJ-1", "OFLR-1", 3, List.of("OSP-2", "OSP-1"));
    }
}
