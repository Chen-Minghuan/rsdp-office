-- 模式只属于经销区。空值表示主号尚未确认，计价沿用旧乘法，项目不可单独设置。
alter table office_workspace add column if not exists pricing_mode varchar(20)
    check (pricing_mode in ('COEFFICIENT', 'MARGIN')
        and (pricing_mode <> 'MARGIN' or pricing_coefficient < 1));

-- 已调过区价或有单独项目价的旧经销区继续按乘法，无需重新设置。重复启动不覆盖已选方式。
update office_workspace w set pricing_mode = 'COEFFICIENT'
where w.pricing_mode is null and (w.pricing_version > 1 or w.pricing_coefficient <> 1.2000
    or exists (select 1 from office_design_project p
               where p.workspace_id = w.workspace_id and p.pricing_coefficient is not null));
