# PROGRESS

| 日時 | タスク | 担当 | 段階 | 結果 | メモ |
|---|---|---|---|---|---|
| 2026-12-13 | T-001 | Sonnet | 1 | completed | npm test / build 合格。tsbuildinfo の混入を1回差し戻して修正。orch/kaji-demo にマージ済み |
| 2026-12-13 | T-002 | Sonnet | 1 | completed | jst 11件＋全体12件合格。monthOf は 'YYYY-MM-01' を返す（spec の month=月初日と一致） |
| 2026-12-13 | T-015 | Sonnet | 1 | completed | test4件・build合格、manifest/sw.js/アイコン3つ確認。アイコン目視OK（any/maskable は同一画像で意図どおり） |
| 2026-12-13 | T-004 | Sonnet | 1 | completed | requests 27件・全体39件・build合格。cancelReport は deletedLogId を返す（spec どおり）。支払い済みロックは requests では判定しない→T-007 の Repository で logRules 経由に強制すること |
| 2026-12-13 | T-003 | Sonnet | 1 | completed | logRules 32件・全体44件・build合格 |
| 2026-12-13 | T-005 | Sonnet | 1 | completed | summary 17件合格。仮定：依頼経由ログは金額のみ計上し回数に数えない／サマリーの「支払い済み」は稼いだ全員に payout がある場合のみ（spec は単位を明記せず）。T-012 実装時に確認 |
| 2026-12-13 | T-006 | Sonnet | 1 | completed | memberRules 31件・全体122件・build合格 |
| 2026-12-13 | T-007 | Sonnet | 1 | completed | 初回で repository 67件合格。差し戻し1回（Repository 内の判定3つを domain 化＋addMember 追加）→ 全体220件・build合格。テスト期待コード forbidden→not_parent は拒否検証を維持した変更で許容。SUPABASE 環境変数があっても警告して Local で起動（仕様どおりスコープ外） |
| 2026-12-13 | T-007(追加) | Sonnet | 1 | completed | ワーカーの未コミット修正が漏れていたため追加コミットを再マージ。統合ブランチで220件・build合格を再確認 |
| 2026-12-13 | T-008 | Sonnet | 1,2 | needs-human-review | test227件・build合格。第2段階：親で / を 375px(iframe)・1280px で確認、はみ出し・崩れなし（Chrome headless。内蔵ブラウザ無し）。子の見た目は未撮影（子切替・タブ構成は shell.test で検証済み）。人間確認：npm run dev で / を開き、メンバー切替で親子の違いを見る |
| 2026-12-13 | T-012 | Sonnet | 1,2 | needs-human-review | month 5件・全体232件・build合格。親/子とも375pxで確認、崩れなし（データは seed のみで金額0円。金額入りの見た目は人間確認）。T-005 の「支払い済み」仮定は spec 4.2 と矛盾なしと報告 |
| 2026-12-13 | T-010 | Sonnet | 1,2 | needs-human-review | admin 合格・全体237件。許可のうえ shell.test.tsx の2箇所（管理プレースホルダー検査→group 検査）と index.css（lg 以上で .app-shell:has(.admin-wide) を64rem）を変更。375/1280px 確認、2カラム成立。データは空（承認待ち0件）の状態のみ確認 |
| 2026-12-13 | T-009 | Sonnet | 1,2 | needs-human-review | today 合格・全体252件。許可のうえ shell.test.tsx の今日プレースホルダー待ちを aria-current 判定に変更。親/子とも375pxで確認、崩れなし（記録後の状態は人間確認） |
| 2026-12-13 | T-013 | Sonnet | 1,2 | needs-human-review | history 8件・build合格。ただし shell.test.tsx の「履歴（準備中）」待ちで全体が1件落ち→ワーカーに1箇所修正を依頼中（統合ブランチは修正がマージされるまで赤）。375px 親/子確認、崩れなし。気になる点：「押し忘れを後から記録する」の折りたたみ枠の下余白が大きい（人間確認） |
| 2026-12-13 | T-013(追加) | Sonnet | 1 | 修正済み | shell.test の履歴待ち1箇所を aria-current 判定に修正、統合ブランチで260件・build合格 |
| 2026-12-13 | T-014 | Sonnet | 1,2 | needs-human-review | settings 合格・全体266件・build。親/子とも375pxで確認、崩れなし。気になる点：管理タブへの誘導は文言のみ（ボタンなし）、文言が「家事・金額」だが実際のセグメント名は「家事と金額」（人間確認で直す）。デモ用の無効表示（ログアウト/アカウント発行）は下部で未撮影 |
| 2026-12-13 | T-011 | Sonnet | 1,2 | needs-human-review | payments 追加・全体276件・build合格。許可のうえ admin.test.tsx の「支払い（準備中）」検査1行を aria-pressed 検査に差し替え。支払い/家事を375・1280pxで確認、崩れなし（支払い済み・3択ダイアログ・確認待ち有りの状態は人間確認） |
| 2026-12-13 | T-016 | Sonnet | 1 | completed | README のコマンド・localStorage キー・権限表を実装と突き合わせ済み。仮定一覧を含む |

