# アーキテクチャ

仕様・データモデル・画面の詳細は [kaji-app-spec-for-claude-code.md](./kaji-app-spec-for-claude-code.md) を正とする。ここでは「どう組み立てるか」の設計判断だけを書く。

## 全体像

```
┌──────────── PWA (React + TS + Vite, 静的配信) ────────────┐
│  Pages(今日/管理/今月/履歴/設定)                          │
│     │ hooks（useLogs など）                              │
│  Domain（純粋関数: 集計・重複判定・承認・支払い判定）      │
│     │                                                     │
│  Repository interface ──┬── LocalRepository (localStorage) │
│                         └── SupabaseRepository             │
└─────────────────────────────────┬─────────────────────────┘
                                  │ 環境変数があるときだけ
                       Supabase (Postgres + Auth + Realtime)
                       RLS / trigger / unique index が最終防衛線
```

## 設計判断

### 1. Repository で DB を隠す
画面は `Repository` しか知らない。`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` の有無で起動時に実装を1つ選ぶ。デモモードを「別アプリ」にせず、同じ画面・同じドメインロジックで動かすための分離。

- LocalRepository も Supabase 側と**同じルール**（重複・金額上書き・支払い済み月ロック・最後の親保護）をドメイン層経由で強制する。これをやらないとデモとの挙動差でバグを見逃す
- 変更通知は `subscribe()` を interface に含める。Local は同一端末内の購読（または no-op）、Supabase は Realtime。通知は「再取得してね」の合図だけにして、ペイロードで状態を組み立てない（DELETE は主キーしか来ない・取りこぼしがある）
- 複数テーブルにまたがる操作（支払い時の確認待ちの一括承認・却下など）は Repository のメソッド1つ＝ Supabase では RPC 1回、にする。クライアントで2回書くと途中失敗で不整合が残る

### 2. ルールの置き場所は二重化する
| 層 | 役割 |
|---|---|
| DB（RLS / trigger / unique index） | 本番の強制力。API 直叩きでも守られる |
| `domain/` の純粋関数 | UI の事前判定・LocalRepository・Vitest。DB と同じ仕様の写し |

DB とドメインでルールが食い違うのが最大のリスク。ルールを変えるときは両方＋テストを同時に更新する。Supabase 側の検証は SQL テスト or README の手動手順で担保する。

### 3. 重複は「弾く」のでなく「見せる」
unique index 違反（`logs_chore_day_unique`。「1回だけ」の家事は日付を問わず1件）を Repository で `DuplicateLogError`（既存 log 付き）に変換し、UI は「今日の洗濯は○○がやったよ」を出して再取得する。エラートースト扱いにしない。

### 4. 起動は認証待ちをしない
仕様は spec の「毎回ログインさせない」を参照。実装上の要点は、ログイン画面へ戻す判定を `onAuthStateChange` の `SIGNED_OUT` だけに寄せること。fetch 失敗や 401 を見て画面側で独自にログアウト扱いしない（ネットワーク失敗＝ログアウト、を防ぐ）。

### 5. ロール別 UI は「構成」と「テーマ」だけ切り替える
コンポーネントは共通。ロールで変えるのは (a) タブ構成・起動画面、(b) テーマ変数（演出の強さ・余白・タップ領域）。親専用ボタンは描画自体しない（権限は DB が持つので、表示制御はあくまで UX）。

### 6. 日付は Asia/Tokyo を1箇所で決める
`log_date` の算出は `toJstDateString()` に集約。端末タイムゾーンに依存させない。`log_date` はクライアント送信値なので、過去7日以内・未来日不可の検査はドメイン層（UI の事前判定）と trigger（`(now() at time zone 'Asia/Tokyo')::date` 基準）の両方で行う。ドメイン層だけだと API 直叩きで任意の日付を入れられる。

### 7. 金額はスナップショット
`logs.amount_yen` は記録時点の値。金額設定（`Household.own_duty_amount_yen` / `other_amount_yen`）の変更は将来分のみに効く。金額は記録時に `amountForLog`（当番表と記録日の曜日）で決める。集計は常に `logs` だけを見て `chores` を参照しない。支払い確定時も `payouts.amount_yen` に確定額を保存する。

### 8. 「お願い（requests）」は家事に一本化した
1回きりの用事・単発の報酬は、家事の頻度「1回だけ（日付指定）」で表す。担当者の指名・引き受け・報告・完了の状態遷移は持たない（誰がやるかは当番表）。
仕様書の requests テーブル・RPC は採用しない。頻度（`Chore.schedule`: daily / weekly / monthly / once）は予定表示用で、金額・記録ルールには影響しない。ただし once だけは「誰かがやったら終わり」として重複判定と今日の画面に効く。

