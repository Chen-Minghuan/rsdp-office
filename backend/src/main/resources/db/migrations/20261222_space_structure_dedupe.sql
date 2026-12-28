-- 仅同步明确绑定的空间，保留尚未绘制的结构行。
with latest_canvas as (
    select distinct on (project_id) project_id as floor_id, objects_json
    from office_canvas
    order by project_id, created_at desc, canvas_id desc
),
canvas_zones as (
    select
        lc.floor_id,
        btrim(z->>'id') as zone_id,
        btrim(z->>'name') as zone_name,
        coalesce(nullif(btrim(z->>'displayCategory'), ''), 'FUNC:OTHER') as functional_zone,
        nullif(z->>'displayCategoryGeneration', '') as generation,
        (ord - 1)::int as sort_order
    from latest_canvas lc
    cross join lateral jsonb_array_elements(
        case when jsonb_typeof(lc.objects_json) = 'array' then lc.objects_json else '[]'::jsonb end
    ) with ordinality as t(z, ord)
    where z->>'kind' = 'zone'
      and btrim(coalesce(z->>'name', '')) <> ''
      and btrim(coalesce(z->>'id', '')) <> ''
),
unique_canvas_zones as (
    select cz.*
    from canvas_zones cz
    where not exists (
        select 1 from canvas_zones other
        where other.floor_id = cz.floor_id
          and lower(other.zone_name) = lower(cz.zone_name)
          and other.zone_id <> cz.zone_id
    )
), effective_canvas_zones as (
    select cz.floor_id, cz.zone_id, cz.zone_name, cz.sort_order,
        case when r.name is not null and (not r.available or r.generation is distinct from cz.generation)
             then 'FUNC:OTHER' else cz.functional_zone end as functional_zone
    from unique_canvas_zones cz
    join office_design_floor f on f.floor_id = cz.floor_id
    left join office_space_category_rule r
      on r.project_id = f.project_id and 'CUSTOM:' || r.name = cz.functional_zone
)
update office_project_space s
set name = cz.zone_name,
    functional_zone = cz.functional_zone,
    sort_order = cz.sort_order,
    updated_at = now()
from effective_canvas_zones cz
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
