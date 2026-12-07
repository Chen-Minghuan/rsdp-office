package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CaseContent;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CaseEdit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CaseUpdate;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CopyEdit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.CopyUpdate;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.Edit;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.Entry;
import com.rsdp.officeproduct.importer.office.service.OfficeHomepageService.Snapshot;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.Map;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/v1/office")
@RequiredArgsConstructor
public class OfficeHomepageController {
    private final OfficeHomepageService service;

    @GetMapping("/homepage")
    public ResponseEntity<Result<Snapshot>> homepage() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.ok(service.read()));
    }

    @GetMapping("/homepage/images/{id}/{revision}")
    public ResponseEntity<byte[]> image(@PathVariable String id, @PathVariable String revision) {
        var image = service.readImage(id, revision);
        if (image == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok()
            .contentType(MediaType.parseMediaType(image.mediaType()))
            .cacheControl(CacheControl.maxAge(1, TimeUnit.HOURS).cachePrivate())
            .header("X-Content-Type-Options", "nosniff")
            .body(image.bytes());
    }

    @PutMapping(value = "/admin/homepage/copy", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Result<Entry<Map<String, String>>> copy(@RequestBody Edit<Map<String, String>> edit) {
        return Result.ok(service.saveCopy(edit));
    }

    @PutMapping(value = "/admin/homepage/copy", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<CopyUpdate> copyAndCover(@RequestPart CopyEdit edit, @RequestPart(required = false) MultipartFile file) throws IOException {
        return Result.ok(service.editCopyAndCover(edit, file));
    }

    @PutMapping(value = "/admin/homepage/cases/{id}", consumes = MediaType.APPLICATION_JSON_VALUE)
    public Result<Entry<CaseContent>> editCase(@PathVariable String id, @RequestBody Edit<CaseContent> edit) {
        return Result.ok(service.saveCase(id, edit));
    }

    @PostMapping(value = "/admin/homepage/cases", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<CaseUpdate> createCase(@RequestPart CaseContent value, @RequestPart MultipartFile file) throws IOException {
        return Result.ok(service.createCase(value, file));
    }

    @PutMapping(value = "/admin/homepage/cases/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<CaseUpdate> editCase(@PathVariable String id, @RequestPart CaseEdit edit,
                                       @RequestPart(required = false) MultipartFile file) throws IOException {
        return Result.ok(service.editCase(id, edit, file));
    }

    @DeleteMapping("/admin/homepage/cases/{id}")
    public Result<Void> removeCase(@PathVariable String id, @RequestParam(required = false) String revision,
                                   @RequestParam(required = false) String imageRevision) {
        service.removeCase(id, revision, imageRevision);
        return Result.ok(null);
    }

    @PutMapping(value = "/admin/homepage/images/{id}", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public Result<String> replaceImage(@PathVariable String id, @RequestParam(required = false) String revision,
                                       @RequestParam MultipartFile file) throws IOException {
        return Result.ok(service.replaceImage(id, revision, file));
    }

    @DeleteMapping("/admin/homepage/images/{id}")
    public Result<Void> restoreImage(@PathVariable String id, @RequestParam String revision) {
        service.restoreImage(id, revision);
        return Result.ok(null);
    }
}
