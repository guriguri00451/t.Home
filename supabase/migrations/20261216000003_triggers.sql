-- trigger（spec 3章「triggerで保証すること」、docs/architecture.md 10 が正）。
-- ドメインの純粋関数（src/domain/logRules.ts・amounts.ts・memberRules.ts・duties.ts・schedule.ts）と同じ結果になるように書く。
-- エラーは raise exception '<RepositoryErrorCode>'（message がコードそのもの）。重複だけ message 'duplicate' + SQLSTATE 23505。
--
-- 呼び出し元の区別：
--   client = PostgREST が `set local role` した authenticated / anon。trigger の厳しいルールはこちらにだけ効かせる。
--   それ以外（postgres のマイグレーション・seed、service_role の Edge Function）は信頼する呼び出し元として、
--   「client が送った値を信用しない」系のルール（status 強制・日付範囲・列制限・user_id・最後の親）だけを免除する。
--   金額の算出・支払い済みロック・重複・無効なメンバー/家事への拒否は、誰が書いても守る（データの整合性のため）。
-- trigger 関数は security definer：「1回だけ」の家事の chores 行を for update でロックするには、
-- 子（chores の update ポリシーを持たない）でもロックできる必要があるため。search_path は固定する。
-- role の判定は current_setting('role')（SET ROLE の値）。definer の中でも呼び出し元のロールが読める。

-- ヘルパー ------------------------------------------------------------------

create function is_client_call() returns boolean
language sql stable as $$
  select coalesce(current_setting('role', true), 'none') in ('authenticated', 'anon')
$$;

-- JST の日付。境界は JST 0:00（UTC 15:00）。テストで直接呼べるよう切り出している
create function jst_date(at timestamptz) returns date
language sql immutable as $$
  select (at at time zone 'Asia/Tokyo')::date
$$;

-- 「今日」（JST）の決め方。差し替え（app.today）は接続ユーザーが postgres のときだけ効く：
-- PostgREST 経由のクライアントの session_user は authenticator なので、set_config しても無視される。
create function today_with_override(override text, connected_as name) returns date
language sql stable as $$
  select case when nullif(override, '') is not null and connected_as = 'postgres'
    then override::date else jst_date(now()) end
$$;

create function app_today() returns date
language sql stable as $$
  select today_with_override(current_setting('app.today', true), session_user)
$$;

-- src/domain/schedule.ts の isValidSchedule と同じ判定。null（予定なし）は呼び出し側で許可する。
create function is_valid_schedule(schedule jsonb) returns boolean
language plpgsql immutable as $$
declare
  weekday jsonb;
  seen int[] := '{}';
  day_text text;
