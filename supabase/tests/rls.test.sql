begin;
select plan(61);

-- trigger（S-004）の日付範囲を固定する（postgres 接続だけが app.today を使える）。2026-12-02〜09 の記録が範囲内になる
select set_config('app.today', '2026-12-09', true);

-- 登場人物（seed の世帯 b1: mama=親, taro/hanako=子）に加えて、別世帯と無効化された親を作る
--   x_parent : 別世帯 f001 の親   / dead_parent : b1 の親だが is_active = false
insert into auth.users (id, instance_id, aud, role, email) values
  ('00000000-0000-0000-0000-0000000000a4', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x-parent@kaji.invalid'),
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dead-parent@kaji.invalid');

insert into households (id, name) values ('00000000-0000-0000-0000-00000000f001', '別世帯');
insert into members (id, household_id, user_id, role, name, color, emoji, is_active) values
  ('00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000000a4', 'parent', '別親', '#000000', '👩', true),
  ('00000000-0000-0000-0000-0000000000c5', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a5', 'parent', '無効親', '#000000', '👩', false);
insert into chores (id, household_id, name, icon) values
  ('00000000-0000-0000-0000-00000000f201', '00000000-0000-0000-0000-00000000f001', '別世帯の家事', '🧺');
insert into duties (id, household_id, chore_id, weekday, member_id) values
  ('00000000-0000-0000-0000-00000000e001', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d1', 1, '00000000-0000-0000-0000-0000000000c2');
insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen) values
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', '2026-12-01', 50),  -- taro
  ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d2', '2026-12-01', 50),  -- hanako
  ('00000000-0000-0000-0000-00000000a003', '00000000-0000-0000-0000-00000000f001', '00000000-0000-0000-0000-0000000000c4', '00000000-0000-0000-0000-00000000f201', '2026-12-01', 50);  -- 別世帯
insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by) values
  ('00000000-0000-0000-0000-00000000a004', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d3', '2026-12-01', 50, 'approved', '00000000-0000-0000-0000-0000000000c1');  -- taro の承認済み
insert into payouts (id, household_id, member_id, month, amount_yen, paid_by) values
  ('00000000-0000-0000-0000-00000000b001', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3', '2026-11-01', 100, '00000000-0000-0000-0000-0000000000c1'),
  ('00000000-0000-0000-0000-00000000b002', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '2026-11-01', 100, '00000000-0000-0000-0000-0000000000c1');

-- テスト用ヘルパー（pg_temp なのでトランザクションと一緒に消える）
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
  set local role anon;
end $$;
-- RLS で弾かれた update/delete はエラーにならず 0 行になるので、影響行数で確認する
create function pg_temp.affected(q text) returns int language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- ===== 親（mama）：自世帯は全操作、別世帯は見えない =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select is(my_member_id(), '00000000-0000-0000-0000-0000000000c1'::uuid, '親: my_member_id() が自分の member id を返す');
select ok(is_parent(), '親: is_parent() が true');
select is((select count(*)::int from logs), 3, '親: 自世帯の logs 3件だけ見える（別世帯の1件は見えない）');
select is((select count(*)::int from households), 1, '親: households は自世帯だけ');
select is(pg_temp.affected($$update households set own_duty_amount_yen = 30 where id = '00000000-0000-0000-0000-0000000000b1'$$), 1, '親: 自世帯の金額設定を更新できる');
select lives_ok($$insert into chores (household_id, name, icon) values ('00000000-0000-0000-0000-0000000000b1', '風呂', '🛁')$$, '親: chores を insert できる');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', '2026-12-02', 50, 'approved', '00000000-0000-0000-0000-0000000000c1')$$, '親: approved で log を insert できる');
select is(pg_temp.affected($$update logs set status = 'approved', reviewed_by = '00000000-0000-0000-0000-0000000000c1' where id = '00000000-0000-0000-0000-00000000a001'$$), 1, '親: 子の log を承認できる');
select is(pg_temp.affected($$delete from payouts where id = '00000000-0000-0000-0000-00000000b002'$$), 1, '親: payouts を delete できる');
select throws_like($$insert into chores (household_id, name, icon) values ('00000000-0000-0000-0000-00000000f001', '侵入', '💥')$$,
  'new row violates row-level security policy%', '親: 別世帯への insert は RLS で失敗する');
select is(pg_temp.affected($$update chores set name = '乗っ取り' where household_id = '00000000-0000-0000-0000-00000000f001'$$), 0, '親: 別世帯の chores は update できない');

select throws_like($$update chores set household_id = '00000000-0000-0000-0000-00000000f001' where name = '風呂'$$,
  'new row violates row-level security policy%', '親: chores の household_id を別世帯に付け替えられない');

-- ===== 子（taro） =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select ok(not is_parent(), '子: is_parent() が false');
select is((select count(*)::int from members), 4, '子: 自世帯の members は全員（無効なメンバー含む4件）見える');
select is((select count(*)::int from logs), 4, '子: 自世帯の logs は他人の分も見える（別世帯は見えない）');
select is((select count(*)::int from payouts), 1, '子: payouts を select できる');
-- 子の insert は自分の行・pending のみ。require_approval=true の世帯で approved は RLS が弾く（金額の上書きは trigger = S-004）
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d1', '2026-12-03', 50)$$, '子: 自分の log は insert できる');
select throws_like($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d1', '2026-12-04', 50)$$,
  'new row violates row-level security policy%', '子: 他人（hanako）の log は insert できない');
select throws_like($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', '2026-12-05', 50)$$,
  'new row violates row-level security policy%', '子: 親の名義で log は insert できない');
select is(pg_temp.affected($$update logs set status = 'approved' where id = '00000000-0000-0000-0000-00000000a001'$$), 0, '子: 自分の log でも status を update できない');
select is(pg_temp.affected($$update logs set note = 'x' where id = '00000000-0000-0000-0000-00000000a001'$$), 0, '子: log は一切 update できない');
select is(pg_temp.affected($$delete from logs where member_id = '00000000-0000-0000-0000-0000000000c2' and log_date = '2026-12-03'$$), 1, '子: 自分の pending の log は delete できる');
select is(pg_temp.affected($$delete from logs where id = '00000000-0000-0000-0000-00000000a004'$$), 0, '子: 自分の approved の log は delete できない');
select is(pg_temp.affected($$delete from logs where id = '00000000-0000-0000-0000-00000000a002'$$), 0, '子: 他人の pending の log は delete できない');
select is(pg_temp.affected($$update chores set name = '改ざん'$$), 0, '子: chores を update できない');
select throws_like($$insert into chores (household_id, name, icon) values ('00000000-0000-0000-0000-0000000000b1', '勝手', '💥')$$, 'new row violates row-level security policy%', '子: chores を insert できない');
select is(pg_temp.affected($$delete from chores$$), 0, '子: chores を delete できない');
select is(pg_temp.affected($$update duties set member_id = '00000000-0000-0000-0000-0000000000c3'$$), 0, '子: duties を update できない');
select throws_like($$insert into duties (household_id, chore_id, weekday, member_id) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000d2', 2, '00000000-0000-0000-0000-0000000000c2')$$, 'new row violates row-level security policy%', '子: duties を insert できない');
select is(pg_temp.affected($$update households set other_amount_yen = 9999$$), 0, '子: households を update できない');
select is(pg_temp.affected($$delete from households$$), 0, '子: households を delete できない');
select is(pg_temp.affected($$update members set color = '#123456', emoji = '🐱' where id = '00000000-0000-0000-0000-0000000000c2'$$), 1, '子: 自分の members 行（color / emoji）は更新できる');
select is(pg_temp.affected($$update members set color = '#123456' where id = '00000000-0000-0000-0000-0000000000c3'$$), 0, '子: 他人の members 行は更新できない');
-- 列の制限は trigger（S-004）が RLS より先に 'forbidden' で弾く（RLS の role = 'child' は二重の防御として残る）
select throws_ok($$update members set role = 'parent' where id = '00000000-0000-0000-0000-0000000000c2'$$, 'P0001', 'forbidden', '子: 自分を親に昇格できない');
select throws_like($$insert into payouts (household_id, member_id, month, amount_yen, paid_by) values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '2026-10-01', 1, '00000000-0000-0000-0000-0000000000c2')$$, 'new row violates row-level security policy%', '子: payouts を insert できない');

-- 子が approved / 承認印付き / rejected を送っても、trigger（S-004）が pending・承認印なしに書き換える（RLS の check は書き換え後の値で通る）
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', '2026-12-06', 99999, 'approved', '00000000-0000-0000-0000-0000000000c1')$$,
  '子: require_approval=true の世帯で approved を送っても insert は通る（pending に書き換わる）');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', '2026-12-05', 50, 'pending', '00000000-0000-0000-0000-0000000000c1')$$,
  '子: reviewed_by 付きで送っても insert は通る（承認印は消える）');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', '2026-12-04', 50, 'rejected')$$,
  '子: rejected を送っても insert は通る（pending に書き換わる）');
