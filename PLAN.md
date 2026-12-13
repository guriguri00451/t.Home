# PLAN：デモモード MVP

対象：spec の全画面を、環境変数なし（LocalRepository）で動かすところまで。Supabase 側は対象外。
統合用ブランチ：`orch/kaji-demo`（main の初回コミットから作る）

全タスク共通の完成の条件：`npm test && npm run build` が通ること（各タスクの条件に加えて）。
UI の動作確認は Vitest + Testing Library（jsdom）で書く。見た目は指示役が内蔵ブラウザで確認する。

## 依存関係

```
T-001 → T-002 → T-003, T-004, T-005, T-006（並列）→ T-007 → T-008 → T-009〜T-014（並列、最大3）
                                                                T-010 → T-011
T-001 → T-015
全部 → T-016
```

---

### T-001 プロジェクト雛形
- 種類：logic
- やること：Vite + React + TS、Tailwind CSS v4（`@tailwindcss/vite`）、vite-plugin-pwa（アイコンなしの manifest まで。アプリ名は `src/config.ts` の1箇所で定義）、Vitest + Testing Library（jsdom）。scripts は `dev` / `build`（`tsc -b && vite build`）/ `test`（`vitest run`）。`src/` に architecture.md のディレクトリを空で作る
- 触ってよいファイル：リポジトリ直下の設定ファイル類、`package.json`、lockfile、`index.html`、`src/**`、`public/**`
- 完成の条件：`npm test`（サンプルテスト1本）と `npm run build` が通る
- 依存：なし
- 状態：pending

### T-002 ドメインの型と JST 日付
- 種類：logic
- やること：`src/domain/types.ts` に spec 3章の全テーブルの型（Household / Member / Chore / Request / Log / Payout と各 status の union）。`src/lib/jst.ts` に `toJstDateString(date)`・`monthOf(dateString)`・`isWithinBackfillRange(logDate, today)`（今日〜7日前のみ true、未来は false）
- 触ってよいファイル：`src/domain/types.ts`、`src/lib/jst.ts`、それぞれのテスト
- 完成の条件：`npm test -- jst` が通る。JST 0:00 境界（UTC 14:59 / 15:00）、7日前／8日前、未来日のテストを含む
- 依存：T-001
- 状態：pending

### T-003 記録ルール（domain/logRules）
- 種類：logic
- やること：記録の insert 前検証と正規化を純粋関数で。(1) 重複判定（同日同家事で rejected 以外があれば既存 log を返す。依頼は request_id で1件）、(2) 個人の家事は持ち主のみ、(3) 金額は chores / requests の値で上書き、(4) status 決定（親→approved＋reviewed_by=本人、子→require_approval で pending/approved）、(5) 記録日の範囲、(6) 支払い済みロック（同メンバー・同月の payout があれば拒否）。spec 3章「triggerで保証すること」を正とする
- 触ってよいファイル：`src/domain/logRules.ts` とテスト
- 完成の条件：`npm test -- logRules` が通る。spec 6章「テスト」の重複判定・権限（ロジック層）・支払いの項目を網羅
- 依存：T-002
- 状態：pending

### T-004 依頼の状態遷移（domain/requests）
- 種類：logic
- やること：report / cancelReport / review（承認・差し戻し）/ cancelApprovedLog（履歴からの取り消し→cancelled）/ withdraw（親の取り下げ）。各関数は「更新後の request と log」を返す（1操作＝両テーブルの更新を1つにまとめる設計のため）。指名外の子の報告は拒否
- 触ってよいファイル：`src/domain/requests.ts` とテスト
- 完成の条件：`npm test -- requests` が通る。spec 6章「依頼」の項目を網羅
- 依存：T-002
- 状態：pending

### T-005 集計とサマリー（domain/summary）
- 種類：logic
- やること：月×メンバーの集計（承認済み合計・家族家事回数・自分の家事回数・確認待ち額）、ランキング、家全体合計、月末サマリーテキスト（spec 4.2 の例と一致、支払い済みなら末尾に「（支払い済み）」）、支払い前の pending 有無判定
- 触ってよいファイル：`src/domain/summary.ts` とテスト
- 完成の条件：`npm test -- summary` が通る。pending / rejected が合計に入らないテスト、spec の例文と完全一致するテストを含む
- 依存：T-002
- 状態：pending