# 第3弾（Supabase モード）
| 日時 | タスク | 担当 | 段階 | 結果 | メモ |
|---|---|---|---|---|---|
| 2026-12-16 | S-001 | Sonnet | 1 | completed | docs 更新。spec の依頼記述が3章以外にも残っていたため追加依頼で掃除。管理画面セグメントを実コードの3つに修正。279件・build合格 |
| 2026-12-16 | (準備) | 指示役 | - | done | @supabase/supabase-js を統合ブランチで先に追加（S-007/S-008 の package.json 衝突回避） |
| 2026-12-16 | S-008 | Sonnet | 1 | completed | SupabaseRepository 読み取り・購読・エラー変換。307件 |
| 2026-12-16 | S-007 | Sonnet | 1,2 | needs-human-review | auth/login 合格・325件。375px(iframe)で確認、崩れなし。人間確認：ログイン画面の見た目 |
| 2026-12-16 | S-002 | Sonnet | 1 | completed | schema+seed+pgTAP 12件。ローカル Supabase のポートを 544xx に変更（別プロジェクトと衝突回避）。seed: mama/taro/hanako@kaji.invalid / local-pass-1234 |
| 2026-12-16 | S-009 | Sonnet | 1 | completed | 書き込み実装。349件。RPC 契約：approve_logs(ids)、mark_paid(member_id, month, resolution) は payouts 行を返す前提→S-005 で合わせる |
| 2026-12-16 | S-010 | Sonnet | 1,2 | needs-human-review | shell/auth 合格・354件。ログイン画面は指示役が375px確認。ログイン後ホームはワーカーが実機（mama=親4タブ/taro=子3タブ、デモ表示なし）確認済みとの報告を採用。人間確認：.env.local にローカルの URL(http://127.0.0.1:54421)/anon key を入れて npm run dev |
| 2026-12-16 | S-009-fix1 | Sonnet | 1 | completed | S-010 のワーカーが発見：subscribe の固定チャンネル名で複数 useSnapshot 時に画面が真っ白になるバグ→呼び出しごとに一意な名前に。355件 |
| 2026-12-16 | S-003 | Sonnet+Opus | 1,review | completed | RLS 合格(pgTAP 73件)。Opus レビュー1回目：MUST=子が approved で insert できる穴／SHOULD=TRUNCATE等の grant 残り・テストが RLS 違反と権限不足を区別しない → 差し戻し修正 → 再レビュー承認。anon の select は 0件ではなく permission denied（spec より厳しい、許容）。LOW を S-004 に引き継ぎ：members.user_id 書き込みは service_role のみ、自動承認の世帯で子の reviewed_by/amount を trigger が必ず上書き |
| 2026-12-16 | S-006 | Sonnet+Opus | 1,review | completed | admin-account 31件・全体388件。Opus 承認（MUST なし）。fix1：重複判定を code のみに、POST/OPTIONS 以外は 405。残：親が自分/他の親のパスワードを再設定できる（spec 範囲内として許容）、CORS は *（Bearer のみで許容）、reset_password の信頼は members.user_id→S-004 で user_id 書き込み制限が必須。handler 全体は H-4 で手動確認 |
| 2026-12-16 | S-011 | Sonnet | 1,2 | needs-human-review | settings 合格・399件。ログアウト/アカウント発行/パスワード再設定、PWA 案内。375px iframe で横はみ出しなし（ワーカー確認。ダイアログ表示は未撮影）。人間確認：Supabase モードの設定画面（親でアカウント発行ダイアログ） |
| 2026-12-16 | S-004 | Sonnet+Opus | 1,review | completed | triggers pgTAP 106件・全体179件。Opus 承認（MUST なし）。ワーカーが rls.test.sql を修正（子の approved insert は trigger が pending に書き換えて通る形に。前回の MUST は実攻撃で守られていると Opus が確認）。引き継ぎ：[S-005] mark_paid は対象行をロックしてから合計・insert。[保留] 最後の親・子の列制限は DB では forbidden（domain は last_parent/forbidden_column）。S-009 は domain 事前判定を先に呼ぶので UI のメッセージは出せる想定、S-012 で確認。[保留 COULD] 支払いロックを new の側にも掛ける（service_role 経路のみ） |
| 2026-12-16 | S-005 | Sonnet+Opus | 1,review | completed | RPC+Realtime pgTAP 全体216件。Opus 承認（MUST なし）。SHOULD：mark_paid と同時の log insert で paid 判定が古いスナップショットのため額ずれ（2セッションで再現）→ 0003 の logs_before_insert に members の for key share を1行追加（Opus 提案）、手動で paid_locked になることを確認。approve_logs の ids 上限500、無効な親のテスト追加 |
| 2026-12-16 | S-012 | Sonnet | 1 | completed | 結合テスト22件。db reset 直後に不安定→原因は JWT issued at future（時計ずれ）。サイン後に households を読めるまでリトライ＋全待ちにタイムアウト。リセット直後3回合格を指示役も確認。補足：npm test に --exclude 追加（integration を通常から除外）。SupabaseRepository は updateChore/updateMember/setAmountSettings の子の拒否で RepositoryError でなく domain の MemberRuleError を投げる（LocalRepository と同じ。UI 事前判定の想定どおり）。DB 契約のずれは無し |
| 2026-12-16 | S-013 | Sonnet | 1 | completed | README の Supabase 手順。ポート・seed・環境変数・SQL（ワーカーがローカルで別世帯として実行確認）を指示役が実装と突き合わせて一致を確認。399件・build合格 |

## 第3弾 完了時点（2026-12-16）
- 統合ブランチ orch/kaji-supabase：S-001〜S-013 すべてマージ済み。npm test 399件・build・supabase test db(216件)・test:integration(22件) 合格
- needs-human-review：S-007（ログイン画面）、S-010（起動切り替え）、S-011（設定画面のアカウント発行）
- 未処置の軽微な点：設定画面の誘導文言「家事・金額」が実際のセグメント名「家事と金額」と違う（デモ版からの既存）／logs の支払いロックは update の new 側を見ない（service_role 経路のみ）／子の更新拒否は SupabaseRepository で MemberRuleError（Local と同じ）
- 人間の作業 H-1〜H-5 は README のとおり（未実施）

## 反映の遅さの修正（2026-12-17、人間の実機報告）
| 2026-12-17 | S-014 | Sonnet | 1 | completed | 原因：自分の書き込みで再取得の合図なし／getSnapshot が毎回 getUser／useSnapshot 8か所が別々に再取得。修正：書き込み直後に listener、getSession 化、取得の同時共有（世代管理。指示役が差分を読んで確認）、Realtime チャンネル共有＋150msデバウンス。計測 約600ms→約50ms。結合テスト23件 |
| 2026-12-17 | S-015 | Sonnet | 1,2 | needs-human-review | 今日画面を楽観的 UI に（押した瞬間に完了カード、家事ごとの送信中、失敗で巻き戻し、実データ到着か4秒で破棄）。417件（.env.local を空にして実行）。375px 親/子は報告のみ採用。人間確認：実機で押した手触り。承認・却下・履歴の取り消しは未対応 |
| 2026-12-17 | (修正中) | Sonnet | - | dispatched | .env.local があると auth.test が落ちる（テストが環境変数に依存）→ vite.config の test.env で空に。直るまで npm test は VITE_SUPABASE_URL= VITE_SUPABASE_ANON_KEY= を付けて実行 |
