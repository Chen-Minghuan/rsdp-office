do $$
begin
  -- UNDECIDED is also a user selection after clearing a floor. Backfill only on upgrade.
  if exists (
    select 1 from pg_attribute
    where attrelid = 'office_design_floor'::regclass
      and attname = 'space_mode' and not attisdropped
  ) then
    return;
  end if;

  alter table office_design_floor
    add column space_mode varchar(32) not null default 'UNDECIDED';

  update office_design_floor floor
  set space_mode = 'DRAWING_RECOGNITION'
  from (
    select distinct on (project_id) project_id, objects_json
    from office_canvas
    order by project_id, revision desc, canvas_id desc
  ) canvas
  where canvas.project_id = floor.floor_id
    and exists (
      select 1
      from jsonb_array_elements(
        case when jsonb_typeof(canvas.objects_json) = 'array' then canvas.objects_json else '[]'::jsonb end
      ) zone
      where zone->>'kind' = 'zone' and (
        nullif(btrim(zone->>'sourceAnalysisId'), '') is not null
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
end
$$;
