# タスク管理

## 記述規約

- 新しい作業が発生したら、このファイルの「タスク」へ追加する。1項目には、完了を判断できる大きさの作業を1つ書く。
- 書式は `- [ ] R1-001 作業内容 @GitHubユーザー名` とする。作業内容は、何をするかが分かる簡潔な日本語で書く。
- タスク番号は `R1-` に3桁以上の連番を付ける。新規追加時はこのファイルと `ARCHIVE.md` のタスクを確認し、最大番号の次を使う。番号は変更・再利用しない。
- 未着手・作業中は `- [ ]` で記載し、担当者が決まればメンションを付ける。メンションは担当を表し、着手済みとは限らない。着手時には担当者の記載を `main` へプッシュし、対応するIssueの担当者も設定する。
- 作業が完了したら `- [x]` に変更し、補足とともに `ARCHIVE.md` へ移行する。未完了や中断中のタスクはチェックせず、必要に応じて項目の下に状況や再開条件を追記する。
- 補足や完了条件が必要な場合は、タスクの下に字下げした箇条書きで記載する。関連するIssueやプルリクエストがあれば、そのリンクも添える。

記入例：

```markdown
- [ ] R1-002 エディターに文字入力欄を追加する @suzukihinata-dev
  - 完了条件：入力した文字が画面に表示される。
- [ ] R1-003 タイピング速度に応じた色の設定を追加する
- [x] R1-004 開発環境の準備手順を記載する @suzukihinata-dev
```

## タスク

