-- RPC（20261216000004_rpc_realtime.sql）のテスト。
-- 世帯 b1（seed）: mama(c1)=親, taro(c2)・hanako(c3)=子。当番表なしなので postgres が入れた log の金額は一律 50 円。
begin;
select plan(37);

create function pg_temp.u(suffix text) returns uuid language sql as
  $$ select ('00000000-0000-0000-0000-0000000000' || suffix)::uuid $$;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.as_system() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.as_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
end $$;
-- 日付と状態から log を1件入れる（postgres 接続なので trigger のクライアント用ルールは効かない）
create function pg_temp.add_log(p_member uuid, p_chore uuid, p_date date, p_status text) returns uuid language plpgsql as $$
declare v_id uuid;
begin
  insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by, reviewed_at)
  select household_id, p_member, p_chore, p_date, 0, p_status,
          case when p_status = 'pending' then null else (select id from members where household_id = m.household_id and role = 'parent' limit 1) end,
          case when p_status = 'pending' then null else now() end
  from members m where m.id = p_member
  returning id into v_id;
  return v_id;
end $$;
create function pg_temp.status_of(p_log uuid) returns text language sql as
  $$ select status from logs where id = p_log $$;

-- 準備（postgres）------------------------------------------------------------
-- 別世帯 f9（親 x_parent を含む）。b1 の親からは見えないはず
insert into auth.users (id, instance_id, aud, role, email) values
  (pg_temp.u('a9'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'x9@kaji.invalid');
insert into households (id, name) values (pg_temp.u('f9'), '他の家');
insert into members (id, household_id, user_id, role, name, color, emoji) values
  (pg_temp.u('c9'), pg_temp.u('f9'), pg_temp.u('a9'), 'parent', '他人', '#000000', '🧑');
insert into chores (id, household_id, name, icon) values (pg_temp.u('d9'), pg_temp.u('f9'), '他の家事', '🧽');
select pg_temp.add_log(pg_temp.u('c9'), pg_temp.u('d9'), '2026-11-02', 'pending') as other_household_log \gset

-- A: taro 10月（確認待ちなし）= approved 2件 + rejected 1件 → 100円
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-10-01', 'approved');
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d2'), '2026-10-02', 'approved');
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d3'), '2026-10-03', 'rejected');
-- B: taro 11月 = approved 1件 + pending 2件（まとめて承認 → 150円）
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-11-01', 'approved');
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-11-02', 'pending') as b_pending1 \gset
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d2'), '2026-11-02', 'pending') as b_pending2 \gset
-- C: hanako 11月 = approved 1件 + pending 2件（まとめて却下 → 50円）
select pg_temp.add_log(pg_temp.u('c3'), pg_temp.u('d1'), '2026-11-03', 'approved');
select pg_temp.add_log(pg_temp.u('c3'), pg_temp.u('d1'), '2026-11-04', 'pending') as c_pending1 \gset
select pg_temp.add_log(pg_temp.u('c3'), pg_temp.u('d2'), '2026-11-04', 'pending') as c_pending2 \gset
-- 他の月・他のメンバー（巻き込まれないことの確認用）
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-12-01', 'pending') as taro_dec_pending \gset
select pg_temp.add_log(pg_temp.u('c3'), pg_temp.u('d3'), '2026-10-05', 'pending') as hanako_oct_pending \gset
-- D: taro 9月 = pending が残る
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-09-01', 'pending') as d_pending \gset
-- E: approve_logs の途中に支払い済みが混ざる。taro 7月に pending を残したまま payout を直接入れる
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-07-01', 'pending') as paid_month_pending \gset
insert into payouts (household_id, member_id, month, amount_yen, paid_by)
values (pg_temp.u('b1'), pg_temp.u('c2'), '2026-07-01', 0, pg_temp.u('c1'));
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d1'), '2026-08-01', 'pending') as open_month_pending \gset
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d2'), '2026-08-01', 'approved') as already_approved \gset
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d3'), '2026-08-02', 'pending') as extra_pending \gset
select pg_temp.add_log(pg_temp.u('c2'), pg_temp.u('d3'), '2026-08-03', 'pending') as limit_pending \gset

-- 権限・publication ----------------------------------------------------------
select ok(not has_function_privilege('anon', 'approve_logs(uuid[])', 'execute'), 'anon は approve_logs を実行できない');
select ok(not has_function_privilege('anon', 'mark_paid(uuid,date,text)', 'execute'), 'anon は mark_paid を実行できない');
select ok(has_function_privilege('authenticated', 'approve_logs(uuid[])', 'execute')
      and has_function_privilege('authenticated', 'mark_paid(uuid,date,text)', 'execute'), 'authenticated は両方実行できる');
select is(
  (select count(*)::int from pg_publication_tables
   where pubname = 'supabase_realtime' and schemaname = 'public'
     and tablename in ('households', 'members', 'chores', 'duties', 'logs', 'payouts')),
  6, 'supabase_realtime に6テーブルが入っている');
select pg_temp.as_anon();
select throws_ok(format('select approve_logs(array[%L]::uuid[])', :'b_pending1'), '42501', null, 'anon が approve_logs を呼ぶと permission denied');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-10-01'), '42501', null, 'anon が mark_paid を呼ぶと permission denied');

-- 無効化された親は呼べない
select pg_temp.as_system();
update members set is_active = false where id = pg_temp.u('c1');
select pg_temp.as_user(pg_temp.u('a1'));
select throws_ok(format('select approve_logs(array[%L]::uuid[])', :'b_pending1'), 'P0001', 'forbidden', '無効な親の approve_logs は forbidden');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-10-01'), 'P0001', 'forbidden', '無効な親の mark_paid は forbidden');
select pg_temp.as_system();
update members set is_active = true where id = pg_temp.u('c1');

-- 子は呼べない -------------------------------------------------------------------
select pg_temp.as_user(pg_temp.u('a2'));
select throws_ok(format('select approve_logs(array[%L]::uuid[])', :'b_pending1'), 'P0001', 'forbidden', '子の approve_logs は forbidden');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-10-01'), 'P0001', 'forbidden', '子の mark_paid は forbidden');

-- approve_logs ---------------------------------------------------------------
select pg_temp.as_user(pg_temp.u('a1'));
select throws_ok('select approve_logs(null)', 'P0001', 'invalid_input', 'null の ids は invalid_input');
select throws_ok('select approve_logs(array[]::uuid[])', 'P0001', 'invalid_input', '空の ids は invalid_input');
select throws_ok(format('select approve_logs(array[%L, %L]::uuid[])', :'open_month_pending', gen_random_uuid()),
  'P0001', 'not_found', '存在しない id が混ざると not_found');
select throws_ok(format('select approve_logs(array[%L, %L]::uuid[])', :'open_month_pending', :'other_household_log'),
  'P0001', 'not_found', '別世帯の log が混ざると not_found');
select throws_ok(format('select approve_logs(array[%L, %L]::uuid[])', :'open_month_pending', :'already_approved'),
  'P0001', 'invalid_status', 'pending でない log が混ざると invalid_status');
select throws_ok(format('select approve_logs(array[%L, %L]::uuid[])', :'open_month_pending', :'paid_month_pending'),
  'P0001', 'paid_locked', '支払い済みの月の log が混ざると paid_locked');
select is(pg_temp.status_of(:'open_month_pending'::uuid), 'pending', '失敗した approve_logs は他の log も変えない');
select lives_ok(format('select approve_logs(array[%L, %L, %L]::uuid[])', :'open_month_pending', :'open_month_pending', :'extra_pending'),
  '重複 id があっても成功する');
select is(pg_temp.status_of(:'open_month_pending'::uuid) || '/' || pg_temp.status_of(:'extra_pending'::uuid)
  || '/' || (select reviewed_by::text from logs where id = :'extra_pending'::uuid),
  'approved/approved/' || pg_temp.u('c1')::text, '成功すると全件 approved・reviewed_by は呼び出し元');

select lives_ok(format('select approve_logs(array(select %L::uuid from generate_series(1, 500)))', :'limit_pending'), 'ids が500件ちょうどなら受け付ける（重複は畳まれる）');
select throws_ok(format('select approve_logs(array(select gen_random_uuid() from generate_series(1, 501)))'), 'P0001', 'invalid_input', 'ids が501件なら invalid_input');

-- mark_paid ------------------------------------------------------------------
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-10-15'), 'P0001', 'invalid_input', '月初でない month は invalid_input');
select throws_ok(format('select mark_paid(%L, %L, %L)', pg_temp.u('c2'), '2026-10-01', 'foo'), 'P0001', 'invalid_input', '不正な resolution は invalid_input');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-09-01'), 'P0001', 'pending_logs_remain', '確認待ちが残って resolution が null なら pending_logs_remain');
select is(pg_temp.status_of(:'d_pending'::uuid), 'pending', 'pending_logs_remain のとき log は変わらない');
select is((select count(*)::int from payouts where member_id = pg_temp.u('c2') and month = '2026-09-01'), 0, 'pending_logs_remain のとき payout は入らない');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c9'), '2026-10-01'), 'P0001', 'not_found', '別世帯のメンバーは not_found');
select throws_ok(format('select mark_paid(%L, %L, null)', gen_random_uuid(), '2026-10-01'), 'P0001', 'not_found', '存在しないメンバーは not_found');

-- A: 確認待ちなし
select is((select amount_yen from mark_paid(pg_temp.u('c2'), '2026-10-01', null)), 100, '確認待ちなし: approved の合計 100 円で支払う');
select is((select (paid_by, household_id, month)::text from payouts where member_id = pg_temp.u('c2') and month = '2026-10-01'),
  format('(%s,%s,2026-10-01)', pg_temp.u('c1'), pg_temp.u('b1')), 'payout の paid_by は呼び出し元・household_id は対象メンバーの世帯');
select throws_ok(format('select mark_paid(%L, %L, null)', pg_temp.u('c2'), '2026-10-01'), 'P0001', 'already_paid', '二重の支払いは already_paid');
-- B: まとめて承認
select is((select amount_yen from mark_paid(pg_temp.u('c2'), '2026-11-01', 'approve_pending')), 150, 'approve_pending: pending も含めて 150 円');
select is(pg_temp.status_of(:'b_pending1'::uuid) || '/' || pg_temp.status_of(:'b_pending2'::uuid), 'approved/approved', 'approve_pending: pending が approved になる');
-- C: まとめて却下
select is((select amount_yen from mark_paid(pg_temp.u('c3'), '2026-11-01', 'reject_pending')), 50, 'reject_pending: 承認済みの 50 円だけ');
select is(pg_temp.status_of(:'c_pending1'::uuid) || '/' || pg_temp.status_of(:'c_pending2'::uuid), 'rejected/rejected', 'reject_pending: pending が rejected になる');
-- 支払い済みの月（taro 7月）への記録は paid_locked（mark_paid と同時の記録を待たせる for key share の後の判定）
select pg_temp.as_system();
select throws_ok(format('select pg_temp.add_log(%L, %L, %L, %L)', pg_temp.u('c2'), pg_temp.u('d3'), '2026-07-02', 'approved'), 'P0001', 'paid_locked', '支払い済みの月への insert は paid_locked');
select pg_temp.as_user(pg_temp.u('a1'));
-- 巻き込まれない（別世帯の行は RLS で見えないので postgres で読む）
select pg_temp.as_system();
select is(pg_temp.status_of(:'taro_dec_pending'::uuid) || '/' || pg_temp.status_of(:'hanako_oct_pending'::uuid) || '/' || pg_temp.status_of(:'other_household_log'::uuid),
  'pending/pending/pending', '他の月・他のメンバー・他の世帯の pending は変わらない');

select * from finish();
rollback;
