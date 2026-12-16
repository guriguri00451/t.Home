begin;
select plan(12);

select has_table('public', t, t || ' が存在する')
from unnest(array['households', 'members', 'chores', 'duties', 'logs', 'payouts']) as t;

-- テスト用の2世帯（seed の世帯とは別に作る）
insert into households (id, name) values
  ('00000000-0000-0000-0000-00000000f001', 'テスト世帯A'),
  ('00000000-0000-0000-0000-00000000f002', 'テスト世帯B');
insert into members (id, household_id, role, name, color, emoji) values
  ('00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000f001', 'parent', 'A親', '#000000', '👩');
insert into chores (id, household_id, name, icon) values
  ('00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f001', 'A洗濯', '🧺'),
  ('00000000-0000-0000-0000-00000000f202', '00000000-0000-0000-0000-00000000f002', 'B洗濯', '🧺');

insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen)
values ('00000000-0000-0000-0000-00000000f301', '00000000-0000-0000-0000-00000000f001',
        '00000000-0000-0000-0000-00000000f101', '00000000-0000-0000-0000-00000000f201', '2026-12-01', 50);

select throws_ok(
  $$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
            '00000000-0000-0000-0000-00000000f201', '2026-12-01', 50)$$,
  '23505', null, '同日同家事の2件目は失敗する');

update logs set status = 'rejected' where id = '00000000-0000-0000-0000-00000000f301';

select lives_ok(
  $$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
            '00000000-0000-0000-0000-00000000f201', '2026-12-01', 50)$$,
  '1件目が rejected なら同日同家事を記録できる');

select throws_ok(
  $$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
            '00000000-0000-0000-0000-00000000f202', '2026-12-02', 50)$$,
  '23503', null, '別世帯の chore を参照する log は FK で失敗する');

select throws_ok(
  $$insert into payouts (household_id, member_id, month, amount_yen, paid_by)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
            '2026-12-15', 100, '00000000-0000-0000-0000-00000000f101')$$,
  '23514', null, 'payouts.month が月初日でないと失敗する');

insert into payouts (household_id, member_id, month, amount_yen, paid_by)
values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
        '2026-12-01', 100, '00000000-0000-0000-0000-00000000f101');
select throws_ok(
  $$insert into payouts (household_id, member_id, month, amount_yen, paid_by)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f101',
            '2026-12-01', 100, '00000000-0000-0000-0000-00000000f101')$$,
  '23505', null, '同じメンバー・同じ月の payout は2件目が失敗する');

select throws_ok(
  $$insert into duties (household_id, chore_id, weekday, member_id)
    values ('00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-00000000f201',
            7, '00000000-0000-0000-0000-00000000f101')$$,
  '23514', null, 'duties.weekday が範囲外だと失敗する');

select * from finish();
rollback;
