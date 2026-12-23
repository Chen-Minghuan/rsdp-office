-- 清理旧版空间同步遗留的未绑定重复副本，并按最新画布校准已绑定空间。
with latest_canvas as (
    select distinct on (project_id) project_id as floor_id, objects_json
    from office_canvas
    order by project_id, created_at desc, canvas_id desc
),
canvas_zones as (
    select lc.floor_id, btrim(z->>'name') as zone_name
    from latest_canvas lc
    cross join lateral jsonb_array_elements(
        case when jsonb_typeof(lc.objects_json) = 'array' then lc.objects_json else '[]'::jsonb end
    ) z
    where z->>'kind' = 'zone' and btrim(coalesce(z->>'name', '')) <> ''
)
delete from office_project_space s
using office_design_floor f, canvas_zones cz
where s.floor_id = f.floor_id
  and s.floor_id = cz.floor_id
  and coalesce(f.space_mode, 'UNDECIDED') <> 'DOCUMENT_MANUAL'
  and s.canvas_zone_id is null
  and (
      lower(btrim(s.name)) = lower(cz.zone_name)
      or (
          s.name ~* '\s*\([0-9]+\)\s*$'
          and lower(btrim(regexp_replace(s.name, '\s*\([0-9]+\)\s*$', ''))) = lower(cz.zone_name)
      )
  );

with latest_canvas as (
    select distinct on (project_id) project_id as floor_id, objects_json
    from office_canvas
    order by project_id, created_at desc, canvas_id desc
),
canvas_zones as (
    select distinct on (lc.floor_id, btrim(z->>'name'))
        lc.floor_id,
        btrim(z->>'id') as zone_id,
        btrim(z->>'name') as zone_name,
        coalesce(nullif(btrim(z->>'displayCategory'), ''), 'FUNC:OTHER') as functional_zone,
        (ord - 1)::int as sort_order
    from latest_canvas lc
    cross join lateral jsonb_array_elements(
        case when jsonb_typeof(lc.objects_json) = 'array' then lc.objects_json else '[]'::jsonb end
    ) with ordinality as t(z, ord)
    where z->>'kind' = 'zone'
      and btrim(coalesce(z->>'name', '')) <> ''
      and btrim(coalesce(z->>'id', '')) <> ''
    order by lc.floor_id, btrim(z->>'name'), ord
),
unique_canvas_zones as (
    select cz.*
    from canvas_zones cz
    where not exists (
        select 1 from canvas_zones other
        where other.floor_id = cz.floor_id
          and other.zone_name = cz.zone_name
          and other.zone_id <> cz.zone_id
    )
)
update office_project_space s
set name = cz.zone_name,
    functional_zone = cz.functional_zone,
    sort_order = cz.sort_order,
    updated_at = now()
from unique_canvas_zones cz
join office_design_floor f on f.floor_id = cz.floor_id
where s.floor_id = cz.floor_id
  and s.canvas_zone_id = cz.zone_id
  and coalesce(f.space_mode, 'UNDECIDED') <> 'DOCUMENT_MANUAL'
  and not exists (
      select 1 from office_project_space other
      where other.floor_id = s.floor_id
        and other.space_id <> s.space_id
        and lower(btrim(other.name)) = lower(cz.zone_name)
  )
  and (
      s.name <> cz.zone_name
      or coalesce(s.functional_zone, '') <> cz.functional_zone
      or coalesce(s.sort_order, -1) <> cz.sort_order
  );
