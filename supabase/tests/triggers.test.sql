-- trigger（20261216000003_triggers.sql）のテスト。ドメインの純粋関数のテストを写している：
--   logRules.test.ts / amounts.test.ts / memberRules.test.ts / duties.test.ts / schedule.test.ts
-- 世帯 b1（seed）: mama(c1)=親, taro(c2)・hanako(c3)=子。require_approval は既定の true。
-- 「今日」は 2026-12-16（水）に固定する（app.today は postgres 接続だけが使える）。
begin;
select plan(106);

select set_config('app.today', '2026-12-16', true);

create function pg_temp.u(suffix text) returns uuid language sql as
  $$ select ('00000000-0000-0000-0000-0000000000' || suffix)::uuid $$;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
-- postgres / service_role 相当（JWT なし）
create function pg_temp.as_system() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;
create function pg_temp.mama() returns void language sql as $$ select pg_temp.as_user(pg_temp.u('a1')) $$;
create function pg_temp.taro() returns void language sql as $$ select pg_temp.as_user(pg_temp.u('a2')) $$;
create function pg_temp.hanako() returns void language sql as $$ select pg_temp.as_user(pg_temp.u('a3')) $$;
-- 記録の列を文字列で読む（選択は RLS に従う）
create function pg_temp.logcol(p_chore uuid, p_date date, p_col text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from logs where chore_id = $1 and log_date = $2 and status <> ''rejected''', p_col) into v using p_chore, p_date;
  return v;
end $$;
create function pg_temp.affected(q text) returns int language plpgsql as $$
declare n int;
begin execute q; get diagnostics n = row_count; return n; end $$;

-- 準備（postgres）------------------------------------------------------------
insert into auth.users (id, instance_id, aud, role, email) values
  (pg_temp.u('a7'), '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'new@kaji.invalid');
insert into members (id, household_id, role, name, color, emoji, is_active) values
  (pg_temp.u('c6'), pg_temp.u('b1'), 'child', '無効な子', '#000000', '👶', false);
insert into chores (id, household_id, name, icon, schedule, is_active) values
  (pg_temp.u('d4'), pg_temp.u('b1'), '風呂', '🛁', null, true),
  (pg_temp.u('d5'), pg_temp.u('b1'), '無効な家事', '💤', null, false);
-- d3 は 12-16 だけの「1回だけ」
update chores set schedule = '{"kind":"once","date":"2026-12-16"}' where id = pg_temp.u('d3');
-- 当番: 洗濯(d1)は水曜=taro、食器洗い(d2)は木曜=hanako、風呂(d4)は金曜=hanako
insert into duties (household_id, chore_id, weekday, member_id) values
  (pg_temp.u('b1'), pg_temp.u('d1'), 3, pg_temp.u('c2')),
  (pg_temp.u('b1'), pg_temp.u('d2'), 4, pg_temp.u('c3')),
  (pg_temp.u('b1'), pg_temp.u('d4'), 5, pg_temp.u('c3'));

-- ===== 日付（JST） =====
select is(jst_date('2026-12-15 14:59:59+00'), '2026-12-15'::date, 'JST: UTC 14:59:59 はまだ前日');
select is(jst_date('2026-12-15 15:00:00+00'), '2026-12-16'::date, 'JST: UTC 15:00:00 で日付が変わる（JST 0:00）');
select is(app_today(), '2026-12-16'::date, 'postgres 接続は app.today で今日を差し替えられる');

-- ===== 記録の insert：金額（amountForLog） =====
select pg_temp.taro();
-- クライアントが送った 99999 と approved・承認印は無視される
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by, reviewed_at, reject_reason)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d1'), '2026-12-16', 99999, 'pending', null, null, 'x')$$, '子: 当番の曜日に自分の当番を記録できる');
select is(pg_temp.logcol(pg_temp.u('d1'), '2026-12-16', 'amount_yen'), '20', '金額: 当番の本人がやると自分の当番の額（99999 は無視）');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d1'), '2026-12-10', 1)$$, '子: 当番でない曜日（木）の記録');
select is(pg_temp.logcol(pg_temp.u('d1'), '2026-12-10', 'amount_yen'), '50', '金額: 当番の曜日でなければ他の人の額（当番表は log_date の曜日で見る）');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d2'), '2026-12-16', 1)$$, '子: 当番が誰もいない曜日の記録');
select is(pg_temp.logcol(pg_temp.u('d2'), '2026-12-16', 'amount_yen'), '50', '金額: 誰の当番でもなければ他の人の額');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d2'), '2026-12-10', 1)$$, '子: ほかの人（hanako）が当番の日の記録');
select is(pg_temp.logcol(pg_temp.u('d2'), '2026-12-10', 'amount_yen'), '50', '金額: ほかの人が当番の家事は他の人の額');

-- ===== status の強制（resolveApproval）：require_approval = true の子 =====
select is(pg_temp.logcol(pg_temp.u('d1'), '2026-12-16', 'status'), 'pending', '子（承認制）: pending になる');
select is(pg_temp.logcol(pg_temp.u('d1'), '2026-12-16', 'reviewed_by'), null, '子（承認制）: reviewed_by は null');
select is(pg_temp.logcol(pg_temp.u('d1'), '2026-12-16', 'reject_reason'), null, '子（承認制）: 送った reject_reason は消える');

-- ===== 代理記録：金額は「やった人」で判定、status は操作者で決まる =====
select pg_temp.mama();
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status)
  values (pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d4'), '2026-12-11', 1, 'pending')$$, '親: hanako の分を代理記録（金曜の風呂は hanako 当番）');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-11', 'amount_yen'), '20', '代理記録: 操作者でなく「やった人」（当番の hanako）の額');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-11', 'member_id'), pg_temp.u('c3')::text, '代理記録: member_id はやった人のまま');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-11', 'status'), 'approved', '親: 送った status が pending でも approved になる');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-11', 'reviewed_by'), pg_temp.u('c1')::text, '親: reviewed_by は本人');
select isnt(pg_temp.logcol(pg_temp.u('d4'), '2026-12-11', 'reviewed_at'), null, '親: reviewed_at が設定される');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-12', 1, 'approved', pg_temp.u('c3'))$$, '親: taro の分を代理記録（reviewed_by に他人を送る）');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-12', 'reviewed_by'), pg_temp.u('c1')::text, '親: reviewed_by に他人を送っても本人に上書きされる');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-12', 'amount_yen'), '50', '代理記録: 当番でない人の分は他の人の額');

-- ===== 記録日の範囲（isWithinBackfillRange）：今日 12-16 =====
select pg_temp.taro();
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d3'), '2026-12-16')$$, '範囲: 今日は記録できる');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-09')$$, '範囲: 7日前は記録できる');
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-08')$$, 'P0001', 'out_of_range', '範囲: 8日前は out_of_range');
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-17')$$, 'P0001', 'out_of_range', '範囲: 未来日（明日）は out_of_range');
select pg_temp.mama();
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-08')$$, 'P0001', 'out_of_range', '範囲: 親の代理記録も 8日前は out_of_range');

-- ===== 重複 =====
select pg_temp.hanako();
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d1'), '2026-12-16')$$, '23505', null, '重複: 同日同家事は別の人でも 23505（unique index）');
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d3'), '2026-12-15')$$, '23505', 'duplicate', '重複: 「1回だけ」は日付が違っても duplicate（23505）');
-- rejected は枠を占有しない（once も同じ）
select pg_temp.mama();
select lives_ok($$update logs set status = 'rejected' where chore_id = pg_temp.u('d3')$$, '親: taro の once の記録を却下');
select pg_temp.hanako();
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d3'), '2026-12-15')$$, '重複: 却下されたら once はもう一度記録できる');

-- ===== 無効な家事・メンバー =====
select pg_temp.mama();
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d5'), '2026-12-16')$$, 'P0001', 'inactive', '無効な家事への記録は inactive');
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c6'), pg_temp.u('d1'), '2026-12-15')$$, 'P0001', 'inactive', '無効なメンバーの分の代理記録は inactive（やった人で判定）');

-- ===== 承認制OFFの世帯：子の approved insert の上書き =====
update households set require_approval = false where id = pg_temp.u('b1');
select pg_temp.taro();
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by, reviewed_at)
  values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-13', 99999, 'approved', pg_temp.u('c1'), now())$$, '子（承認制OFF）: reviewed_by=親・99999 の approved を送る');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-13', 'amount_yen'), '50', '承認制OFF: 金額は 99999 でなく当番表の額');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-13', 'status'), 'approved', '承認制OFF: 子の記録は approved');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-13', 'reviewed_by'), null, '承認制OFF: reviewed_by=親は消される（承認者はいない）');
select is(pg_temp.logcol(pg_temp.u('d4'), '2026-12-13', 'reviewed_at'), null, '承認制OFF: reviewed_at も null');
select pg_temp.as_system();
update households set require_approval = true where id = pg_temp.u('b1');

-- ===== logs の update：status の遷移・列の制限（reviewChoreLog） =====
select pg_temp.as_system();
insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen) values
  (pg_temp.u('f1'), pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-14', 50),
  (pg_temp.u('f2'), pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-12-15', 50);
select pg_temp.mama();
select lives_ok($$update logs set status = 'approved', reviewed_by = pg_temp.u('c3'), reviewed_at = '2000-01-01' where id = pg_temp.u('f1')$$, '親: pending → approved');
select is((select reviewed_by from logs where id = pg_temp.u('f1')), pg_temp.u('c1'), '承認: reviewed_by は送った値でなく呼び出し元');
select ok((select reviewed_at > '2020-01-01' from logs where id = pg_temp.u('f1')), '承認: reviewed_at は送った値でなく現在時刻');
select lives_ok($$update logs set status = 'rejected', reject_reason = '写真がない' where id = pg_temp.u('f1')$$, '親: approved → rejected');
select is((select reject_reason from logs where id = pg_temp.u('f1')), '写真がない', '却下: 理由が保存される');
select throws_ok($$update logs set status = 'approved' where id = pg_temp.u('f1')$$, 'P0001', 'invalid_status', 'rejected → approved は invalid_status');
select throws_ok($$update logs set status = 'pending' where id = pg_temp.u('f1')$$, 'P0001', 'invalid_status', 'rejected → pending は invalid_status');
select lives_ok($$update logs set status = 'rejected' where id = pg_temp.u('f2')$$, '親: pending → rejected（理由なし）');
select throws_ok($$update logs set reviewed_by = pg_temp.u('c3') where id = pg_temp.u('f2')$$, 'P0001', 'invalid_status', '状態を変えずに承認印だけ書き換えるのは invalid_status');
-- approved → pending は不可
select pg_temp.as_system();
insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen, status, reviewed_by, reviewed_at) values
  (pg_temp.u('f3'), pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d2'), '2026-12-14', 50, 'approved', pg_temp.u('c1'), now()),
  (pg_temp.u('f4'), pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d2'), '2026-12-13', 50, 'pending', null, null);
select pg_temp.mama();
select throws_ok($$update logs set status = 'pending' where id = pg_temp.u('f3')$$, 'P0001', 'invalid_status', 'approved → pending は invalid_status');
select throws_ok($$update logs set amount_yen = 9999 where id = pg_temp.u('f4')$$, 'P0001', 'forbidden', '金額の書き換えは forbidden');
select throws_ok($$update logs set log_date = '2026-12-12' where id = pg_temp.u('f4')$$, 'P0001', 'forbidden', '日付の書き換えは forbidden');
select throws_ok($$update logs set member_id = pg_temp.u('c3') where id = pg_temp.u('f4')$$, 'P0001', 'forbidden', 'member_id の書き換えは forbidden');
select throws_ok($$update logs set chore_id = pg_temp.u('d1') where id = pg_temp.u('f4')$$, 'P0001', 'forbidden', 'chore_id の書き換えは forbidden');
select throws_ok($$update logs set note = 'x' where id = pg_temp.u('f4')$$, 'P0001', 'forbidden', 'note の書き換えは forbidden');
select is(pg_temp.affected($$update logs set status = 'approved' where id = pg_temp.u('f4')$$), 1, '親: pending → approved は通る');
select pg_temp.taro();
select is(pg_temp.affected($$update logs set status = 'approved' where chore_id = pg_temp.u('d2')$$), 0, '子: 自分の記録でも update できない（RLS）');

-- ===== 支払い済みロック =====
-- 今日を 12-03 にして、前月（11月）の記録を範囲内で作れるようにする
select pg_temp.as_system();
select set_config('app.today', '2026-12-03', true);
insert into logs (id, household_id, member_id, chore_id, log_date, amount_yen) values
  (pg_temp.u('f5'), pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d1'), '2026-11-28', 50),
  (pg_temp.u('f6'), pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d2'), '2026-11-28', 50);
insert into payouts (household_id, member_id, month, amount_yen, paid_by)
  values (pg_temp.u('b1'), pg_temp.u('c2'), '2026-11-01', 50, pg_temp.u('c1'));
select pg_temp.taro();
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d3'), '2026-11-30')$$, 'P0001', 'paid_locked', '支払い済み: 同メンバー・同月の記録は paid_locked');
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d1'), '2026-12-01')$$, '支払い済み: 翌月（12月）の記録には効かない');
select pg_temp.hanako();
select lives_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c3'), pg_temp.u('d4'), '2026-11-30')$$, '支払い済み: 他のメンバー（hanako）の同月には効かない');
select pg_temp.mama();
select throws_ok($$insert into logs (household_id, member_id, chore_id, log_date) values (pg_temp.u('b1'), pg_temp.u('c2'), pg_temp.u('d4'), '2026-11-29')$$, 'P0001', 'paid_locked', '支払い済み: 親の代理記録も「やった人」の月で paid_locked');
select throws_ok($$update logs set status = 'approved' where id = pg_temp.u('f5')$$, 'P0001', 'paid_locked', '支払い済み: 承認も paid_locked');
select throws_ok($$delete from logs where id = pg_temp.u('f5')$$, 'P0001', 'paid_locked', '支払い済み: 削除も paid_locked');
select lives_ok($$update logs set status = 'approved' where id = pg_temp.u('f6')$$, '支払い済み: 他のメンバーの同月の承認は通る');
select pg_temp.as_system();
select set_config('app.today', '2026-12-16', true);

-- ===== members =====
select pg_temp.taro();
select lives_ok($$update members set color = '#111111', emoji = '🐱' where id = pg_temp.u('c2')$$, '子: 自分の color / emoji は変更できる');
select throws_ok($$update members set name = '改名' where id = pg_temp.u('c2')$$, 'P0001', 'forbidden', '子: name は変更できない');
select throws_ok($$update members set sort_order = 9 where id = pg_temp.u('c2')$$, 'P0001', 'forbidden', '子: sort_order は変更できない');
select throws_ok($$update members set is_active = false where id = pg_temp.u('c2')$$, 'P0001', 'forbidden', '子: 自分を無効化できない');
select throws_ok($$update members set user_id = pg_temp.u('a7') where id = pg_temp.u('c2')$$, 'P0001', 'forbidden', '子: user_id は変更できない');

-- user_id は service_role だけ
select pg_temp.mama();
select throws_ok($$update members set user_id = pg_temp.u('a7') where id = pg_temp.u('c6')$$, 'P0001', 'forbidden', '親: user_id は authenticated では変更できない');
select throws_ok($$insert into members (household_id, user_id, role, name, color, emoji) values (pg_temp.u('b1'), pg_temp.u('a7'), 'child', '紐づけ', '#000000', '🙂')$$, 'P0001', 'forbidden', '親: user_id 付きで members を insert できない');
select lives_ok($$insert into members (id, household_id, role, name, color, emoji) values (pg_temp.u('c7'), pg_temp.u('b1'), 'parent', 'パパ', '#222222', '👨')$$, '親: user_id なしで members を insert できる');
select throws_ok($$update members set household_id = pg_temp.u('b1'), id = pg_temp.u('c9') where id = pg_temp.u('c6')$$, 'P0001', 'forbidden', '親: members の id は書き換えられない');
select pg_temp.as_system();
set local role service_role;
select lives_ok($$update members set user_id = pg_temp.u('a7') where id = pg_temp.u('c7')$$, 'service_role: user_id を書ける（招待フロー）');
reset role;

-- 最後の親（memberRules.test.ts）。いまの有効な親は mama と c7（パパ）の2人
select pg_temp.mama();
select lives_ok($$update members set role = 'child' where id = pg_temp.u('c7')$$, '親が2人いるとき、一方を子にできる');
select throws_ok($$update members set role = 'child' where id = pg_temp.u('c1')$$, 'P0001', 'forbidden', '最後の親を子にできない');
select throws_ok($$update members set is_active = false where id = pg_temp.u('c1')$$, 'P0001', 'forbidden', '最後の親を無効化できない');
select throws_ok($$delete from members where id = pg_temp.u('c1')$$, 'P0001', 'forbidden', '最後の親の自己 delete はできない');
select pg_temp.as_system();
update members set role = 'parent', is_active = false where id = pg_temp.u('c7');
select pg_temp.mama();
select throws_ok($$update members set role = 'child' where id = pg_temp.u('c1')$$, 'P0001', 'forbidden', '無効な親は数えないので、mama は最後の親のまま');
select lives_ok($$update members set role = 'parent', is_active = true where id = pg_temp.u('c7')$$, '親: 無効な親を再び有効にできる');
select lives_ok($$update members set is_active = false where id = pg_temp.u('c1')$$, '親が2人いるとき、自分を無効化できる');

-- ===== duties（duties.test.ts: 無効なメンバーは割り当て不可） =====
select pg_temp.as_system();
update members set is_active = true where id = pg_temp.u('c1');
select pg_temp.mama();
select throws_ok($$insert into duties (household_id, chore_id, weekday, member_id) values (pg_temp.u('b1'), pg_temp.u('d1'), 1, pg_temp.u('c6'))$$, 'P0001', 'inactive', '当番: 無効なメンバーは割り当てられない');
select lives_ok($$insert into duties (household_id, chore_id, weekday, member_id) values (pg_temp.u('b1'), pg_temp.u('d1'), 1, pg_temp.u('c2'))$$, '当番: 有効なメンバーは割り当てられる');
select throws_ok($$update duties set member_id = pg_temp.u('c6') where chore_id = pg_temp.u('d1') and weekday = 1$$, 'P0001', 'inactive', '当番: 無効なメンバーへの付け替えも inactive');
select pg_temp.as_system();
update members set is_active = false where id = pg_temp.u('c3');
select pg_temp.mama();
select lives_ok($$update duties set weekday = 6 where chore_id = pg_temp.u('d2') and weekday = 4$$, '当番: すでに割り当て済みの無効なメンバーの行は他の列を変えられる（過去の当番表は残す）');

-- ===== chores.schedule（schedule.test.ts: isValidSchedule） =====
select pg_temp.mama();
select lives_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', null)$$, 'schedule: null は可');
select lives_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"daily"}')$$, 'schedule: daily');
select lives_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly","weekdays":[0,3,6]}')$$, 'schedule: weekly（0〜6）');
select lives_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"monthly","day":31}')$$, 'schedule: monthly 31日');
select lives_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"once","date":"2026-02-28"}')$$, 'schedule: once 実在する日付');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly","weekdays":[]}')$$, 'P0001', 'invalid_input', 'schedule: weekly が空配列');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly","weekdays":[1,1]}')$$, 'P0001', 'invalid_input', 'schedule: weekly の重複');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly","weekdays":[7]}')$$, 'P0001', 'invalid_input', 'schedule: weekly の範囲外（7）');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly","weekdays":[1.5]}')$$, 'P0001', 'invalid_input', 'schedule: weekly が整数でない');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"weekly"}')$$, 'P0001', 'invalid_input', 'schedule: weekly に weekdays がない');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"monthly","day":0}')$$, 'P0001', 'invalid_input', 'schedule: monthly 0日');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"monthly","day":32}')$$, 'P0001', 'invalid_input', 'schedule: monthly 32日');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"monthly","day":"1"}')$$, 'P0001', 'invalid_input', 'schedule: monthly の day が文字列');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"once","date":"2026-02-30"}')$$, 'P0001', 'invalid_input', 'schedule: once の実在しない日付');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"once","date":"2026-2-3"}')$$, 'P0001', 'invalid_input', 'schedule: once の書式違い');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '{"kind":"yearly"}')$$, 'P0001', 'invalid_input', 'schedule: 知らない kind');
select throws_ok($$insert into chores (household_id, name, icon, schedule) values (pg_temp.u('b1'), 's', 'x', '"daily"')$$, 'P0001', 'invalid_input', 'schedule: オブジェクトでない');
select throws_ok($$update chores set schedule = '{"kind":"monthly","day":40}' where id = pg_temp.u('d1')$$, 'P0001', 'invalid_input', 'schedule: update でも検査される');

-- ===== 権限・差し替えの悪用防止 =====
select ok(not exists (
  select 1 from unnest(array['is_client_call()', 'jst_date(timestamptz)', 'today_with_override(text,name)', 'app_today()', 'is_valid_schedule(jsonb)', 'is_member_month_paid(uuid,date)',
    'logs_before_insert()', 'logs_before_update()', 'logs_before_delete()', 'members_guard()', 'duties_before_write()', 'chores_before_write()']) f,
       unnest(array['anon', 'authenticated']) r
  where has_function_privilege(r, 'public.' || f, 'execute')), 'trigger 関数・内部ヘルパーに anon / authenticated の実行権限がない');
select pg_temp.as_system();
select is(today_with_override('2020-01-01', 'authenticator'), jst_date(now()), 'app.today: 接続ユーザーが postgres でなければ差し替えは無視される（PostgREST 経由のクライアント）');
select is(today_with_override('2020-01-01', 'postgres'), '2020-01-01'::date, 'app.today: postgres 接続なら差し替えが効く');
select is(today_with_override('', 'postgres'), jst_date(now()), 'app.today: 空なら本当の今日');

select * from finish();
rollback;
