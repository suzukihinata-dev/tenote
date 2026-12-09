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

### フィード・記事公開への画面刷新

親 Issue: [#118](https://github.com/suzukihinata-dev/tenote/issues/118)。公開設定した記事は誰でも閲覧でき、トピックは投稿時に付ける自由タグを使う。担当者は @suzukihinata-dev。

- [ ] R1-047 公開記事・プロフィール・画面遷移の仕様を決定する @suzukihinata-dev ([#119](https://github.com/suzukihinata-dev/tenote/issues/119))
  - 先行作業：なし。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-048 公開記事の保存と公開状態を実装する @suzukihinata-dev ([#120](https://github.com/suzukihinata-dev/tenote/issues/120))
  - 先行作業：R1-047。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-049 公開記事の一覧・詳細 API を実装する @suzukihinata-dev ([#121](https://github.com/suzukihinata-dev/tenote/issues/121))
  - 先行作業：R1-047、R1-048。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-050 自由タグの保存・公開集計と絞り込みを実装する @suzukihinata-dev ([#122](https://github.com/suzukihinata-dev/tenote/issues/122))
  - 先行作業：R1-047、R1-048、R1-049。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-051 プロフィールの保存と公開取得を実装する @suzukihinata-dev ([#123](https://github.com/suzukihinata-dev/tenote/issues/123))
  - 先行作業：R1-047。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-052 画面遷移と共通ヘッダーを整える @suzukihinata-dev ([#124](https://github.com/suzukihinata-dev/tenote/issues/124))
  - 先行作業：R1-047。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-053 フィードに公開記事カードを表示する @suzukihinata-dev ([#125](https://github.com/suzukihinata-dev/tenote/issues/125))
  - 先行作業：R1-049、R1-051、R1-052。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-054 ヘッダーの記事検索を実装する @suzukihinata-dev ([#126](https://github.com/suzukihinata-dev/tenote/issues/126))
  - 先行作業：R1-047、R1-049、R1-052。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-055 タグごとのサイドバーを実装する @suzukihinata-dev ([#127](https://github.com/suzukihinata-dev/tenote/issues/127))
  - 先行作業：R1-047、R1-050、R1-052、R1-053。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-056 公開記事の閲覧画面を実装する @suzukihinata-dev ([#128](https://github.com/suzukihinata-dev/tenote/issues/128))
  - 先行作業：R1-047、R1-049、R1-051、R1-052。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-057 記事執筆画面と公開操作を整える @suzukihinata-dev ([#129](https://github.com/suzukihinata-dev/tenote/issues/129))
  - 先行作業：R1-047、R1-048、R1-050、R1-052。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-058 プロフィール設定とアカウント画面を整える @suzukihinata-dev ([#130](https://github.com/suzukihinata-dev/tenote/issues/130))
  - 先行作業：R1-047、R1-051、R1-052。詳細な完了条件と確認方法は Issue を参照。
- [ ] R1-059 フィードから公開・閲覧まで受け入れ確認を行う @suzukihinata-dev ([#131](https://github.com/suzukihinata-dev/tenote/issues/131))
  - 先行作業：R1-047〜R1-058。詳細な完了条件と確認方法は Issue を参照。

- [ ] R1-044 ヘッダーから機能画面を切り替える @suzukihinata-dev ([#107](https://github.com/suzukihinata-dev/tenote/issues/107))
  - 完了条件：文書、入力の特徴、保存・アカウントなどを切り替えられ、未保存の編集を保持し、キーボード操作を検証する。

- [ ] R1-043 画面の階層と文書操作の見やすさを改善する @suzukihinata-dev ([#105](https://github.com/suzukihinata-dev/tenote/issues/105))
  - 完了条件：画面幅に応じた表示、主操作の整理、文書の識別情報と入力表示の説明を整え、既存操作を検証する。

- [ ] R1-034 並行開発の担当分担と共通基盤を整える @suzukihinata-dev ([#35](https://github.com/suzukihinata-dev/tenote/issues/35))
  - 状況：契約書・開発ガイド・起動確認用基盤を作成。KMC-Y-Kimura の GitHub Issue 担当者設定は権限上未完了。

`REQUIREMENTS.md` は草案。Neon 保存、手動保存、共有、詳細な操作履歴の非保存と [入力速度の暫定案](INPUT_SPEED_DRAFT.md) を初期方針とする。利用者の承認を受け、Vercel API 版を本番公開し、Neon の本番スキーマ、認証・保存・共有・削除後720時間の復元、本番でのアカウント削除を確認済み。Neon 本番プロジェクトの復元用変更履歴は6時間。Neon 公開文書はデータバックアップを30日保持とするが、個別削除後のバックアップ消去時期や復旧保証、認証情報回復は未確定または未実装。既定のローカルビルドはログイン不要で、ブラウザ内 (IndexedDB) に保存する。

親Issue：[要件と設計方針](https://github.com/suzukihinata-dev/tenote/issues/1)・[文書の作成と編集](https://github.com/suzukihinata-dev/tenote/issues/2)・[入力の特徴の表示](https://github.com/suzukihinata-dev/tenote/issues/3)・[文書の保存と管理](https://github.com/suzukihinata-dev/tenote/issues/4)・[操作性とデータ保護](https://github.com/suzukihinata-dev/tenote/issues/5)・[動作と性能の検証](https://github.com/suzukihinata-dev/tenote/issues/6)。各タスクは対応するサブIssueへリンクしている。

担当は作業予定であり、着手済みを意味しない。KMC-Y-Kimura は入力画面・表示、suzukihinata-dev はデータ処理・保存を中心に担当する。GitHub上の KMC-Y-Kimura の担当者設定は、現在リポジトリで割り当て可能な状態でないため未反映。

### 検証

- [ ] R1-031 編集時の性能を測定する @suzukihinata-dev ([#33](https://github.com/suzukihinata-dev/tenote/issues/33))
  - 完了条件：R1-010 で定めた条件で測定し、結果と目標の達否を記録する。未達の場合は対応をタスク化する。
  - 状況：10万文字の実編集部品で先頭・中央・末尾の英数字挿入・削除を各100回測定。ブラウザーの入力イベントから次の描画までの記録では95パーセンタイル64〜72ms、欠測0件、100ms超0件。実際の日本語入力機能は確認済みだが、確定入力の性能100回測定は未実施のため、正式な達否判定は未完了。条件・結果・限界は [性能確認メモ](PERFORMANCE-EXPLORATION.md) に記録。
  - 2026-12-08 利用者指示：アプリ全体の完成を優先し、性能試験は一部を省略してよい。実際の日本語入力の100回性能測定は優先順位を下げ、他のアプリ機能・本番準備を先に進める。100回計測の試行は11回分の記録後に安定して続行できず中断し、達否判定には用いない。機能面の日本語入力確認は [対応環境での確認](ENVIRONMENT-VERIFICATION.md) に記録済み。
