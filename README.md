# 家事バンク

家事をやったらお金がもらえる、家族向けの PWA（React + TypeScript + Vite）。子が家事を記録し、親が承認し、月末に親が支払い済みにする。1回きりの用事は、頻度「1回だけ」の家事として出す。

仕様は [docs/kaji-app-spec-for-claude-code.md](docs/kaji-app-spec-for-claude-code.md)、設計判断は [docs/architecture.md](docs/architecture.md) を参照。

## 起動・テスト・ビルド

```
npm install
npm run dev     # 開発サーバ
npm test        # Vitest（watch しない）
npm run build   # 型チェック＋ビルド
```

## デモモード

環境変数 `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` が**未設定**のときのモード（`npm run dev` を何も設定せずに動かした状態）。

- データはブラウザの localStorage（キー `kaji-bank.demo.v1`）にだけ保存される。サーバには送られず、ブラウザや端末をまたいで共有もされない
- 画面上部の「操作するメンバー」で親・子を切り替えて、両方の画面を1つのブラウザで試せる。切り替えるとタブ構成と起動画面も変わる
- ログインはなく、設定画面のログアウトは無効表示。家族ごとのログイン・端末間の同期は Supabase モード（下記）

## ロールと権限

| 操作 | 親 | 子 |
|---|---|---|
| タブ | 管理・今日・今月・履歴・設定 | 今日・今月・履歴・設定（管理なし） |
| 起動画面 | 承認待ちがあれば管理、なければ今日 | 今日 |
| 家事を記録 | 自分の分＋他メンバーの代理記録。即承認済み | 自分の分のみ。承認制ONなら確認待ち、OFFなら即承認済み |
| 後付け記録 | 過去7日まで。やった人を選べる | 過去7日まで。自分の分のみ |
| 記録の取り消し | 全員分（拒否扱い、理由は任意） | 自分の確認待ちのみ |
| 承認・却下 | できる（個別／まとめて承認） | できない |
| 家事の追加・編集、金額設定の変更 | できる | できない |
| メンバー | 追加・名前/色/絵文字/ロールの編集。最後の親は子にも無効化もできない | 自分の色・絵文字のみ |
| 承認制の切り替え | できる | できない |
| 支払い済みにする・取り消す | できる | できない |

そのほか、金額は「その日の当番表で、やった人が当番なら20円／他の人が当番（または当番なし）なら50円」で決まり（世帯設定で変更可。後付けは記録日の曜日、代理記録はやった人で判定）、記録時点の額で固定され（スナップショット）、承認済みの記録の金額は変えられない。間違いは取り消して記録し直す。同じ日に同じ家事は重複して記録できず、既存の記録が表示される。

## 承認制

世帯設定（親が設定画面で切り替え。初期値ON）。

- ON：子の記録は「確認待ち」になり、親が承認するまで集計・今月の合計に入らない
- OFF：子の記録も即承認済み
- 親の記録は設定にかかわらず常に承認済み

## 支払い済みの月のロック

支払いは「メンバー × 月」単位。支払い済みにすると、**そのメンバーのその月**の記録は追加・後付け・承認・却下・取り消しがすべてできなくなる（他メンバーの同じ月は影響を受けない）。親が支払いを取り消せば再び変更できる。

確認待ちが残っているメンバー・月は、支払い時に3択（まとめて承認して支払い／確認待ちを却下して支払い／キャンセル）になり、確認待ちを残したまま確定しない。

## Vercel へのデプロイ

1. このリポジトリを GitHub に push する
2. Vercel で「Add New → Project」から GitHub のリポジトリを Import する（Vite は自動検出。設定変更は不要）
3. Deploy。環境変数を設定しなければデモモードで公開される

`main` への push で本番、PR ごとにプレビュー URL が出る。ルーターがないので `vercel.json` は不要。

## Supabase の手順

### デモモードとの違い

| | デモモード | Supabase モード |
|---|---|---|
| 切り替え | 環境変数なし | `VITE_SUPABASE_URL` と `VITE_SUPABASE_ANON_KEY` の**両方**がある |
| データ | ブラウザの localStorage のみ | Supabase の Postgres。端末間でリアルタイムに同期 |
| ログイン | なし（「操作するメンバー」で切り替え） | ユーザー名＋パスワード。親・子それぞれが自分の端末でログイン |
| 用途 | 試す・開発 | 家族での運用（公開 URL はこちらだけで運用する） |

