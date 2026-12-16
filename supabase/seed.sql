-- ローカル開発・結合テスト（S-012）専用の初期データ。本番には絶対に流さない。
--
-- ★ ローカル専用の固定パスワード: 'local-pass-1234'（全ユーザー共通）
-- サインイン用ユーザー名（auth のメール形式）:
--   親  mama@kaji.invalid   （ママ）
--   子  taro@kaji.invalid   （たろう）
--   子  hanako@kaji.invalid （はなこ）

insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
) values
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'authenticated', 'authenticated',
   'mama@kaji.invalid', crypt('local-pass-1234', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a2', 'authenticated', 'authenticated',
   'taro@kaji.invalid', crypt('local-pass-1234', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', ''),
  ('00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a3', 'authenticated', 'authenticated',
   'hanako@kaji.invalid', crypt('local-pass-1234', gen_salt('bf')), now(),
   '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');

-- パスワードサインインに auth.identities の行が必要
insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select gen_random_uuid(), u.id, u.id::text, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now(), now()
from auth.users u
where u.email in ('mama@kaji.invalid', 'taro@kaji.invalid', 'hanako@kaji.invalid');

insert into households (id, name) values
  ('00000000-0000-0000-0000-0000000000b1', 'わが家');

insert into members (id, household_id, user_id, role, name, color, emoji, sort_order) values
  ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'parent', 'ママ',   '#e76f51', '👩', 0),
  ('00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a2', 'child',  'たろう', '#2a9d8f', '👦', 1),
  ('00000000-0000-0000-0000-0000000000c3', '00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a3', 'child',  'はなこ', '#e9c46a', '👧', 2);

insert into chores (id, household_id, name, icon, sort_order) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000b1', '洗濯',     '🧺', 0),
  ('00000000-0000-0000-0000-0000000000d2', '00000000-0000-0000-0000-0000000000b1', '食器洗い', '🍽️', 1),
  ('00000000-0000-0000-0000-0000000000d3', '00000000-0000-0000-0000-0000000000b1', '掃除',     '🧹', 2);
