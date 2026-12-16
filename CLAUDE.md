# 家事報酬アプリ（家事バンク）

仕様は [docs/kaji-app-spec-for-claude-code.md](docs/kaji-app-spec-for-claude-code.md)、設計判断は [docs/architecture.md](docs/architecture.md) を正とする。

## セットアップ
```
npm install
```

## 確認コマンド
- テスト：`npm test`（Vitest、watch しない）
- 型チェック＋ビルド：`npm run build`
- 開発サーバ：`npm run dev`

コミット前に `npm test && npm run build` を通す。

## 現在のスコープ
Supabase フェーズ（PLAN.md の「第3弾」）。環境変数（`VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`）があれば Supabase モード、なければ今のデモ（localStorage）で動く。デモは残し、データは Supabase に移さない。
- DB は `supabase/`（migration・pgTAP・Edge Function）。ローカルの Docker で `supabase start` / `db reset` / `test db` だけ使う。**migration を本番（リモート）に適用しない**（`supabase link` / `db push` もしない。人間がやる）
- DB 系の確認：`supabase db reset && supabase test db`
- DB のルールは `src/domain/` と同じ結果にする。変えるときは両方とテストを同時に更新する
- 書き込みの経路・DB エラーの契約は [docs/architecture.md](docs/architecture.md) を正とする

## 規約
- ルーターは入れない。タブは状態で切り替える（`vercel.json` 不要のため）
- ビジネスルールは `src/domain/` の純粋関数に置き、画面や Repository に書かない
- 画面は `Repository` interface 経由でだけデータに触る（`src/repository/` の実装を直接 import しない）
- 画面固有のコンポーネントは `src/features/<画面>/` に置く。`src/components/` は複数画面で使うものだけ