- [ ] R1-034 並行開発の担当分担と共通基盤を整える @suzukihinata-dev ([#35](https://github.com/suzukihinata-dev/tenote/issues/35))
  - 状況：契約書・開発ガイド・起動確認用基盤を作成。KMC-Y-Kimura の GitHub Issue 担当者設定は権限上未完了。

`REQUIREMENTS.md` は草案。利用者の訂正により共同担当者の変更を優先し、Neon 保存と [入力速度の暫定案](INPUT_SPEED_DRAFT.md) を前提とする。保存期間、認証、共有、詳細履歴など未決定の事項は引き続き検討する。

親Issue：[要件と設計方針](https://github.com/suzukihinata-dev/tenote/issues/1)・[文書の作成と編集](https://github.com/suzukihinata-dev/tenote/issues/2)・[入力の特徴の表示](https://github.com/suzukihinata-dev/tenote/issues/3)・[文書の保存と管理](https://github.com/suzukihinata-dev/tenote/issues/4)・[操作性とデータ保護](https://github.com/suzukihinata-dev/tenote/issues/5)・[動作と性能の検証](https://github.com/suzukihinata-dev/tenote/issues/6)。各タスクは対応するサブIssueへリンクしている。

担当は作業予定であり、着手済みを意味しない。KMC-Y-Kimura は入力画面・表示、suzukihinata-dev はデータ処理・保存を中心に担当する。GitHub上の KMC-Y-Kimura の担当者設定は、現在リポジトリで割り当て可能な状態でないため未反映。

### 要件の検討・決定

- [ ] R1-005 初期版の利用目的と対象範囲を決める @KMC-Y-Kimura @suzukihinata-dev ([#7](https://github.com/suzukihinata-dev/tenote/issues/7))
  - 完了条件：個人利用と他者への共有・提示の優先順位、初期版に含める機能を要件定義書に記載する。
- [ ] R1-006 文書の保存と復旧の方針を決める @suzukihinata-dev ([#8](https://github.com/suzukihinata-dev/tenote/issues/8))
  - 完了条件：文書数、保存先、保存期間、保存操作・自動保存、障害時の復旧範囲、削除後の復旧可否、アカウント・端末間同期の要否を記載する。
  - 状況：Neon 保存を前提とする。保存期間、保存操作、復旧、認証と同期は未決定。
- [ ] R1-008 入力方式ごとの属性の扱いを検証して決める @KMC-Y-Kimura @suzukihinata-dev ([#10](https://github.com/suzukihinata-dev/tenote/issues/10))
  - 完了条件：日本語変換、貼り付け、音声入力などを対象環境で検証し、測定不能・入力元不明の場合を含めた扱いを記載する。
- [ ] R1-009 詳細な操作履歴の保存と再生の要否を決める @suzukihinata-dev ([#11](https://github.com/suzukihinata-dev/tenote/issues/11))
  - 完了条件：表示用の属性と詳細履歴を区別し、収集する場合の目的、粒度、保存期間、説明、削除方法を記載する。
  - 状況：利用者の訂正により共同担当者の未決定の方針を優先するため、以前の決定を再検討する。
- [ ] R1-010 対応環境と性能目標を決める @KMC-Y-Kimura @suzukihinata-dev ([#12](https://github.com/suzukihinata-dev/tenote/issues/12))
  - 完了条件：対象ブラウザ・端末・入力方式と、対象文字数・測定端末・許容遅延を含む性能の測定条件と目標値を記載する。
- [ ] R1-011 文書データの保護方針を決める @suzukihinata-dev ([#13](https://github.com/suzukihinata-dev/tenote/issues/13))
  - 完了条件：保存する項目、外部送信の有無、必要なアクセス制御、通信・保存時の保護、利用者への説明を保存方式に応じて定義する。
  - 状況：Neon 保存に合わせ、外部送信、認証、アクセス制御と保護を再設計する必要がある。
- [ ] R1-012 共有・証明に必要な信頼性を検討する @KMC-Y-Kimura @suzukihinata-dev ([#14](https://github.com/suzukihinata-dev/tenote/issues/14))
  - 完了条件：共有・提示、本人確認、改ざん検知の要否と初期版の範囲を整理する。共有を採用する場合は公開範囲、閲覧権限、停止、共有後の扱いを定義する。
- [ ] R1-013 書き出し機能の要否を決める @KMC-Y-Kimura @suzukihinata-dev ([#15](https://github.com/suzukihinata-dev/tenote/issues/15))
  - 完了条件：初期版での採否を記録し、採用する場合は対象形式と入力属性の扱いを定義する。

### 初期版の実装候補

- [ ] R1-014 開発・実行環境を準備する @suzukihinata-dev ([#16](https://github.com/suzukihinata-dev/tenote/issues/16))
  - 完了条件：採用した技術でアプリを起動でき、開発手順と確認方法を記載する。
- [ ] R1-015 文書の新規作成と本文入力を実装する @KMC-Y-Kimura ([#17](https://github.com/suzukihinata-dev/tenote/issues/17))
  - 対応要件：FR-01。完了条件：新規文書に日本語と英数字を入力できる。
- [ ] R1-016 本文の基本編集を実装する @KMC-Y-Kimura ([#18](https://github.com/suzukihinata-dev/tenote/issues/18))
  - 対応要件：FR-02。完了条件：カーソル移動、範囲選択、挿入、削除、改行ができ、操作後の本文が一致する。
- [ ] R1-017 日本語入力の変換と確定を扱う @KMC-Y-Kimura ([#19](https://github.com/suzukihinata-dev/tenote/issues/19))
  - 対応要件：FR-03。完了条件：変換、候補変更、確定、取り消しで本文と入力属性の対応が崩れない。R1-008 の決定に従う。
- [ ] R1-018 貼り付け範囲の識別と表示を実装する @KMC-Y-Kimura ([#20](https://github.com/suzukihinata-dev/tenote/issues/20))
  - 対応要件：FR-04、FR-07。完了条件：文中に複数行を貼り付けた際、貼り付け範囲を直接入力と区別できる。
- [ ] R1-019 元に戻す・やり直す操作に入力属性を対応させる @suzukihinata-dev ([#21](https://github.com/suzukihinata-dev/tenote/issues/21))
  - 対応要件：FR-05。完了条件：入力、貼り付け、削除の各操作を元に戻し、やり直した際に本文と属性が対応する。
  - 状況：本文・属性を一体として保持する編集履歴を追加し、単体テスト済み。編集画面との接続は未完了。
- [ ] R1-020 入力速度に応じた文字表示を実装する @KMC-Y-Kimura ([#22](https://github.com/suzukihinata-dev/tenote/issues/22))
  - 対応要件：FR-06。完了条件：R1-007 で決めた区分の境界とその前後で、定義どおりの表示になる。
- [ ] R1-021 入力速度や入力元が不明な範囲の表示を実装する @KMC-Y-Kimura ([#23](https://github.com/suzukihinata-dev/tenote/issues/23))
  - 対応要件：FR-08。完了条件：測定値や入力元を取得できない場合に、推測せず定義済みの不明表示にする。
- [ ] R1-022 表示の凡例と限界の説明を実装する @KMC-Y-Kimura ([#24](https://github.com/suzukihinata-dev/tenote/issues/24))
  - 対応要件：FR-09。完了条件：色以外の手段でも区分を確認でき、表示が執筆者や心情の証明ではないことを画面で確認できる。
- [ ] R1-023 本文編集時に変更されていない範囲の属性を維持する @suzukihinata-dev ([#25](https://github.com/suzukihinata-dev/tenote/issues/25))
  - 対応要件：FR-10。完了条件：途中を置換しても前後の属性が維持され、置換部分には新しい操作に応じた属性が付く。
  - 状況：範囲の置換処理と単体テストを追加。編集画面との接続は未完了。
- [ ] R1-024 本文と入力属性の保存・復元を実装する @suzukihinata-dev ([#26](https://github.com/suzukihinata-dev/tenote/issues/26))
  - 対応要件：FR-11。完了条件：保存後に再読み込みして、本文と各範囲の表示を復元できる。R1-006、R1-011 の決定に従う。
  - 状況：IndexedDB の保存部品と文書管理への接続を追加。2タブの無通知上書きに対し、条件付き保存・競合通知と、属性を含む別文書への退避を追加。[確認結果](CONCURRENCY-EXPLORATION.md) を参照。実際の編集画面との接続・表示の復元、他方の変更との統合機能は未完了。
- [ ] R1-025 保存済み文書の一覧と再編集を実装する @suzukihinata-dev ([#27](https://github.com/suzukihinata-dev/tenote/issues/27))
  - 対応要件：FR-12。完了条件：2件の文書を保存し、指定した文書を識別して開き、編集を続けられる。
  - 状況：一覧と文書選択を保存先に接続。実ブラウザの仮入力欄で2件の保存と再編集を確認。実際の編集画面との接続は未完了。
- [ ] R1-026 保存結果の通知と失敗時の再試行を実装する @suzukihinata-dev ([#28](https://github.com/suzukihinata-dev/tenote/issues/28))
  - 対応要件：FR-13。完了条件：保存の成功・失敗を区別して表示し、失敗時に再試行できる。
  - 状況：保存結果・再試行と保存中の追加編集を扱う状態管理と通知を文書管理に接続。競合した編集を別文書として保存する操作も追加。実ブラウザの仮入力欄で確認済み。実際の編集画面との接続は未完了。
- [ ] R1-027 確認付きの文書削除を実装する @suzukihinata-dev ([#29](https://github.com/suzukihinata-dev/tenote/issues/29))
  - 対応要件：FR-14。完了条件：削除対象を確認して取り消せるほか、削除確定後は対象が一覧から消える。
  - 状況：削除確認・取り消し・失敗後の再試行を一覧部品に実装し、保存先に接続。別タブで更新された文書の削除を防ぎ、一覧再読み込みを案内。実ブラウザの仮画面で確認済み。アプリ本体への統合は未完了。
- [ ] R1-028 基本操作のキーボード対応を実装する @KMC-Y-Kimura ([#30](https://github.com/suzukihinata-dev/tenote/issues/30))
  - 完了条件：文書の作成、編集、保存、削除と表示の確認をキーボードで行える。
- [ ] R1-029 決定したデータ保護と利用者への説明を実装する @suzukihinata-dev ([#31](https://github.com/suzukihinata-dev/tenote/issues/31))
  - 完了条件：R1-011 で決めたアクセス制御・保護・説明を実装し、確認結果を記録する。
  - 状況：既存の端末内保存向け説明は試作のみ。Neon 保存に応じた説明と保護の実装が必要。

### 検証

- [ ] R1-030 対応環境で基本操作と入力方式を確認する @KMC-Y-Kimura ([#32](https://github.com/suzukihinata-dev/tenote/issues/32))
  - 完了条件：R1-010 の対象環境で日本語入力、編集、貼り付け、保存を確認し、結果と未確認環境を記録する。
- [ ] R1-031 編集時の性能を測定する @suzukihinata-dev ([#33](https://github.com/suzukihinata-dev/tenote/issues/33))
  - 完了条件：R1-010 で定めた条件で測定し、結果と目標の達否を記録する。未達の場合は対応をタスク化する。
  - 状況：画面描画を含まない内部処理の探索的な測定と複製処理の改善を実施。条件・結果と限界は [性能確認メモ](PERFORMANCE-EXPLORATION.md) に記録。R1-010 決定後の正式測定は未実施。
- [ ] R1-032 要件定義書の受け入れ確認を実施する @suzukihinata-dev ([#34](https://github.com/suzukihinata-dev/tenote/issues/34))
  - 完了条件：要件の未決定事項を確認条件に反映し、作成から編集、表示、保存・再読み込み、保存失敗、削除まで確認して結果を記録する。