### T-006 メンバー・家事の編集ルール（domain/memberRules）
- 種類：logic
- やること：最後の親の保護（子への変更・無効化を拒否）、子が変えてよい列の制限（members は color/emoji、chores は自分の家事の name/icon/is_active/sort_order）、子が追加する家事の金額は20円固定、金額変更は親のみ
- 触ってよいファイル：`src/domain/memberRules.ts` とテスト
- 完成の条件：`npm test -- memberRules` が通る
- 依存：T-002
- 状態：pending

### T-007 Repository と LocalRepository
- 種類：logic
- やること：`Repository` interface（取得・記録・取り消し・依頼操作・承認/却下/まとめて承認・支払い/取り消し・家事とメンバーの編集・`subscribe()`）。LocalRepository は localStorage に保存し、全ルールを T-003〜T-006 の関数経由で強制。重複は既存 log 付きの `DuplicateLogError` を投げる。初回起動時に spec の初期データ（3人・家族家事3つ・個人の家事3つ）を投入。「操作するメンバー」を引数で受け取る（デモの切替に対応）。`src/repository/index.ts` で環境変数がなければ Local を返す
- 触ってよいファイル：`src/repository/**` とテスト
- 完成の条件：`npm test -- repository` が通る。子が approved で記録できない・支払い済みのメンバー月が変更できない・重複で既存 log が返る、のテストを含む
- 依存：T-003, T-004, T-005, T-006
- 状態：pending

### T-008 アプリの骨組み（シェル）
- 種類：ui
- やること：Repository の Context と hooks（データ取得＋`subscribe` で再取得）、デモのメンバー切替（画面上部）、「デモモード」表示、ロール別タブ（子：今日/今月/履歴/設定、親：管理/今日/今月/履歴/設定）と起動画面（親は承認待ち0件なら今日）、親タブの承認待ちバッジ、ロール別テーマ変数。各タブの中身は `src/features/<画面>/index.tsx` のプレースホルダーにして、後続タスクがそのフォルダだけ触れば済むようにする
- 触ってよいファイル：`src/App.tsx`、`src/main.tsx`、`src/auth/**`、`src/components/**`、`src/hooks/**`、`src/features/*/index.tsx`（プレースホルダーの作成のみ）、`src/index.css`
- 完成の条件：`npm test -- shell` が通る（子に切り替えると管理タブが消える、親の起動画面の分岐、バッジ件数）
- 見た目の条件：`/` を 375px と 1280px で、親と子それぞれ
- 依存：T-007
- 状態：pending

### T-009 今日画面
- 種類：ui
- やること：spec 4.1 全部（今月合計とプログレスバー、確認待ち額、家族家事カード、自分の家事カード、1タップ記録、取り消し、重複時の「○○がやったよ」、お願いセクションと「やった！」、承認/却下の表示、コンプリート表示、子と親の演出の差）
- 触ってよいファイル：`src/features/today/**`
- 完成の条件：`npm test -- today` が通る（1タップで記録、重複時のメッセージ、子は確認待ち表示、親は +50円 表示、お願いの報告）
- 見た目の条件：`/` の今日タブを 375px で、子と親それぞれ
- 依存：T-008
- 状態：pending

### T-010 管理画面：承認待ち・お願い
- 種類：ui
- やること：spec 4.5 の 1・2。セグメント切替の枠もここで作る（3・4 は T-011 用のプレースホルダー）。PC 幅で2カラム
- 触ってよいファイル：`src/features/admin/**`
- 完成の条件：`npm test -- admin` が通る（承認・却下・まとめて承認の確認ダイアログに件数と合計、依頼の作成・取り下げ・複製）
- 見た目の条件：管理タブを 375px と 1280px で
- 依存：T-008
- 状態：pending

### T-011 管理画面：支払い・家事と金額
- 種類：ui
- やること：spec 4.5 の 3・4。確認待ちが残る月は3択ダイアログ（まとめて承認して支払い / 却下して支払い / キャンセル）
- 触ってよいファイル：`src/features/admin/**`（T-010 のセグメント枠は変えない）
- 完成の条件：`npm test -- admin` が通る（支払い済み→取り消し、3択の各分岐、金額変更が過去の記録に影響しない）
- 見た目の条件：管理タブの支払い・家事を 375px と 1280px で
- 依存：T-010
- 状態：pending

### T-012 今月画面
- 種類：ui
- やること：spec 4.2 全部（月切替、メンバー別カード、支払いバッジ、ランキング、家全体合計、サマリーのコピー）
- 触ってよいファイル：`src/features/month/**`
- 完成の条件：`npm test -- month` が通る（承認済みのみ集計、コピー内容が summary の出力と一致）
- 見た目の条件：今月タブを 375px で、子と親それぞれ
- 依存：T-008
- 状態：pending

