package com.rsdp.officeproduct.importer.office.controller;

import com.rsdp.officeproduct.importer.common.Result;
import com.rsdp.officeproduct.importer.office.dto.OfficeDealerTeamDto;
import com.rsdp.officeproduct.importer.office.dto.SaveDealerTeamRequest;
import com.rsdp.officeproduct.importer.office.service.OfficeDealerTeamService;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

@RestController
@RequestMapping("/api/v1/office/workspace/teams")
@RequiredArgsConstructor
public class OfficeDealerTeamController {
    private final OfficeDealerTeamService service;

    @GetMapping
    public Result<List<OfficeDealerTeamDto>> list() {
        return Result.ok(service.list());
    }

    @PostMapping
    public Result<OfficeDealerTeamDto> create(@RequestBody SaveDealerTeamRequest request) {
        return Result.ok(service.create(request));
    }

    @PutMapping("/{teamId}")
    public Result<OfficeDealerTeamDto> update(@PathVariable String teamId, @RequestBody SaveDealerTeamRequest request) {
        return Result.ok(service.update(teamId, request));
    }

    @DeleteMapping("/{teamId}")
    public Result<Void> delete(@PathVariable String teamId, @RequestParam(required = false) Integer version) {
        service.delete(teamId, version);
        return Result.ok(null);
    }
}
