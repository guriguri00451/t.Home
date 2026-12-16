-- 家事バンクのテーブル定義（spec 3章・docs/architecture.md が正）。
-- 世帯をまたぐ参照は複合 FK（household_id, id）で DB に弾かせる。trigger では検査しない。
-- RLS・trigger・RPC は後続の migration で入れる。

create table households (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  require_approval boolean not null default true,
  own_duty_amount_yen int not null default 20 check (own_duty_amount_yen >= 0),
  other_amount_yen int not null default 50 check (other_amount_yen >= 0),
  created_at timestamptz not null default now()
);

create table members (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id),
  user_id uuid unique references auth.users (id),
  role text not null default 'child' check (role in ('parent', 'child')),
  name text not null,
  color text not null,
  emoji text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  -- 他テーブルの複合 FK の参照先になる
  unique (household_id, id)
);

create table chores (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id),
  name text not null,
  icon text not null,
  sort_order int not null default 0,
  is_active boolean not null default true,
  -- 形（daily / weekly / monthly / once）の検査は trigger 側（S-004）で行う
  schedule jsonb,
  unique (household_id, id)
);

create table duties (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id),
  chore_id uuid not null,
  weekday int not null check (weekday between 0 and 6),
  member_id uuid not null,
  unique (chore_id, weekday),
  foreign key (household_id, chore_id) references chores (household_id, id),
  foreign key (household_id, member_id) references members (household_id, id)
);

create table logs (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id),
  member_id uuid not null,
  chore_id uuid not null,
  log_date date not null,
  amount_yen int not null check (amount_yen >= 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  reject_reason text,
  note text,
  created_at timestamptz not null default now(),
  foreign key (household_id, member_id) references members (household_id, id),
  foreign key (household_id, chore_id) references chores (household_id, id),
  -- reviewed_by が null のときは MATCH SIMPLE で検査されない（未レビューの行）
  foreign key (household_id, reviewed_by) references members (household_id, id)
);

-- 同日同家事は家族全体で1回まで。rejected は枠を占有しない（pending は占有する）。
create unique index logs_chore_day_unique
  on logs (household_id, log_date, chore_id)
  where status <> 'rejected';

create table payouts (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references households (id),
  member_id uuid not null,
  month date not null check (extract(day from month) = 1),
  amount_yen int not null check (amount_yen >= 0),
  paid_at timestamptz not null default now(),
  paid_by uuid not null,
  unique (member_id, month),
  foreign key (household_id, member_id) references members (household_id, id),
  foreign key (household_id, paid_by) references members (household_id, id)
);

-- FK 列の索引（複合 FK の参照元側。unique 制約で既に先頭列が覆われているものは除く）
create index members_household_idx on members (household_id);
create index chores_household_idx on chores (household_id);
create index logs_member_idx on logs (household_id, member_id, log_date);
create index payouts_household_idx on payouts (household_id, month);
