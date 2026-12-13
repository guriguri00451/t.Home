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
デモモード（localStorage）まで。Supabase（migration・RLS・RPC・Edge Function）は別フェーズで、今は `SupabaseRepository` を作らない。

## 規約
- ルーターは入れない。タブは状態で切り替える（`vercel.json` 不要のため）
- ビジネスルールは `src/domain/` の純粋関数に置き、画面や Repository に書かない
- 画面は `Repository` interface 経由でだけデータに触る（`src/repository/` の実装を直接 import しない）
- 画面固有のコンポーネントは `src/features/<画面>/` に置く。`src/components/` は複数画面で使うものだけ