select is(pg_temp.affected($$delete from payouts$$), 0, '子: payouts を delete できない');
select is(pg_temp.affected($$delete from duties$$), 0, '子: duties を delete できない');
select throws_ok($$update members set household_id = '00000000-0000-0000-0000-00000000f001' where id = '00000000-0000-0000-0000-0000000000c2'$$,
  'P0001', 'forbidden', '子: 自分の household_id を別世帯に付け替えられない');

-- require_approval=false の世帯: 子の approved insert は RLS 上は通る（trigger が書き換える形と両立）。ただし他人名義は不可
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
update households set require_approval = false where id = '00000000-0000-0000-0000-0000000000b1';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000d2', '2026-12-07', 50, 'approved')$$, '子: require_approval=false の世帯では approved の自分の log を insert できる');
select throws_like($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000d2', '2026-12-08', 50, 'approved')$$,
  'new row violates row-level security policy%', '子: require_approval=false でも他人名義の log は insert できない');

-- 権限（grant）: anon は全テーブルで何も持たず、TRUNCATE は誰にも付かない
select pg_temp.as_anon();
select ok(not exists (
  select 1 from unnest(array['households','members','chores','duties','logs','payouts']) t,
       unnest(array['select','insert','update','delete','truncate','references','trigger']) p
  where has_table_privilege('anon', 'public.' || t, p)), 'anon: 全テーブルに権限が1つも無い');
