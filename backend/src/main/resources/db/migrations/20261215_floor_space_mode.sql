alter table office_design_floor
  add column if not exists space_mode varchar(32) not null default 'UNDECIDED';

update office_design_floor floor
set space_mode = 'DRAWING_RECOGNITION'
where floor.space_mode = 'UNDECIDED'
  and exists (
    select 1
    from office_canvas canvas
    cross join lateral jsonb_array_elements(canvas.objects_json) zone
    where canvas.project_id = floor.floor_id
      and (
        zone->>'sourceAnalysisId' is not null
        or zone->>'source' = 'recognition'
        or zone->>'geometrySource' in ('ai_vision', 'cad_geometry')
      )
  );

update office_design_floor floor
set space_mode = 'DOCUMENT_MANUAL'
where floor.space_mode = 'UNDECIDED'
  and exists (
    select 1 from office_project_space space where space.floor_id = floor.floor_id
  );