- デモモードのデータは Supabase に**移行されない**（移行機能はない）。Supabase モードは空の状態から始める
- 認証は個人アカウント。ユーザー名は内部で `<ユーザー名>@kaji.invalid` の合成メールになり、メール確認はしない。パスワードを忘れたら親が設定画面から再設定する（メールでの自己復旧はできない）。ユーザー名は `^[a-z0-9_-]{3,20}$`
- 子のアカウントは、親が設定画面から発行する（Edge Function `admin-account`）。発行した認証情報は親が家族に直接渡す

### ローカル開発

前提：Docker が起動していること。Supabase CLI は `npx supabase ...` でもよい（以下は `supabase` と書く）。

```
supabase start                # ローカルの Supabase を起動（初回はイメージ取得で時間がかかる）
supabase db reset             # migration（supabase/migrations/）を流し直し、supabase/seed.sql を投入
supabase test db              # pgTAP（supabase/tests/*.test.sql。RLS・trigger・RPC）
npm run test:integration      # 結合テスト（ローカルの Supabase が起動・seed 済みであること）
supabase status               # URL とキーの確認
supabase stop
```

ポート（`supabase/config.toml`。他プロジェクトとの衝突を避けて既定値から変えている）：API `54421`、DB `54422`、Studio `54423`。API の URL は `http://127.0.0.1:54421`。

**ローカルで Supabase モードのアプリを動かす**

1. `supabase status -o env` で出る `API_URL` と `ANON_KEY` を、プロジェクト直下の `.env.local` に書く（`.env.local` は git 管理外。コミットしない）

   ```
   VITE_SUPABASE_URL=http://127.0.0.1:54421
   VITE_SUPABASE_ANON_KEY=<ANON_KEY の値>
   ```
2. `npm run dev` → ログイン画面が出る。`.env.local` を消す（または値を空にする）とデモモードに戻る

**seed のログイン用ユーザー**（ローカル専用。パスワードは全員共通 `local-pass-1234`。本番には絶対に流さない）

| ロール | ユーザー名（ログイン画面に入力） | メンバー名 |
|---|---|---|
| 親 | `mama`（`mama@kaji.invalid`） | ママ |
| 子 | `taro`（`taro@kaji.invalid`） | たろう |
| 子 | `hanako`（`hanako@kaji.invalid`） | はなこ |

世帯は「わが家」、家事は洗濯・食器洗い・掃除の3つ。

### 本番の準備（H-1〜H-5）

#### H-1 Supabase プロジェクトを作る

