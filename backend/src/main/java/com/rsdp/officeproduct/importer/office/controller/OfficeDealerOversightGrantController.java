package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.DealerOversightGrants;
import com.rsdp.officeproduct.importer.office.service.OfficeDealerOversightGrantService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1/office/workspace/oversight-grants")
@RequiredArgsConstructor
public class OfficeDealerOversightGrantController {
    private final OfficeDealerOversightGrantService service;

    @GetMapping
    public ResponseEntity<Result<DealerOversightGrants>> get() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.ok(service.get()));
    }

    @PutMapping
    public ResponseEntity<Result<DealerOversightGrants>> update(@RequestBody DealerOversightGrants input) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(Result.ok(service.update(input)));
    }
}
