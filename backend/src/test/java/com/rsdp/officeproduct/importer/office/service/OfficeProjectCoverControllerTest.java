package com.rsdp.officeproduct.importer.office.service;

import com.rsdp.officeproduct.importer.office.controller.OfficeProjectCoverController;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

class OfficeProjectCoverControllerTest {

    private static final byte[] PNG = new byte[]{
        (byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D
    };

    @TempDir
    Path tempDir;

    private final OfficeProjectCoverService service = mock(OfficeProjectCoverService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new OfficeProjectCoverController(service)).build();

    @Test
    void returnsNotFoundWhenProjectHasNoUploadedCover() throws Exception {
        mvc.perform(get("/api/v1/office/projects/OPRJ-1/reference-image"))
            .andExpect(status().isNotFound());
        verify(service).find("OPRJ-1");
    }

    @Test
    void returnsImageBytesWithMediaTypeAndNoStore() throws Exception {
        Path image = tempDir.resolve("cover.png");
        Files.write(image, PNG);
        when(service.find("OPRJ-1")).thenReturn(new OfficeProjectCoverService.ProjectCover(image, MediaType.IMAGE_PNG));

        mvc.perform(get("/api/v1/office/projects/OPRJ-1/reference-image"))
            .andExpect(status().isOk())
            .andExpect(content().contentType(MediaType.IMAGE_PNG))
            .andExpect(content().bytes(PNG))
            .andExpect(header().string("Cache-Control", containsString("no-store")));
    }

    @Test
    void acceptsMultipartCoverAndDelegatesToService() throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "cover.png", "image/png", PNG);

        mvc.perform(multipart("/api/v1/office/projects/OPRJ-1/reference-image").file(file))
            .andExpect(status().isOk())
            .andExpect(jsonPath("$.code").value(200));
        verify(service).save(eq("OPRJ-1"), any(MultipartFile.class));
    }
}