### T-013 履歴画面
- 種類：ui
- やること：spec 4.3 全部（日付グループ、ステータス表示、後付け記録：子は自分のみ・親はやった人を選べる、子の取り消し、親の取り消し＋理由、支払い済み月は変更不可の理由表示）
- 触ってよいファイル：`src/features/history/**`
- 完成の条件：`npm test -- history` が通る（8日前は選べない、子はやった人を選べない、支払い済み月は取り消しボタンが無効）
- 見た目の条件：履歴タブを 375px で、子と親それぞれ
- 依存：T-008
- 状態：pending

### T-014 設定画面
- 種類：ui
- やること：spec 4.4。子：色・絵文字、自分の家事の追加・編集・無効化（金額は読み取り専用）、PWA 案内。親：メンバーの編集・追加、承認制 ON/OFF、家事管理への誘導。デモモードではログアウトとアカウント発行は「Supabase モードでのみ利用できます」と表示して無効
- 触ってよいファイル：`src/features/settings/**`
- 完成の条件：`npm test -- settings` が通る（最後の親を子にできない、子は金額を編集できない）
- 見た目の条件：設定タブを 375px で、子と親それぞれ
- 依存：T-008
- 状態：pending

### T-015 PWA 仕上げ
- 種類：logic
- やること：192 / 512 / maskable の PNG アイコン（コインと家のシンプルなモチーフ。外部サービスや新しい画像系パッケージを使わず、SVG を元に node の標準機能で生成するスクリプトを `scripts/` に置く）、manifest（standalone・テーマカラー）、アプリシェルのキャッシュ
- 触ってよいファイル：`public/**`、`scripts/**`、`vite.config.ts` の PWA 設定部分
- 完成の条件：`npm run build` の出力に `manifest.webmanifest` と `sw.js` があり、manifest のアイコン3つのファイルが `dist/` に存在する（確認スクリプトを `npm test` に含める）
- 依存：T-001
- 状態：pending

### T-016 README（デモモード分）
- 種類：logic
- やること：spec の「READMEに書くこと」のうち、起動方法・デモモードの説明・ロールと権限の表・承認制・支払いロック・Vercel へのデプロイ。Supabase の手順は「次フェーズで追記」と1行だけ。仮定と違う判断をした箇所の一覧
- 触ってよいファイル：`README.md`
- 完成の条件：`npm test && npm run build` が通る（内容は指示役が spec と突き合わせて確認）
- 依存：T-009〜T-015
- 状態：pending

---

# 第2弾：担当制への変更（2026-12-13、人間の指示）

## 変更の内容
「自分の家事」という名前の家事・個人の家事という種類は無くす。家事ごとに**担当者（任意）**がいる形にする。

- 担当者がやる → 通常価格（初期値20円）。担当者以外がやる → 特別価格（初期値50円）
- 担当者なしの家事（洗濯・食器洗い・掃除）は今のまま：誰がやっても定額（50円）
- 重複は今まで通り「家事ごとに1日1回、誰か1人」。担当でない人が先にやったら、担当の人はその日は記録できず「○○がやったよ」と出る
- 金額は家事ごとに2つ持つ（担当者がやる額／他の人がやる額）。変更は親のみ、過去の記録には影響しない
- 子は自分が担当の家事を追加・編集（名前・絵文字・お休み）できる。金額は親のみ（追加時は20円／50円の初期値）
- 「自分の家事」は画面のセクション名として残す（担当が自分の家事）。「今月」の「自分の家事○回」は**自分が担当の家事をやった回数**、「家族家事○回」はそれ以外（担当なし＋他の人の担当）。サマリーの文面は変えない
- 他のメンバーの担当の家事も今日画面に表示する（「○○の担当・特別価格」と分かる表示）。今まで「個人の家事は持ち主のみ記録可」だった制限はなくなる

## 仮定（承認時に違えば教えてほしい）
- データの持ち方：`chores.owner_member_id` を「担当者」として流用し、`special_amount_yen`（担当者以外がやる額）を追加。担当なしの家事は `amount_yen` のみ使う
- デモの初期データ：担当なし3つ（洗濯・食器洗い・掃除、各50円）に加え、メンバーごとに担当つきの例を1つずつ（メンバー1＝部屋の掃除🧹、メンバー2＝食器の片付け🍽️、メンバー3＝お風呂掃除🛁。各20円／特別50円）。名前は仮で、設定画面から変えられる
- デモの保存データの形が変わるので、localStorage のキーを `v2` にする（旧データは読まず、初期データから始まる）

