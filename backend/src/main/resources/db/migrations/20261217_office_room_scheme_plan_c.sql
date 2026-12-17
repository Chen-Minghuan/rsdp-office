-- 房间方案支持最多 Plan A/B/C：inactive_json 改为按槽位字母索引的映射，旧版单一非激活槽转换到对应字母下。
alter table office_room_scheme drop constraint if exists office_room_scheme_active_slot_check;
alter table office_room_scheme add constraint office_room_scheme_active_slot_check check (active_slot in ('A', 'B', 'C'));
alter table office_room_scheme drop constraint if exists office_room_scheme_confirmed_slot_check;
alter table office_room_scheme add constraint office_room_scheme_confirmed_slot_check check (confirmed_slot in ('A', 'B', 'C'));
update office_room_scheme
set inactive_json = jsonb_build_object(case when active_slot = 'A' then 'B' else 'A' end, inactive_json)
where inactive_json ? 'geometry' or inactive_json ? 'furniture';