begin
  if jsonb_typeof(schedule) is distinct from 'object' then return false; end if;
  case schedule ->> 'kind'
    when 'daily' then
      return true;
    when 'weekly' then
      if jsonb_typeof(schedule -> 'weekdays') is distinct from 'array' or jsonb_array_length(schedule -> 'weekdays') = 0 then
        return false;
      end if;
      for weekday in select * from jsonb_array_elements(schedule -> 'weekdays') loop
        if jsonb_typeof(weekday) <> 'number'
           or (weekday #>> '{}')::numeric <> trunc((weekday #>> '{}')::numeric)
           or (weekday #>> '{}')::numeric not between 0 and 6
           or (weekday #>> '{}')::numeric::int = any (seen) then
          return false;
        end if;
        seen := seen || (weekday #>> '{}')::numeric::int;
      end loop;
      return true;
    when 'monthly' then
      return jsonb_typeof(schedule -> 'day') = 'number'
        and (schedule #>> '{day}')::numeric = trunc((schedule #>> '{day}')::numeric)
        and (schedule #>> '{day}')::numeric between 1 and 31;
    when 'once' then
      if jsonb_typeof(schedule -> 'date') is distinct from 'string' then return false; end if;
      day_text := schedule ->> 'date';
      if day_text !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
      -- 2月30日のような実在しない日付は往復して同じ文字列に戻らない（to_date が弾く場合もある）
      begin
        return to_char(to_date(day_text, 'YYYY-MM-DD'), 'YYYY-MM-DD') = day_text;
      exception when others then
        return false;
      end;
    else
      return false;
  end case;
end $$;

-- そのメンバー・月の payout があるか（支払い済みロックの判定。月は log_date の月）
create function is_member_month_paid(p_member_id uuid, p_log_date date) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from payouts
    where member_id = p_member_id and month = date_trunc('month', p_log_date)::date)
$$;

-- logs ----------------------------------------------------------------------

create function logs_before_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_client boolean := is_client_call();
  actor members;
  target members;
  chore chores;
  household households;
  duty_member_id uuid;
begin
  select * into target from members where id = new.member_id and household_id = new.household_id;
  select * into chore from chores where id = new.chore_id and household_id = new.household_id;
  select * into household from households where id = new.household_id;
  -- 存在しない参照・別世帯の参照は複合 FK が弾く
  if target.id is null or chore.id is null or household.id is null then return new; end if;

  if is_client then
    select * into actor from members where id = my_member_id();
    -- 他人の名義・他世帯・無効なアカウントは RLS（logs_*_insert の with check）が弾く。ここでは値を触らない
    if actor.id is null or actor.household_id <> new.household_id
       or (actor.role = 'child' and actor.id <> new.member_id) then
      return new;
    end if;
    -- JST の今日から過去7日まで。未来日と8日以上前は不可（isWithinBackfillRange）
    if app_today() - new.log_date not between 0 and 7 then
      raise exception 'out_of_range';
    end if;
  end if;

  -- 代理記録でも「やった人」（member_id）で判定する
  if not chore.is_active or not target.is_active then
    raise exception 'inactive';
  end if;
  -- mark_paid が members 行を for update でロックするので、支払い確定と同時の記録をここで待たせる。
  -- 待った後の is_member_month_paid は新しい文なので、コミット済みの payout が見え、paid_locked になる
  perform 1 from members where id = new.member_id for key share;
  if is_member_month_paid(new.member_id, new.log_date) then
    raise exception 'paid_locked';
  end if;

  -- 「1回だけ」は日付を問わず1件。同時に記録されて両方通らないよう、chores の行をロックしてから数える。
  -- 通常の家事の同日重複は unique index（logs_chore_day_unique）が 23505 で止める
  if chore.schedule ->> 'kind' = 'once' then
    perform 1 from chores where id = chore.id for update;
    if exists (select 1 from logs where chore_id = chore.id and status <> 'rejected') then
      raise exception 'duplicate' using errcode = 'unique_violation';
    end if;
  end if;

  -- 金額は当番表で決め直す（amountForLog）。クライアントが送った値は捨てる
  select d.member_id into duty_member_id
  from duties d where d.chore_id = chore.id and d.weekday = extract(dow from new.log_date)::int;
  new.amount_yen := case when duty_member_id = new.member_id
    then household.own_duty_amount_yen else household.other_amount_yen end;

  if is_client then
    -- resolveApproval。reviewed_* / reject_reason / created_at もクライアントの値は使わない
    new.reject_reason := null;
    new.created_at := now();
    if actor.role = 'parent' then
      new.status := 'approved';
      new.reviewed_by := actor.id;
      new.reviewed_at := now();
    else
      new.status := case when household.require_approval then 'pending' else 'approved' end;
      new.reviewed_by := null;
      new.reviewed_at := null;
    end if;
  end if;
  return new;
end $$;

create function logs_before_update() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_client boolean := is_client_call();
  actor members;
begin
  if is_member_month_paid(old.member_id, old.log_date) then
    raise exception 'paid_locked';
  end if;

  if is_client then
    select * into actor from members where id = my_member_id();
    if actor.id is null or actor.role <> 'parent' or actor.household_id <> old.household_id then
      raise exception 'forbidden';
    end if;
    -- 変えてよいのは status / reviewed_by / reviewed_at / reject_reason だけ
    if (new.id, new.household_id, new.member_id, new.chore_id, new.log_date, new.amount_yen, new.note, new.created_at)
       is distinct from
       (old.id, old.household_id, old.member_id, old.chore_id, old.log_date, old.amount_yen, old.note, old.created_at) then
      raise exception 'forbidden';
    end if;
  end if;

  if new.status is distinct from old.status then
    -- pending → approved / rejected、approved → rejected だけ（rejected は終点）
    if not ((old.status = 'pending' and new.status in ('approved', 'rejected'))
            or (old.status = 'approved' and new.status = 'rejected')) then
      raise exception 'invalid_status';
    end if;
    if is_client then
      new.reviewed_by := actor.id;
      new.reviewed_at := now();
      if new.status = 'approved' then new.reject_reason := null; end if;
    end if;
  elsif (new.reviewed_by, new.reviewed_at, new.reject_reason)
        is distinct from (old.reviewed_by, old.reviewed_at, old.reject_reason) then
    -- 状態を変えずに承認印・理由だけ書き換えるのは不可
    raise exception 'invalid_status';
  end if;
  return new;
end $$;

create function logs_before_delete() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if is_member_month_paid(old.member_id, old.log_date) then
    raise exception 'paid_locked';
  end if;
  return old;
end $$;

create trigger logs_before_insert before insert on logs
  for each row execute function logs_before_insert();
create trigger logs_before_update before update on logs
  for each row execute function logs_before_update();
create trigger logs_before_delete before delete on logs
  for each row execute function logs_before_delete();

-- members -------------------------------------------------------------------

create function members_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  is_client boolean := is_client_call();
  actor members;
begin
  if tg_op = 'INSERT' then
    -- user_id（auth.users への紐づけ）は招待フロー＝service_role（Edge Function）だけが書く。
    -- 親が無所属の auth ユーザーを自世帯に紐づけられないようにする（RLS の TODO(S-004)）
    if is_client and new.user_id is not null then raise exception 'forbidden'; end if;
    return new;
  end if;

  if tg_op = 'UPDATE' and is_client then
    if (new.id, new.household_id, new.user_id) is distinct from (old.id, old.household_id, old.user_id) then
      raise exception 'forbidden';
    end if;
    select * into actor from members where id = my_member_id();
    if actor.id is null then raise exception 'forbidden'; end if;
    -- 子は自分の color / emoji だけ（親は全列。RLS は行単位なので列の制限はここ）
    if actor.role = 'child'
       and (new.role, new.name, new.sort_order, new.is_active) is distinct from (old.role, old.name, old.sort_order, old.is_active) then
      raise exception 'forbidden';
    end if;
  end if;

  -- 最後の有効な親を、子にする・無効化する・削除するのは不可（無効な親は操作できないので数えない）
  if is_client and old.role = 'parent' and old.is_active
     and (tg_op = 'DELETE' or not (new.role = 'parent' and new.is_active)) then
    -- 親同士が同時に互いを外して 0 人にならないよう、世帯の行でロックして直列化する
    perform 1 from households where id = old.household_id for update;
    if not exists (
      select 1 from members
      where household_id = old.household_id and id <> old.id and role = 'parent' and is_active) then
      raise exception 'forbidden';
    end if;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end $$;

create trigger members_guard before insert or update or delete on members
  for each row execute function members_guard();

-- duties --------------------------------------------------------------------

create function duties_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  assignee members;
begin
  if tg_op = 'UPDATE' and new.member_id = old.member_id then return new; end if;
  -- 過去の当番表は残すので、検査するのは新しく割り当てるときだけ
  select * into assignee from members where id = new.member_id and household_id = new.household_id;
  if assignee.id is not null and not assignee.is_active then raise exception 'inactive'; end if;
  return new;
end $$;

create trigger duties_before_write before insert or update on duties
  for each row execute function duties_before_write();

-- chores --------------------------------------------------------------------

create function chores_before_write() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.schedule is not null
     and (tg_op = 'INSERT' or new.schedule is distinct from old.schedule)
     and not is_valid_schedule(new.schedule) then
    raise exception 'invalid_input';
  end if;
  return new;
end $$;

create trigger chores_before_write before insert or update on chores
  for each row execute function chores_before_write();

-- 権限 ----------------------------------------------------------------------
-- 内部関数なので誰にも直接実行させない（trigger は関数の実行権限を見ない。definer の中からは owner として呼べる）
revoke execute on function
  is_client_call(), jst_date(timestamptz), today_with_override(text, name), app_today(), is_valid_schedule(jsonb), is_member_month_paid(uuid, date),
  logs_before_insert(), logs_before_update(), logs_before_delete(),
  members_guard(), duties_before_write(), chores_before_write()
from public, anon, authenticated;