## タスク（依存：T-017 は独立、T-018 → T-019 → T-020・T-021・T-022 → T-023）

### T-017 spec・architecture の更新
- 種類：logic
- やること：docs の spec（3章 chores・trigger、4.1、4.2、4.4、4.5、6章テスト、7章受け入れ条件）と architecture.md の、個人の家事／自分の家事の記述を担当制に書き換える。変更内容は上の「変更の内容」を正とする
- 触ってよいファイル：`docs/**`
- 完成の条件：`grep -n "個人の家事\|owner_member_id" docs/*.md` の残りが、担当者の意味で書かれているか、意図して残したものだけ（報告に一覧を書く）。`npm test && npm run build` が通る
- 依存：なし

### T-018 ドメイン（型・記録ルール・編集ルール・集計）
- 種類：logic
- やること：`Chore` に `special_amount_yen` を追加（担当者ありのときのみ）。`logRules`：金額の決定（記録者＝担当者なら amount、違えば special、担当なしは amount）、「個人の家事は持ち主のみ」の制限を削除。`memberRules`：子が追加できるのは自分が担当の家事のみ（金額は初期値固定）、編集できるのは自分が担当の家事の name/icon/is_active/sort_order、金額（2つとも）変更は親のみ。`summary`：自分が担当の家事の回数＝自分の家事、それ以外＝家族家事（依頼経由は今まで通り回数に数えない）
- 触ってよいファイル：`src/domain/**`（テスト含む）
- 完成の条件：`npm test -- domain`（logRules / memberRules / summary のテスト更新・追加）と `npm test && npm run build` が通る。「担当者がやると amount、他人がやると special、担当なしは amount」「他人の担当の家事を記録できる」「1日1回は担当に関係なく1件」のテストを含む
- 依存：なし（T-017 と並列可）

### T-019 Repository と初期データ
- 種類：logic
- やること：LocalRepository・seed・interface を新ドメインに合わせる（家事の追加・編集で special 金額と担当者、金額変更は親のみ、保存キーを v2 に）。初期データは上の仮定どおり。「自分の家事」という名前の家事は作らない
- 触ってよいファイル：`src/repository/**`
- 完成の条件：`npm test -- repository` が通る（他人の担当の家事を特別価格で記録できる／担当が先にやった日は他人が記録できず既存 log が返る／子が自分の担当の家事を追加できる・金額は変えられない）、`npm test && npm run build`
- 依存：T-018

### T-020 今日画面
- 種類：ui
- やること：「自分の家事」（担当が自分、通常価格）、「家族の家事」（担当なし＋他の人の担当。他の人の担当には「○○の担当・特別価格」と表示）の2セクション。重複時の表示は今まで通り
- 触ってよいファイル：`src/features/today/**`
- 完成の条件：`npm test -- today`（他人の担当を特別価格で記録、担当が先にやった日の「○○がやったよ」、自分の担当は通常価格）、`npm test && npm run build`
- 見た目の条件：今日タブを 375px で、子と親
- 依存：T-019

### T-021 管理画面：家事と金額
- 種類：ui
- やること：`ChoresSection.tsx` を、担当者（なし／各メンバー）と2つの金額（担当者がやる額・特別価格）を編集できる形に。一覧は「担当なし」「メンバーごとの担当」でまとめて表示
- 触ってよいファイル：`src/features/admin/ChoresSection.tsx`、`src/features/admin/` の新規ファイル・テスト（他の既存ファイルは変えない）
- 完成の条件：`npm test -- admin`（担当者の設定、2つの金額の変更、金額変更が過去の記録に影響しない）、`npm test && npm run build`
- 見た目の条件：管理タブの家事と金額を 375px と 1280px で
- 依存：T-019

### T-022 設定画面
- 種類：ui
- やること：子の「自分の家事」セクションを「自分が担当の家事」の追加・編集・お休みにする（金額は2つとも読み取り専用）。管理タブへの誘導の文言を実際のセグメント名「家事と金額」に直す
- 触ってよいファイル：`src/features/settings/**`
- 完成の条件：`npm test -- settings`、`npm test && npm run build`
- 見た目の条件：設定タブを 375px で、子と親
- 依存：T-019

### T-023 README 更新
- 種類：logic
- やること：権限表・仮定の一覧・デモ初期データの説明を担当制に合わせる。localStorage キーの更新、旧データは引き継がれない旨も書く
- 触ってよいファイル：`README.md`
- 完成の条件：書かれたコマンド・キー・権限が実装と一致（指示役が突き合わせる）、`npm test && npm run build`
- 依存：T-017〜T-022
