-- RPC（approve_logs / mark_paid）と Realtime（spec 3章・docs/architecture.md の書き込み経路が正）。
-- 両関数とも security invoker：RLS と logs の trigger（paid_locked・invalid_status など）をそのまま効かせる。
-- エラーは raise exception '<RepositoryErrorCode>'（message がコードそのもの）。
-- トランザクションは READ COMMITTED（Postgres 既定）前提。行ロックを取ったあとの SELECT は最新のコミット済みを見る。

-- approve_logs ---------------------------------------------------------------
-- 全件 pending → approved。1件でも失敗したら例外で全件巻き戻る（関数全体が1トランザクション）。
-- reviewed_by / reviewed_at は logs_before_update が呼び出し元で強制するので、ここでは触らない。
create function approve_logs(ids uuid[]) returns void
language plpgsql security invoker set search_path = public as $$
declare
  max_ids constant int := 500;
  v_ids uuid[];
  v_found int;
  v_not_pending int;
begin
  if not is_parent() then raise exception 'forbidden'; end if;
  -- 空配列・null・null 要素入りは呼び出し側のバグ。黙って成功にしない
  -- 上限 max_ids は1回のロック・更新の大きさを抑えるため
  if ids is null or cardinality(ids) = 0 or cardinality(ids) > max_ids or array_position(ids, null) is not null then
    raise exception 'invalid_input';
  end if;
  select array_agg(distinct i) into v_ids from unnest(ids) as i;

  -- 先にロック。別世帯・存在しない id は RLS で見えないので「見つからない」に揃う
  select count(*), count(*) filter (where status <> 'pending')
    into v_found, v_not_pending
  from (select status from logs where id = any (v_ids) for update) as locked;
  if v_found <> cardinality(v_ids) then raise exception 'not_found'; end if;

  -- 支払い済みの月は trigger が paid_locked で拒否する（pending でない行より先に判定したいので update を先に走らせる）
  update logs set status = 'approved' where id = any (v_ids) and status = 'pending';
  -- approved → approved は trigger が素通しするため、pending 以外が混ざっていたらここで落とす
  if v_not_pending > 0 then raise exception 'invalid_status'; end if;
end $$;

-- mark_paid -------------------------------------------------------------------
-- 確認待ちの処理・承認済み合計・payout の insert を1トランザクションで行う。
-- 同時に logs の insert・承認が走っても額と記録がずれないよう、対象メンバーの members 行を for update でロックする。
-- logs の insert 側は logs_before_insert が同じ members 行に for key share を取って待ち、
-- 待った後に支払い済み判定をやり直す（0003 参照）ので、支払い確定後の月には記録が入らず paid_locked になる。
-- そのうえで対象月の logs も for update でロックし、承認・却下と合計の間に他の更新が割り込まないようにする。
-- 合計は、ロックを取ったあとの SELECT（READ COMMITTED なので最新のコミット済みを見る）で計算する。
create function mark_paid(member_id uuid, month date, resolution text) returns payouts
language plpgsql security invoker set search_path = public as $$
declare
  v_member_id alias for member_id;
  v_month alias for month;
  v_resolution alias for resolution;
  v_household_id uuid;
  v_month_end date;
  v_pending int;
  v_total int;
  v_payout payouts;
begin
  if not is_parent() then raise exception 'forbidden'; end if;
  if v_member_id is null or v_month is null
     or extract(day from v_month) <> 1
     or (v_resolution is not null and v_resolution not in ('approve_pending', 'reject_pending')) then
    raise exception 'invalid_input';
  end if;

  -- RLS により別世帯のメンバーは見えない → 存在しないメンバーと同じ not_found
  select household_id into v_household_id from members m where m.id = v_member_id for update;
  if v_household_id is null then raise exception 'not_found'; end if;

  if exists (select 1 from payouts p where p.member_id = v_member_id and p.month = v_month) then
    raise exception 'already_paid';
  end if;

  v_month_end := (v_month + interval '1 month')::date;
  -- 対象月の logs を先にロックする（以降の判定・更新・合計はこの行集合に対して行う）
  perform 1 from logs l
  where l.member_id = v_member_id and l.log_date >= v_month and l.log_date < v_month_end
  for update;

  select count(*) into v_pending from logs l
  where l.member_id = v_member_id and l.log_date >= v_month and l.log_date < v_month_end and l.status = 'pending';
  if v_pending > 0 then
    -- planPendingResolution と同じ判定
    if v_resolution is null then raise exception 'pending_logs_remain'; end if;
    update logs l
    set status = case v_resolution when 'approve_pending' then 'approved' else 'rejected' end
    where l.member_id = v_member_id and l.log_date >= v_month and l.log_date < v_month_end and l.status = 'pending';
  end if;

  select coalesce(sum(l.amount_yen), 0) into v_total from logs l
  where l.member_id = v_member_id and l.log_date >= v_month and l.log_date < v_month_end and l.status = 'approved';

  insert into payouts (household_id, member_id, month, amount_yen, paid_by)
  values (v_household_id, v_member_id, v_month, v_total, my_member_id())
  returning * into v_payout;
  return v_payout;
end $$;

-- 実行権限は authenticated だけ（anon への既定 grant も明示的に外す）
revoke execute on function approve_logs(uuid[]), mark_paid(uuid, date, text) from public, anon;
grant execute on function approve_logs(uuid[]), mark_paid(uuid, date, text) to authenticated;

-- Realtime -------------------------------------------------------------------
alter publication supabase_realtime add table households, members, chores, duties, logs, payouts;