1. [supabase.com](https://supabase.com) にサインインし、「New project」で無料プラン（Free）のプロジェクトを作る。リージョンは近いところ（東京など）、DB パスワードは控えておく
2. 左メニュー「Authentication」→「Sign In / Providers」→ Email で **「Confirm email」を OFF** にして保存（合成メール `@kaji.invalid` は届かないので、ON だとログインできない）
3. 「Authentication」→「Sessions」の **「Time-box user sessions」と「Inactivity timeout」は設定しない**（空のまま）。電波が悪いだけで勝手にログアウトさせないため
4. 「Project Settings」→「API」で、Project URL と anon (public) key を控える（H-5 で使う）。`service_role` キーは使わない・どこにも貼らない

#### H-2 migration を本番に適用する

```
supabase login
supabase link --project-ref <プロジェクトの Reference ID>   # Project Settings → General で確認
supabase db push                                            # supabase/migrations/ を本番に適用
```

`seed.sql` は `db push` では流れない（流してはいけない）。

#### H-3 Edge Function をデプロイする

```
supabase functions deploy admin-account
```

`SUPABASE_URL` と `SUPABASE_SERVICE_ROLE_KEY` は Supabase 側が Edge Function の環境変数として自動で入れる。**service_role キーはクライアント（`VITE_*`・ブラウザ）に出さない**。Function は呼び出した人の JWT で親かどうかを確かめてから、service_role で auth ユーザーを作る。

#### H-4 最初の親アカウントを作る

最初の親は設定画面から作れない（ログインできる親がまだいない）ので、Dashboard で作る。

1. 「Authentication」→「Users」→「Add user」→「Create new user」で、Email に `<ユーザー名>@kaji.invalid`（例 `mama@kaji.invalid`）、Password を入れ、**「Auto Confirm User」にチェック**して作成
2. 「SQL Editor」で次を実行する（`declare` 内の `v_email`・世帯名・名前・色・絵文字を書き換える。ユーザーがなければエラーで止まる。何度も流すと世帯が増えるので、1回だけ実行する）。SQL Editor は postgres 権限で動くので、service_role しか書けない `members.user_id` も書ける

```sql
do $$
declare
  v_email     text := 'mama@kaji.invalid';  -- 手順1で作ったユーザーのメール
  v_household text := 'わが家';
  v_name      text := 'ママ';
  v_color     text := '#e76f51';
  v_emoji     text := '👩';
  v_user_id   uuid;
  v_household_id uuid;
begin
  select id into v_user_id from auth.users where email = v_email;
  if v_user_id is null then
    raise exception 'auth.users に % がない。手順1を確認する', v_email;
  end if;

  insert into households (name) values (v_household) returning id into v_household_id;

  insert into members (household_id, user_id, role, name, color, emoji, sort_order)
  values (v_household_id, v_user_id, 'parent', v_name, v_color, v_emoji, 0);
end $$;
```

3. アプリの公開 URL でそのユーザー名・パスワードでログインし、設定画面から子のアカウントを発行する（子ごとにユーザー名とパスワードを決めて、親が本人に渡す）。家族の端末では URL を開いてログイン →「ホーム画面に追加」

#### H-5 Vercel に環境変数を設定する

1. Vercel のプロジェクト →「Settings」→「Environment Variables」に `VITE_SUPABASE_URL`（Project URL）と `VITE_SUPABASE_ANON_KEY`（anon key）を追加（Production・Preview）
2. 「Deployments」から再デプロイする（`VITE_*` はビルド時に埋め込まれるので、設定しただけでは反映されない）
3. 2台の端末で別々のメンバー（子と親など）でログインし、一方の記録・承認がもう一方に自動で反映されることを確認する（spec 7章の受け入れ条件）

### 無料プランの注意

無料プランは **7日間アクセスがないとプロジェクトが一時停止**する。止まるとアプリはログインも読み込みもできなくなる。再開は Supabase の Dashboard でプロジェクトを開き、「Restore project」を押す（データは保持される。復帰まで数分かかる）。毎週家族の誰かが使えば止まらない。

## 仮定と違う判断をした箇所

- 今月画面の「（支払い済み）」は、稼いだ（承認済みの金額がある）全員に payout がある場合のみ付く。誰も稼いでいない月は未払い扱い（spec は単位を明記していない）
- 依頼（お願い）は廃止し、頻度「1回だけ」の家事に一本化した（`docs/architecture.md` の 8章）。廃止前の依頼経由のログ（`chore_id` なし）は履歴に残し、回数には数えず金額のみ計上する
- Supabase モードの「今日」の差し替え（`app.today`）は postgres 接続でのみ効く。クライアント（authenticated / anon）からは無視される（テスト・seed 用）
- anon（未ログイン）の select は 0 件ではなく permission denied（spec より厳しい）
- `members.user_id` の書き込みは service_role（Edge Function）と postgres（SQL Editor・migration）だけ。親でも client からは紐づけ・変更できない
- 子の記録は、自動承認の世帯でも trigger が `reviewed_by`・金額を必ず上書きする。client が送った status・金額は信用しない
- 最後の有効な親を子にする・無効化する・削除することは DB でも拒否する（DB のエラーは汎用の forbidden。UI のメッセージは domain の事前判定で出す）
- 承認・支払いは RPC（`approve_logs`・`mark_paid`）経由。`mark_paid` は対象行をロックしてから合計する
- `monthOf` は月を月初日の `'YYYY-MM-01'` で返す（spec の `month` = 月初日に合わせた）
- 設定画面の管理タブへの誘導は文言のみで、ボタンやリンクはない。文言は「家事・金額」だが、実際のセグメント名は「家事と金額」