reset role;
select ok(not exists (
  select 1 from unnest(array['households','members','chores','duties','logs','payouts']) t,
       unnest(array['truncate','references','trigger']) p
  where has_table_privilege('authenticated', 'public.' || t, p)), 'authenticated: TRUNCATE / REFERENCES / TRIGGER が無い');

-- ===== anon =====
select pg_temp.as_anon();
select throws_like($$select count(*) from households$$, 'permission denied%', 'anon: households を select できない（grant なし）');
select throws_like($$select count(*) from members$$, 'permission denied%', 'anon: members を select できない');
select throws_like($$select count(*) from chores$$, 'permission denied%', 'anon: chores を select できない');
select throws_like($$select count(*) from duties$$, 'permission denied%', 'anon: duties を select できない');
select throws_like($$select count(*) from logs$$, 'permission denied%', 'anon: logs を select できない');
select throws_like($$select count(*) from payouts$$, 'permission denied%', 'anon: payouts を select できない');
select throws_like($$insert into chores (household_id, name, icon) values ('00000000-0000-0000-0000-0000000000b1', 'anon', '💥')$$, 'permission denied%', 'anon: insert できない');
select throws_like($$select my_member_id()$$, 'permission denied%', 'anon: my_member_id() を実行できない');
select throws_like($$select my_household_id()$$, 'permission denied%', 'anon: my_household_id() を実行できない');
select throws_like($$select is_parent()$$, 'permission denied%', 'anon: is_parent() を実行できない');

-- ===== 別世帯の親 =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a4');
select is((select count(*)::int from logs where household_id <> '00000000-0000-0000-0000-00000000f001'), 0, '別世帯: b1 の logs は0件');
select throws_like($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by)
  values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000d1', '2026-12-09', 50, 'approved', '00000000-0000-0000-0000-0000000000c1')$$, 'new row violates row-level security policy%', '別世帯: b1 へ insert できない');
select is(pg_temp.affected($$update members set name = 'x' where household_id = '00000000-0000-0000-0000-0000000000b1'$$)
        + pg_temp.affected($$delete from logs where household_id = '00000000-0000-0000-0000-0000000000b1'$$), 0, '別世帯: b1 の update / delete は0行');

-- ===== 無効化された親（JWT は有効だが is_active = false） =====
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a5');
select is((select count(*)::int from logs) + (select count(*)::int from members) + (select count(*)::int from households), 0, '無効な親: 何も読めない');
select throws_like($$insert into chores (household_id, name, icon) values ('00000000-0000-0000-0000-0000000000b1', '無効', '💥')$$, 'new row violates row-level security policy%', '無効な親: 書けない');
select ok(not is_parent() and my_member_id() is null, '無効な親: ヘルパーが親・member id を返さない');

select * from finish();
rollback;
