-- RLS とヘルパー関数（spec 3章「RLS」が正）。
-- 列の制限・status の強制・金額・日付範囲・支払い済みロックは trigger（S-004）の担当で、ここでは書かない。
-- RLS の with check で表せる範囲（自世帯・自分の member_id・role）だけをここで強制する。

-- ヘルパー ------------------------------------------------------------------
-- security definer にするのは、members のポリシーから members を引くと invoker 権限では
-- RLS が再帰して "infinite recursion detected in policy" になるため。
-- is_active = true の行だけを返す：無効化されたアカウントは JWT が生きていても権限を失う。

create function my_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from members where user_id = auth.uid() and is_active
$$;

create function my_household_id() returns uuid
language sql stable security definer set search_path = public as $$
  select household_id from members where user_id = auth.uid() and is_active
$$;

create function is_parent() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select role = 'parent' from members where user_id = auth.uid() and is_active),
    false)
$$;

-- Supabase は public の関数に anon への execute を既定で付けるので、public とは別に anon も明示的に外す
revoke execute on function my_member_id(), my_household_id(), is_parent() from public, anon;
grant execute on function my_member_id(), my_household_id(), is_parent() to authenticated;

alter table households enable row level security;
alter table members enable row level security;
alter table chores enable row level security;
alter table duties enable row level security;
alter table logs enable row level security;
alter table payouts enable row level security;

-- households ----------------------------------------------------------------
-- insert ポリシーは作らない：新しい世帯は自分の世帯ではあり得ない（id = my_household_id() が常に偽）ので、
-- 世帯の作成は service_role / 招待フローの責務。
create policy households_select on households for select to authenticated
  using (id = my_household_id());
create policy households_update on households for update to authenticated
  using (is_parent() and id = my_household_id())
  with check (is_parent() and id = my_household_id());
create policy households_delete on households for delete to authenticated
  using (is_parent() and id = my_household_id());

-- members -------------------------------------------------------------------
create policy members_select on members for select to authenticated
  using (household_id = my_household_id());
create policy members_parent_insert on members for insert to authenticated
  with check (is_parent() and household_id = my_household_id());
create policy members_parent_update on members for update to authenticated
  using (is_parent() and household_id = my_household_id())
  with check (is_parent() and household_id = my_household_id());
create policy members_parent_delete on members for delete to authenticated
  using (is_parent() and household_id = my_household_id());
-- 子は自分の行だけ更新できる。color / emoji 以外を触らせない列の制限は trigger（S-004）。
-- role = 'child' は with check で書ける範囲：自分を親に昇格させる更新はここで弾く。
create policy members_child_update_self on members for update to authenticated
  using (id = my_member_id() and household_id = my_household_id())
  with check (id = my_member_id() and household_id = my_household_id() and role = 'child');

-- chores / duties -----------------------------------------------------------
create policy chores_select on chores for select to authenticated
  using (household_id = my_household_id());
create policy chores_parent_insert on chores for insert to authenticated
  with check (is_parent() and household_id = my_household_id());
create policy chores_parent_update on chores for update to authenticated
  using (is_parent() and household_id = my_household_id())
  with check (is_parent() and household_id = my_household_id());
create policy chores_parent_delete on chores for delete to authenticated
  using (is_parent() and household_id = my_household_id());

create policy duties_select on duties for select to authenticated
  using (household_id = my_household_id());
create policy duties_parent_insert on duties for insert to authenticated
  with check (is_parent() and household_id = my_household_id());
create policy duties_parent_update on duties for update to authenticated
  using (is_parent() and household_id = my_household_id())
  with check (is_parent() and household_id = my_household_id());
create policy duties_parent_delete on duties for delete to authenticated
  using (is_parent() and household_id = my_household_id());

-- logs ----------------------------------------------------------------------
create policy logs_select on logs for select to authenticated
  using (household_id = my_household_id());
create policy logs_parent_insert on logs for insert to authenticated
  with check (is_parent() and household_id = my_household_id());
create policy logs_parent_update on logs for update to authenticated
  using (is_parent() and household_id = my_household_id())
  with check (is_parent() and household_id = my_household_id());
create policy logs_parent_delete on logs for delete to authenticated
  using (is_parent() and household_id = my_household_id());
-- 子の insert は自分の行のみ許可。status は RLS で縛らない：require_approval = false の世帯では
-- trigger（S-004）が子の insert を approved に書き換えるため、ここで pending 固定にすると矛盾する。
-- 子が自分の log を approved にできないことは、子に update 権限がないこと（status 変更は親のみ）と
-- insert 時の trigger による status 強制の2つで守る。
create policy logs_child_insert on logs for insert to authenticated
  with check (member_id = my_member_id() and household_id = my_household_id());
create policy logs_child_delete_own_pending on logs for delete to authenticated
  using (member_id = my_member_id() and household_id = my_household_id() and status = 'pending');

-- payouts -------------------------------------------------------------------
create policy payouts_select on payouts for select to authenticated
  using (household_id = my_household_id());
create policy payouts_parent_insert on payouts for insert to authenticated
  with check (is_parent() and household_id = my_household_id());
create policy payouts_parent_update on payouts for update to authenticated
  using (is_parent() and household_id = my_household_id())
  with check (is_parent() and household_id = my_household_id());
create policy payouts_parent_delete on payouts for delete to authenticated
  using (is_parent() and household_id = my_household_id());
