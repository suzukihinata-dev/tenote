# 完了済みタスク

- [x] R1-071 再読み込みの後もアカウント設定にユーザー名を出す @suzukihinata-dev ([#160](https://github.com/suzukihinata-dev/tenote/issues/160))
  - マージ後の点検の R-2。`/auth/session` の応答に、ログイン中の本人のユーザー名を含めるようにした（`tenote_credentials` の `id_text` で引き、データベースの構造は変えない。引けないときや障害ではログイン状態だけを返す）。画面は再読み込みの後も「ログイン中のユーザー名：…」を出し、アカウント削除の本人確認でユーザー名の入力を求めない。ユーザー名を返さないサーバーでは従来どおり「ログイン中です」とユーザー名の入力欄を出す。単体試験と、本番と同じ設定の E2E を更新した。実際の Neon のデータベースでの確認は、本番への反映後に行う。

- [x] R1-070 仕様書の古い記述と文言・日時の書式をそろえる @suzukihinata-dev ([#155](https://github.com/suzukihinata-dev/tenote/issues/155))
  - マージ後の点検で見つかった、デザイン修正より前からの食い違いを直した。`docs/INTERFACES.md` の「HTTP API やサーバーは存在しない」「保存先は IndexedDB」を、本番（HTTP API 版・Neon）とローカル版・Neon Auth 版（IndexedDB）の実際の構成に書き直した。`docs/SHARING-DESIGN-DRAFT.md` の「現在の実装と不足」を現状に合わせ、「公開リンク」を「共有リンク」にした。進行中の文を「〜しています…」にそろえ、状態の文に句点を付け、公開設定の「非公開です。」を「下書きです（公開していません）。」に、既定の著者名を「tenote ユーザー」にした（サーバー・模擬 API・画面の案内）。削除した記事の復元期限と共有の一覧の日時を、ブラウザーの言語設定によらない `formatTimestamp` にした。単体試験（`tests/ui-copy.test.ts`）とブラウザー試験（`tests/browser/copy-format-production.e2e.mjs`、英語の言語設定）を加えた。

- [x] R1-069 入力欄の枠・見出し・ランドマーク・余白のアクセシビリティを直す @suzukihinata-dev ([#154](https://github.com/suzukihinata-dev/tenote/issues/154))
  - マージ後の点検で見つかった、デザイン修正より前からの欠点を直した。入力欄・選択欄・テキストエリアの枠を `#aabdb0`（約 1.8:1）から `#768c7f`（白に 3.6:1、背景に 3.2:1）にした。本文の Markdown の見出しをタイトル（h2）の下の h3 から始め、見た目の大きさは保った。ヘッダーを `main` の外に出して banner のランドマークにした（共有ページも同じ）。本文欄に内側の余白（`--editor-padding`）を付け、色の重ね表示も同じ余白にして文字の位置をそろえた。直す前に落ち、直した後に通るブラウザー試験（`tests/browser/visual-a11y-production.e2e.mjs`）を加えた。OS の実際の日本語入力（`npm run verify:ime`）での変換中の文字の位置は未確認。

- [x] R1-068 URL の変化と版ごとの表示の欠点を直す @suzukihinata-dev ([#153](https://github.com/suzukihinata-dev/tenote/issues/153))
  - マージ後の点検で見つかった、デザイン修正より前からの欠点を直した。開いたまま hash だけで `#share=` へ移ったとき、共有ページから戻る・hash の変更で離れたときはページを開き直す。ID のない `#article=` で直前の記事を残さず「見つかりません」を出す。Neon Auth 版でアカウントを作ってログアウトしたとき、作成ではなくログインのフォームを出す。ログインのないローカル版の「保存方法」に、ログインやアカウントがある前提の文を出さない（`LOCAL_STORAGE_EXPLANATION`）。保存の説明の表記を「ブラウザー」にそろえた。直す前に落ち、直した後に通るブラウザー試験（`tests/browser/routing-modes.e2e.mjs`）を加えた。実際の Neon Auth サービスでの確認は未実施。

- [x] R1-067 操作の後のフォーカスと読み上げを直す @suzukihinata-dev ([#152](https://github.com/suzukihinata-dev/tenote/issues/152))
  - マージ後の点検で見つかった、デザイン修正より前からの欠点を直した。ログイン（フォームの操作を送信時に覚えておき、「新規作成」か見出しへ）・ログアウト（ユーザー名の欄へ）・共有リンクの作成（URL の欄へ）・削除した記事の復元と再試行（次の「復元」か見出しへ）・「← フィードへ戻る」と戻る・進む（新しい画面の見出しへ）・プロフィールの保存（保存のボタンへ）の後に、フォーカスが body に落ちないようにした。ログインして別の画面へ移ったときに「ログインしました。」を読み上げ、検索・タグの絞り込みの件数を読み上げ、削除のフォームを開いたら古い「保存しました。」を消す。記事一覧の行内の削除確認は、最初のフォーカスを「キャンセル」にし、質問文を読み上げに結び付け、Esc でキャンセルできるようにした。直す前に落ち、直した後に通るブラウザー試験（`tests/browser/focus-announce-production.e2e.mjs`）を加えた。実際の読み上げソフトでの確認は未実施。

- [x] R1-066 マージ後の点検で見つかった、R1-061〜R1-065 で入った見た目とフォーカスの欠点を直す @suzukihinata-dev（親Issue [#139](https://github.com/suzukihinata-dev/tenote/issues/139)）
  - develop（65af08e）を本番と同じ設定で通しで点検し、今回の PR で入った4件を直した。編集中に Tab で移ったタイトル欄が固定のツールバーの下に隠れる（390px でほぼ全体。`scroll-padding-top` で解消）、強制カラーでヘッダーの現在のページが見分けられない（`Highlight` の枠）、320px で 30 文字の長いタグが記事ページからはみ出す（折り返し）、320px の共有のダイアログの見出しが「共／有」で折り返される（「の共有」を折り返さない）。それぞれ直す前に落ち、直した後に通るブラウザー試験（`tests/browser/layout-focus-fixes.e2e.mjs`）を加えた。点検で見つかったマージ前からの欠点（ログイン後・復元後などにフォーカスが失われる、入力欄の枠のコントラスト、`#share=` への移動など）は別に扱う。OS の実際の日本語入力（`npm run verify:ime`）と実際の読み上げソフトでの確認は未実施。

- [x] R1-065 アカウント・共有・用語・記事ページを整える @suzukihinata-dev ([#144](https://github.com/suzukihinata-dev/tenote/issues/144))
  - ボタンを主・副・危険のクラス（`.button--primary`・`.button--secondary`・`.button--danger`）で区別した。未ログインで「記事を書く」を押したときに理由・アプリの説明・色付きの例文を出し、HTTP API 版はアカウント作成後にそのままログインする（API と認証の方式は変えない）。共有を記事一覧の共有アイコンから開くダイアログ（URL の全文表示・コピー・右上の閉じるボタン）にし、`#sharing` は記事を書く画面へ転送する。アカウント設定をユーザー名・プロフィール設定・保存とデータについて・ログアウト・危険な操作の順にし、ユーザー名が分からないときはアカウント削除の本人確認でユーザー名も入力する。画面の「文書」を「記事」に、共有ページの文を「共有」にそろえた。記事ページに戻るリンク・大きなタイトル・著者と日付・押せるタグを付け、画面ごとの `document.title`、記事を開いたときのタイトルへのフォーカス、favicon、`confirm()` の代わりのアプリ内の確認ダイアログ（戻る・進むでは閉じる）を加えた。本番と同じ設定のブラウザー試験と 320px での横スクロールの確認を実施。OS の実際の日本語入力（`npm run verify:ime`）、データベースを使う統合試験、Neon Auth 版の実画面、Vercel での favicon の配信、実際の読み上げソフトでの確認は未実施。

- [x] R1-064 記事一覧と執筆画面の操作を整理する @suzukihinata-dev ([#143](https://github.com/suzukihinata-dev/tenote/issues/143))
  - 記事一覧を1行の行（状態のアイコン・タイトル・短い日時・共有と削除のアイコン、行全体で開く）にし、「新規作成」を最後の行に置いた。「保存と共有について」をなくし、保存とデータの説明をアカウント設定（ローカル版は「保存方法」）へ、書き出しの説明を「…」のメニューへ移した。執筆画面の上に固定のツールバー（← 記事一覧・保存状態・プレビュー・公開設定・保存・…）を置き、公開設定をパネルにし、「記事の執筆」の見出しと二重の枠をなくした。入力欄の太さを 400 にし、タイトルの横に公開中・下書きのバッジ、公開中の記事に「保存すると、公開中の記事も更新されます」、表示名が未設定のときの案内を出す。本番と同じ設定のブラウザー試験で確認。OS の実際の日本語入力（`npm run verify:ime`）は未確認。
- [x] R1-043 画面の階層と文書操作の見やすさを改善する（2026-12-14 更新の完了条件） @suzukihinata-dev ([#105](https://github.com/suzukihinata-dev/tenote/issues/105))
  - 更新後の完了条件を R1-061（入力の色の切り替え）と R1-064（記事一覧と執筆画面）で満たした。

- [x] R1-063 フィードのカード全体を押せるようにし、絵文字のサムネイルを付ける @suzukihinata-dev ([#142](https://github.com/suzukihinata-dev/tenote/issues/142))
  - カードのタイトルを `#article=ID` のリンクにしてカード全体に広げ、修飾キー付きのクリックでは新しいタブで開けるようにした。タグは前面に置いて絞り込みだけを行う。記事 ID から決まる絵文字と淡い背景の帯（`aria-hidden`）を付けた。抜粋は Markdown の記号を除いた平文から作る純粋な関数（`src/core/excerpt.ts`、140 書記素＋「…」）にし、サーバーと模擬 API で使う（API の形とデータベースの構造は変えない）。サイドバーの「トピック」を「タグ」にし、「DISCOVER STORIES」を削除し、選択中のタグに `aria-pressed` と見た目の印を付け、タグを選ぶと検索欄を空にする。単体試験と本番と同じ設定のブラウザー試験を実施。データベースを使う統合試験（抜粋の境界）は型検査のみで未実行。

- [x] R1-062 ヘッダーをアイコンのナビとアカウントメニューにする @suzukihinata-dev ([#141](https://github.com/suzukihinata-dev/tenote/issues/141))
  - ヘッダーを1行にし、フィード・記事を書く・アカウントをアイコンのボタン（`aria-label`・ツールチップ・44px 以上・`aria-current`）にして、検索欄を右端に置いた（720px 未満は虫めがねから開く）。「入力の特徴」の画面を削除し（`#attributes` は編集中なら編集画面、そうでなければフィードへ転送）、「削除した記事」とログアウトをアカウントのメニューに置いた。復元画面にパンくずを付け、開いたらすぐ一覧を読み込む。focusMode では、ほかの画面から「記事を書く」で編集中の記事にそのまま戻れる。アイコンは Lucide（ISC）の形を写し、出典とライセンスを `src/ui/icons.ts` に記載。本番と同じ設定のブラウザー試験で確認。OS の実際の日本語入力（`npm run verify:ime`）と実際の読み上げソフトでの確認は未実施。
- [x] R1-044 ヘッダーから機能画面を切り替える（2026-12-14 更新の完了条件） @suzukihinata-dev ([#107](https://github.com/suzukihinata-dev/tenote/issues/107))
  - 更新後の完了条件を R1-062 で満たした。下の R1-044 の記録は旧仕様（入力の特徴を含むヘッダー）の時点のもの。

- [x] R1-061 入力の特徴を本文の右上の切り替えで表示する @suzukihinata-dev ([#140](https://github.com/suzukihinata-dev/tenote/issues/140))
  - 公開記事・共有ページ・エディター・プレビューの本文の右上に同じ切り替え「入力の色」を置き、Markdown の描画を保ったまま色を付ける（`marked` のトークンの `raw` を本文に照合）。貼り付けは背景のハイライトと下線、測れなかった文字は色なし。色付きのときだけ1行の凡例と「詳しく」を出し、状態は `localStorage` に保存する（初期値は読む画面が単色、エディターが色付き）。共有ページを公開記事と同じ外枠にし、段落の中の改行を br で表示する。単体試験、本番と同じ設定（HTTP API 版・focusMode 有効）のブラウザー試験、320px での横スクロールの確認を実施。OS の実際の日本語入力（`npm run verify:ime`）と Safari・Firefox での表示は未確認。

- [x] R1-060 記事一覧とエディターを二段階に分ける @suzukihinata-dev ([#136](https://github.com/suzukihinata-dev/tenote/issues/136))
  - 公開中・下書きの一覧と編集画面を分け、未保存の確認を追加。画面の狭い幅、公開・下書き・既存共有、所有者以外からの状態取得拒否を試験。実際の OS 日本語入力と本番での投稿操作は未確認。

- [x] R1-047 公開記事・プロフィール・画面遷移の仕様を決定する @suzukihinata-dev ([#119](https://github.com/suzukihinata-dev/tenote/issues/119))
- [x] R1-048 公開記事の保存と公開状態を実装する @suzukihinata-dev ([#120](https://github.com/suzukihinata-dev/tenote/issues/120))
- [x] R1-049 公開記事の一覧・詳細 API を実装する @suzukihinata-dev ([#121](https://github.com/suzukihinata-dev/tenote/issues/121))
- [x] R1-050 自由タグの保存・公開集計と絞り込みを実装する @suzukihinata-dev ([#122](https://github.com/suzukihinata-dev/tenote/issues/122))
- [x] R1-051 プロフィールの保存と公開取得を実装する @suzukihinata-dev ([#123](https://github.com/suzukihinata-dev/tenote/issues/123))
- [x] R1-052 画面遷移と共通ヘッダーを整える @suzukihinata-dev ([#124](https://github.com/suzukihinata-dev/tenote/issues/124))
- [x] R1-053 フィードに公開記事カードを表示する @suzukihinata-dev ([#125](https://github.com/suzukihinata-dev/tenote/issues/125))
- [x] R1-054 ヘッダーの記事検索を実装する @suzukihinata-dev ([#126](https://github.com/suzukihinata-dev/tenote/issues/126))
- [x] R1-055 タグごとのサイドバーを実装する @suzukihinata-dev ([#127](https://github.com/suzukihinata-dev/tenote/issues/127))
- [x] R1-056 公開記事の閲覧画面を実装する @suzukihinata-dev ([#128](https://github.com/suzukihinata-dev/tenote/issues/128))
- [x] R1-057 記事執筆画面と公開操作を整える @suzukihinata-dev ([#129](https://github.com/suzukihinata-dev/tenote/issues/129))
- [x] R1-058 プロフィール設定とアカウント画面を整える @suzukihinata-dev ([#130](https://github.com/suzukihinata-dev/tenote/issues/130))
- [x] R1-059 フィードから公開・閲覧まで受け入れ確認を行う @suzukihinata-dev ([#131](https://github.com/suzukihinata-dev/tenote/issues/131))
  - 仕様、実装、単体試験、ブラウザー試験、隔離した PostgreSQL / Neon での公開・閲覧と権限の確認を実施。今回の画面で OS の実際の日本語入力と本番ログイン・投稿は未確認。

- [x] R1-046 ヘッダーの紹介文を削除する @suzukihinata-dev ([#115](https://github.com/suzukihinata-dev/tenote/issues/115))
  - 指定された2つの紹介文と不要なスタイルを削除。ビルドと画面切り替えのブラウザー自動テストに成功。

- [x] R1-045 main マージ後の手動本番反映手順を記録する @suzukihinata-dev ([#110](https://github.com/suzukihinata-dev/tenote/issues/110))
  - AGENTS.md と CLAUDE.md に手動デプロイ手順を記載。main の fe587fd を Vercel 側のソースビルドで本番反映し、公開された画面の切り替えコードと認証セッション API の HTTP 200 を確認。実際のログイン・保存操作と画面の目視確認は未実施。

- [x] R1-044 ヘッダーから機能画面を切り替える @suzukihinata-dev ([#107](https://github.com/suzukihinata-dev/tenote/issues/107))
  - 文書、入力の特徴、アカウント・保存方法、共有、削除済み文書を切り替える。編集中の内容保持、キーボード操作、狭い画面の横幅、模擬サービスでの共有と復元をブラウザー自動テストで確認。実機での表示確認は未実施。

- [x] R1-042 日本語変換ごとの平均打鍵間隔で色分けする @suzukihinata-dev ([#102](https://github.com/suzukihinata-dev/tenote/issues/102))
  - 変換中の最初と最後の文字キーの時刻差をキー数−1で割る。行頭・追記でも他の変換に依存せず分類し、キー数不足・取得不能・5秒以上の中断は不明。変換中は不明色。Google 日本語入力と Chrome の OS 経由の自動入力、改行・途中挿入のブラウザ模擬で確認。Zen と macOS 標準入力はこの方式では未確認。

- [x] R1-041 日本語変換の確定間隔と文字キー数による色分けを実装する @suzukihinata-dev ([#99](https://github.com/suzukihinata-dev/tenote/issues/99))
  - 前回から今回の確定までの時間を今回の文字キー数で割って分類。最初の変換、キー数を取得できない場合、長い中断、編集操作の後は不明。変換中は不明色。過去の保存済み属性は元の方式のまま。Zen での確認は別途 #98 で扱う。

- [x] R1-006 文書の保存と復旧の方針を決める @suzukihinata-dev ([#8](https://github.com/suzukihinata-dev/tenote/issues/8))
  - 初期版は Vercel API 経由で Neon に手動保存し、製品独自の文書数上限は設けず、プロジェクト容量・プラン上限に従う。保存済みデータが保たれない場合に成功扱いせず、最新保存版を維持する。利用者が削除した文書は720時間以内なら復元可能。同一アカウントで端末間同期する。障害時の復旧保証と運営者独自バックアップは設けず、Neon 本番の復元用履歴は6時間、公開文書上のデータバックアップは30日保持と説明する。バックアップ上の個別削除データの消去時期は未確認で、復旧時に削除前データが戻る可能性も明記 ([要件定義書](REQUIREMENTS.md))。
- [x] R1-011 文書データの保護方針を決める @suzukihinata-dev ([#13](https://github.com/suzukihinata-dev/tenote/issues/13))
  - 保存項目、Vercel API から Neon への送信、所有者別アクセス、HTTPS・CSRF・セッション Cookie・パスワードハッシュ、Neon 公開文書上の保存時暗号化とバックアップ保持、共有リンクの範囲と削除時の限界を要件へ記載。実環境で API と所有者分離を確認し、運営者復旧に関する注意を利用者向け画面に追加 ([PR #80](https://github.com/suzukihinata-dev/tenote/pull/80))。
- [x] R1-036 Neon の所有者別文書保存と競合制御を実装する @suzukihinata-dev ([#62](https://github.com/suzukihinata-dev/tenote/issues/62))
  - 本文・入力属性の保存、一覧、取得、削除、720時間以内の復元を認証画面へ接続。Neon ブランチで認証・ブラウザー・所有者分離・競合・共有を統合確認し、2026-12-08 に本番スキーマを適用、本番 API で保存・共有・復元とアカウント削除を確認。詳細は [受け入れ確認](ACCEPTANCE-CHECK.md)。アカウント削除実装は [PR #77](https://github.com/suzukihinata-dev/tenote/pull/77)・[PR #78](https://github.com/suzukihinata-dev/tenote/pull/78)。
- [x] R1-029 決定したデータ保護と利用者への説明を実装する @suzukihinata-dev ([#31](https://github.com/suzukihinata-dev/tenote/issues/31))
  - 端末内保存とサーバー保存の違い、送信先、共有の範囲、保存・復旧の限界を説明。本人確認付きアカウント削除を追加し、ブラウザー試験・Neon ブランチ・本番 API と公開画面で誤パスワード拒否と関連データ消去を確認。Neon の復元履歴とバックアップ保持、削除後の消去時期の未確認事項を画面に明記 ([PR #78](https://github.com/suzukihinata-dev/tenote/pull/78)、[PR #80](https://github.com/suzukihinata-dev/tenote/pull/80)、[受け入れ確認](ACCEPTANCE-CHECK.md))。

- [x] R1-014 開発・実行環境を準備する @suzukihinata-dev ([#16](https://github.com/suzukihinata-dev/tenote/issues/16))
  - Vite・Node の起動と確認方法を開発ガイドに記載。ビルドと自動テストを実行。実 Neon 認証は未検証。
- [x] R1-015 文書の新規作成と本文入力を実装する @KMC-Y-Kimura @suzukihinata-dev ([#17](https://github.com/suzukihinata-dev/tenote/issues/17))
  - 認証後の新規文書画面と本文入力を接続。日本語と英数字の入力をブラウザ自動テストで確認。文書の永続保存は別タスク。
- [x] R1-016 本文の基本編集を実装する @KMC-Y-Kimura @suzukihinata-dev ([#18](https://github.com/suzukihinata-dev/tenote/issues/18))
  - 本文の挿入・削除・改行・カーソル移動と選択範囲をブラウザ自動テストで確認。
- [x] R1-018 貼り付け範囲の識別と表示を実装する @KMC-Y-Kimura @suzukihinata-dev ([#20](https://github.com/suzukihinata-dev/tenote/issues/20))
  - 文中の複数行貼り付けを入力元として識別し、表示と前後の属性維持をブラウザで確認。
- [x] R1-019 元に戻す・やり直す操作に入力属性を対応させる @suzukihinata-dev ([#21](https://github.com/suzukihinata-dev/tenote/issues/21))
  - 入力・貼り付け・削除の元に戻す・やり直す操作で本文と属性を一体で復元することをブラウザで確認。
- [x] R1-020 入力速度に応じた文字表示を実装する @KMC-Y-Kimura @suzukihinata-dev ([#22](https://github.com/suzukihinata-dev/tenote/issues/22))
  - 直接入力の間隔を計測し、暫定案の境界、本文入力中の表示色、対象外の操作後のリセットをブラウザで確認。編集欄では入力操作を保つテキストエリアの上に同じ文字を色別に重ねて表示する。
- [x] R1-021 入力速度や入力元が不明な範囲の表示を実装する @suzukihinata-dev ([#23](https://github.com/suzukihinata-dev/tenote/issues/23))
  - 区分ごとの文字と色を [入力属性の表示](ATTRIBUTE-DISPLAY.md) に定め、範囲の一覧と凡例を同じ定義から組み立てる。最初の入力、長い中断後、貼り付け・削除・元に戻すの直後、キー操作と一致しない挿入、変換の確定、時刻を取得できない入力、特定できなかった編集、属性のない文書が推測せず不明表示になることをブラウザで確認。2026-12-08、Google 日本語入力の変換中プレビューにも不明色を反映することを実機で追加確認。音声入力での確認は R1-030。
- [x] R1-022 表示の凡例と限界の説明を実装する @suzukihinata-dev ([#24](https://github.com/suzukihinata-dev/tenote/issues/24))
  - 表示の限界（執筆者や心情の証明ではないこと、人が書いたか AI が生成したかの判定ではないこと）、範囲ごとの表示、凡例を未入力のときから画面に示す。凡例と範囲の色と文字の対応、強制された配色で全ての文字が同じ色になっても文字で区分を確認できることをブラウザで確認。各色の白地に対するコントラスト比は計算で確認。色同士の見分けやすさと実際の画面の読みやすさは未確認。
- [x] R1-023 本文編集時に変更されていない範囲の属性を維持する @suzukihinata-dev ([#25](https://github.com/suzukihinata-dev/tenote/issues/25))
  - 新規文書の編集画面で、選択範囲を直接入力・複数行の貼り付け・改行・入力元を特定しない挿入で置き換え、選択範囲を削除して入力した際に、前後の属性と表示が保たれ、置換部分に操作に応じた属性が付くことをブラウザで確認。元に戻す・やり直しでも本文と属性を一体で戻す。保存済み文書を開いてからの同じ確認は R1-024。
- [x] R1-035 編集画面の基本操作と表示の確認をキーボードで行えるようにする @suzukihinata-dev ([#55](https://github.com/suzukihinata-dev/tenote/issues/55))
  - R1-028 のうち保存・削除以外の部分。ログイン後に「新しい文書」へ、新規文書の作成後に本文へ、ログアウト後にログイン欄の最初の入力欄へフォーカスを移す。マウスを使わずに作成・編集・元に戻す・やり直し・表示の確認・テキストの書き出し・破棄の確認・ログアウトと再ログインができることを実ブラウザで確認。保存・削除のキーボード対応は R1-028 で R1-024・R1-027 の後に確認する。スクリーンリーダーでの読み上げは未確認。
- [x] R1-037 閲覧用 URL による文書共有を実装する @suzukihinata-dev ([#63](https://github.com/suzukihinata-dev/tenote/issues/63))
  - 固定版・最新版の共有、所有者による作成・停止、未ログイン閲覧、削除中の非公開と復元後の再公開を実装。期限付き・スキーマ限定 Neon ブランチで認証・HTTP・Chromium と接続して確認し、別アカウントの権限拒否を実 PostgreSQL で検証。独立した2 DB 接続による同時作成と同一リンクの同時停止も確認し、3件の Neon 結合試験が成功 ([受け入れ確認](ACCEPTANCE-CHECK.md)、[PR #64](https://github.com/suzukihinata-dev/tenote/pull/64)、[PR #67](https://github.com/suzukihinata-dev/tenote/pull/67)、[PR #71](https://github.com/suzukihinata-dev/tenote/pull/71))。Vercel 公開環境と本番 IP 判定は未確認。
- [x] R1-038 日本語変換中の色プレビューを表示する @suzukihinata-dev ([#89](https://github.com/suzukihinata-dev/tenote/issues/89))
  - IME の変換中に本文の表示層が古い文書のままで仮文字列を描画していなかった問題を修正。確定前の文書を変えず仮文字列を表示する処理を追加。速度色の表示は R1-039 で対応。
- [x] R1-039 日本語変換の入力速度を色分けする @suzukihinata-dev ([#92](https://github.com/suzukihinata-dev/tenote/issues/92))
  - 変換中に観測した信頼できる文字キー間隔の中央値を、変換プレビューと確定範囲へ同じ速度色として反映。候補選択・確定キーは計測から除外。単体133件・ブラウザ20件の自動テストと、Google 日本語入力で「きょう」→「今日」の実入力を確認。プレビューと確定後はともに青 (RGB 29, 78, 216)。かな入力方式で使われる1字のかなキー対応は R1-040 ([対応環境での確認](ENVIRONMENT-VERIFICATION.md)、[PR #93](https://github.com/suzukihinata-dev/tenote/pull/93)、[PR #94](https://github.com/suzukihinata-dev/tenote/pull/94))。
- [x] R1-040 かな入力のキー間隔も日本語変換の速度色に反映する @suzukihinata-dev ([#95](https://github.com/suzukihinata-dev/tenote/issues/95))
  - 英字以外の1字キーも測定し、数字による候補選択を測定から除外。かな入力キー `か`・`な` を約258 ms間隔で実入力し、変換中・確定後とも普通の速度色 (緑) を確認。単体134件、ブラウザ20件、ビルド成功 ([対応環境での確認](ENVIRONMENT-VERIFICATION.md)、[PR #96](https://github.com/suzukihinata-dev/tenote/pull/96))。
- [x] R1-024 本文と入力属性の保存・復元を実装する @suzukihinata-dev ([#26](https://github.com/suzukihinata-dev/tenote/issues/26))
  - アプリ本体に文書管理と編集画面を接続した。保存して再読み込みし、一覧から開くと本文と各範囲の表示が復元されることをブラウザで確認。保存先は利用者の決定による暫定のブラウザ内保存 (IndexedDB) で、Neon 保存・アカウントごとの分離・端末間の同期は未実装。
- [x] R1-025 保存済み文書の一覧と再編集を実装する @suzukihinata-dev ([#27](https://github.com/suzukihinata-dev/tenote/issues/27))
  - 更新が新しい順に更新日時を添えた一覧から文書を識別して開き、編集を続けられる。未保存の変更があるまま切り替えるときは確認する。2件の保存と再編集をアプリ本体で確認。
- [x] R1-026 保存結果の通知と失敗時の再試行を実装する @suzukihinata-dev ([#28](https://github.com/suzukihinata-dev/tenote/issues/28))
  - 保存中・成功・失敗・未保存・競合を区別して表示し、失敗時は編集内容を保ったまま再試行できる。別タブで更新された文書への保存は上書きせず、属性を含む編集を別文書として保存できる。アプリ本体で確認。
- [x] R1-027 確認付きの文書削除を実装する @suzukihinata-dev ([#29](https://github.com/suzukihinata-dev/tenote/issues/29))
  - 削除対象を示して確認し、取り消せる。確定すると一覧から消え、再読み込み後も残らないことをアプリ本体で確認。暫定の削除は復元できず、削除後30日間の復旧は Neon 保存の設計待ち。
- [x] R1-028 基本操作のキーボード対応を実装する @suzukihinata-dev ([#30](https://github.com/suzukihinata-dev/tenote/issues/30))
  - 保存は保存ボタンと ⌘S / Ctrl+S、削除は一覧の「削除」から確認の「削除する」までキーボードで行える。保存後に保存ボタンへ、削除後に「新しい文書」へフォーカスを戻す。マウスを使わずに作成・編集・保存・削除・表示の確認ができることを R1-035 と併せてブラウザで確認。スクリーンリーダーでの読み上げは未確認。
- [x] R1-030 対応環境で基本操作と入力方式を確認する @suzukihinata-dev ([#32](https://github.com/suzukihinata-dev/tenote/issues/32))
  - 基準端末の Chrome 158 で英数字入力・編集・複数行の貼り付け・保存を自動テストで確認。OS の日本語入力エンジン (Google 日本語入力、macOS 標準) による変換・候補変更・確定・取り消し、貼り付け、保存と再読み込みを `scripts/verify-japanese-input.mjs` で自動入力して確認し、結果と未確認の環境を [対応環境での確認](ENVIRONMENT-VERIFICATION.md) に記録。Zen、Windows、他のブラウザ、音声入力、実際の Neon 認証は未確認。
- [x] R1-032 要件定義書の受け入れ確認を実施する @suzukihinata-dev ([#34](https://github.com/suzukihinata-dev/tenote/issues/34))
  - 未決定事項を確認条件へ反映し、受け入れ確認の流れの1〜5をアプリ本体で確認して [受け入れ確認の記録](ACCEPTANCE-CHECK.md) に結果を記録。保存先は暫定のため、Neon での保存・復旧・共有、性能 (R1-031)、保護の説明 (R1-029)、実際の認証は合格として扱わず、実装後に確認し直す。

- [x] R1-008 入力方式ごとの属性の扱いを検証して決める @KMC-Y-Kimura @suzukihinata-dev ([#10](https://github.com/suzukihinata-dev/tenote/issues/10))
  - Zen・Google 日本語入力での変換・取消しと貼り付け、および Chrome の自動操作による複数行貼り付けを確認し、入力元・速度の扱いを [観測記録](INPUT-METHOD-OBSERVATION.md) に記載。音声入力および Chrome・macOS 標準日本語入力による変換の実機確認は利用者の指示で今回はスキップし、未検証。実際の編集画面での属性維持は R1-017・R1-023・R1-030 で確認する。
- [x] R1-005 初期版の利用目的と対象範囲を決める @KMC-Y-Kimura @suzukihinata-dev ([#7](https://github.com/suzukihinata-dev/tenote/issues/7))
  - [要件定義書](REQUIREMENTS.md) に共有・提示を重視する優先順位と初期版の機能範囲を記載。
- [x] R1-010 対応環境と性能目標を決める @KMC-Y-Kimura @suzukihinata-dev ([#12](https://github.com/suzukihinata-dev/tenote/issues/12))
  - 対象環境・基準端末・操作・測定方法と、利用者が承認した 10 万文字・95% が 100 ms 以内の目標を [要件定義書](REQUIREMENTS.md) に記載。実測と達否は R1-031 で確認する。
- [x] R1-012 共有・証明に必要な信頼性を検討する @KMC-Y-Kimura @suzukihinata-dev ([#14](https://github.com/suzukihinata-dev/tenote/issues/14))
  - 共有範囲・閲覧権限・停止と取得済みコピーの扱い、本人確認・改ざん検知の範囲を [要件定義書](REQUIREMENTS.md) に記載。安全な実装と実環境検証は未完了。
- [x] R1-013 書き出し機能の要否を決める @KMC-Y-Kimura @suzukihinata-dev ([#15](https://github.com/suzukihinata-dev/tenote/issues/15))
  - 初期版の UTF-8 テキスト書き出しを採用し、本文以外の入力属性等を含めない方針を [要件定義書](REQUIREMENTS.md) に記載。
- [x] R1-007 入力速度の測定方法と表示区分を決める @suzukihinata-dev ([#9](https://github.com/suzukihinata-dev/tenote/issues/9))
  - 共同担当者の [入力速度の暫定案](INPUT_SPEED_DRAFT.md) を採用。単一文字の直接入力を測定し、区分・色・初回・中断時の扱いと境界確認方法を記載。境界値は自動テスト済み。表示の見え方と日本語入力の実環境検証は別タスクとして未完了。
- [x] R1-017 日本語入力の変換と確定を扱う @KMC-Y-Kimura @suzukihinata-dev ([#19](https://github.com/suzukihinata-dev/tenote/issues/19))
  - 変換中は文書を変えず、確定した文字は入力元不明・速度不明として扱い、候補変更を確定文字として記録しない。取り消しでは確定済みの本文と属性を保つ。ブラウザの自動変換に加え、OS の入力エンジン (Google 日本語入力、macOS 標準) でアプリ本体の画面に確認 ([観測記録](INPUT-METHOD-OBSERVATION.md))。Zen や他のブラウザ、音声入力は未確認。
- [x] R1-009 詳細な操作履歴の保存と再生の要否を決める @suzukihinata-dev ([#11](https://github.com/suzukihinata-dev/tenote/issues/11))
  - 初期版は収集・保存・再生しない。[詳細な操作履歴の方針](HISTORY-POLICY.md) に、表示用の属性との区別、編集中の一時的な履歴（メモリ上・最大100件・非永続）、収集する場合に決める項目（目的・粒度・保存期間・説明・削除方法）を記載。編集と元に戻す・やり直しのどの状態も文書と範囲は契約の項目だけでできていることを自動テストで確認。
- [x] R1-001 TASK.mdの記述規約を整える @suzukihinata-dev
- [x] R1-002 完了済みタスクをARCHIVE.mdへ移行する @suzukihinata-dev
- [x] R1-003 tenoteの要件定義書を作成する @suzukihinata-dev
- [x] R1-004 要件定義書からタスクを書き出す @suzukihinata-dev
- [x] R1-033 タスクに対応するIssueとサブIssueを作成して紐づける @suzukihinata-dev