### 9. 書き込みの経路（Supabase）
Repository のメソッドと Supabase での実体の対応。複数テーブルにまたがるものだけ RPC にし、他は RLS / trigger の効く直接の insert / update / delete にする。

| Repository メソッド | Supabase での実体 |
|---|---|
| recordLog | logs への insert（金額・status・日付範囲・重複・支払いロックは trigger） |
| cancelLog | 子：自分の pending を delete（RLS）。親：status を rejected に update |
| approveLog / rejectLog | logs の update（親のみ） |
| approveLogs | RPC `approve_logs(ids uuid[])`（全件成功か全件失敗か） |
| markPaid | RPC `mark_paid(member_id, month, resolution)`（確認待ちの処理→承認済み合計の計算→payout の insert を1トランザクションで） |
| cancelPayout | payouts の delete（親のみ） |
| addMember / updateMember | members の insert / update（列の制限・最後の親の保護は trigger） |
| createChore / updateChore | chores の insert / update（親のみ。schedule の形は check 制約か trigger で検査） |
| setRequireApproval / setAmountSettings | households の update（親のみ） |
| setDuty | duties の upsert / delete（親のみ。割り当てるメンバーは有効な人だけ） |
| アカウント発行・パスワード再設定 | Edge Function（Repository の外） |

### 10. DB エラーの契約
- trigger と RPC は `raise exception '<RepositoryErrorCode>'` で落とす。message は `src/repository/types.ts` の `RepositoryErrorCode` そのもの：`not_found` / `forbidden` / `out_of_range` / `paid_locked` / `invalid_input` / `invalid_status` / `inactive` / `already_paid` / `not_paid` / `pending_logs_remain` / `corrupt_storage`。SupabaseRepository は message を `RepositoryError` の code にそのまま写す
- 重複だけは unique 違反（SQLSTATE 23505）か message `duplicate`。SupabaseRepository が既存の log を取り直して `DuplicateLogError` にする（設計判断 3）
- 「1回だけ」の家事の重複（日付を問わず1件）は unique index で表せないので trigger で検査する。同時記録で両方通らないよう、chores の該当行を `for update` でロックしてから数える

### 11. 権限ヘルパーと世帯の境界
- `my_member_id()` / `is_parent()` は**有効な（is_active）メンバーだけ**を返す。親が無効化したアカウントは、JWT が切れる前でも権限を失う
- 世帯をまたぐ参照（別世帯の chore を指す log など）は、複合 FK（`(household_id, id)`）で DB に弾かせる。trigger で毎回チェックしない

### 12. getSnapshot は全テーブル丸ごと
`getSnapshot` は6テーブルを全件取得する（1世帯・年に数千行程度の想定）。logs が増えて重くなったら期間で絞る（今はやらない）。Realtime は6テーブルすべてを購読し、通知は「再取得してね」の合図としてだけ使う（設計判断 1）。

## ディレクトリ案（実装時の目安）

```
src/
  domain/        # 純粋関数。React・DB 非依存。Vitest の主対象
  repository/    # interface / LocalRepository / index（選択）
    supabase/    # SupabaseRepository（読み取り・購読・エラー変換・書き込み）
  auth/          # セッション、ログイン、デモのメンバー切替
  features/      # today / admin / month / history / settings
  components/    # 共通 UI、テーマ
  lib/           # jst 日付 など
supabase/migrations/   # テーブル・index・trigger・RLS・RPC・Realtime publication
supabase/tests/        # pgTAP（supabase test db）。RLS・trigger・RPC の許可と拒否
supabase/functions/    # アカウント発行・パスワード再設定（service_role を使うのはここだけ）
```

## 変更時のチェックポイント
- ルール追加 → `domain/` ＋ trigger/RLS ＋ LocalRepository ＋ テスト の4点セット
- 新テーブル → `household_id`、RLS 有効化、anon 拒否を必ず付ける
- Realtime 対象を増やすなら publication への追加も migration に含める

## デプロイ
Vercel + GitHub 連携。main への push で本番、PR ごとにプレビュー URL が自動で出る。Vite は自動検出される。MVP はタブを URL に載せない（ルーターなし、`/` だけ）ので `vercel.json` は不要。タブを URL 化した時点で、リロード時の 404 を防ぐ rewrites（全パス → `/index.html`）を入れる。ルート直下配信なので PWA の `scope` / `start_url` は `/` のままでよい。Supabase の環境変数は Vercel の画面で設定する（未設定ならデモモード）。
