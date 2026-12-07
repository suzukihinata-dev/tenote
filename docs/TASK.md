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

`REQUIREMENTS.md` は草案。Neon 保存、手動保存、共有、詳細な操作履歴の非保存と [入力速度の暫定案](INPUT_SPEED_DRAFT.md) を初期方針とする。認証・アクセス制御の詳細や復旧の運用などは引き続き検討する。2026-12-07 から、Neon 保存の設計が決まるまでの間、アプリ本体は暫定でブラウザ内 (IndexedDB) に文書を保存する。

親Issue：[要件と設計方針](https://github.com/suzukihinata-dev/tenote/issues/1)・[文書の作成と編集](https://github.com/suzukihinata-dev/tenote/issues/2)・[入力の特徴の表示](https://github.com/suzukihinata-dev/tenote/issues/3)・[文書の保存と管理](https://github.com/suzukihinata-dev/tenote/issues/4)・[操作性とデータ保護](https://github.com/suzukihinata-dev/tenote/issues/5)・[動作と性能の検証](https://github.com/suzukihinata-dev/tenote/issues/6)。各タスクは対応するサブIssueへリンクしている。

担当は作業予定であり、着手済みを意味しない。KMC-Y-Kimura は入力画面・表示、suzukihinata-dev はデータ処理・保存を中心に担当する。GitHub上の KMC-Y-Kimura の担当者設定は、現在リポジトリで割り当て可能な状態でないため未反映。

### 要件の検討・決定

- [ ] R1-006 文書の保存と復旧の方針を決める @suzukihinata-dev ([#8](https://github.com/suzukihinata-dev/tenote/issues/8))
  - 完了条件：文書数、保存先、保存期間、保存操作・自動保存、障害時の復旧範囲、削除後の復旧可否、アカウント・端末間同期の要否を記載する。
  - 状況：Neon・手動保存・削除後30日の復旧が初期方針。認証・同期・復旧の詳細は未決定。
- [ ] R1-011 文書データの保護方針を決める @suzukihinata-dev ([#13](https://github.com/suzukihinata-dev/tenote/issues/13))
  - 完了条件：保存する項目、外部送信の有無、必要なアクセス制御、通信・保存時の保護、利用者への説明を保存方式に応じて定義する。
  - 状況：Neon 保存に合わせ、外部送信、認証、アクセス制御と保護を再設計する必要がある。

### 初期版の実装候補

- [ ] R1-017 日本語入力の変換と確定を扱う @KMC-Y-Kimura @suzukihinata-dev ([#19](https://github.com/suzukihinata-dev/tenote/issues/19))
  - 対応要件：FR-03。完了条件：変換、候補変更、確定、取り消しで本文と入力属性の対応が崩れない。R1-008 の決定に従う。
  - 状況：変換中の状態と確定・取消しを分離し、ブラウザの自動変換操作で確認。OS の日本語入力エンジンでの検証は未実施。
- [ ] R1-029 決定したデータ保護と利用者への説明を実装する @suzukihinata-dev ([#31](https://github.com/suzukihinata-dev/tenote/issues/31))
  - 完了条件：R1-011 で決めたアクセス制御・保護・説明を実装し、確認結果を記録する。
  - 状況：既存の端末内保存向け説明は試作のみ。Neon 保存に応じた説明と保護の実装が必要。

### 検証

- [ ] R1-030 対応環境で基本操作と入力方式を確認する @suzukihinata-dev ([#32](https://github.com/suzukihinata-dev/tenote/issues/32))
  - 完了条件：R1-010 の対象環境で日本語入力、編集、貼り付け、保存を確認し、結果と未確認環境を記録する。
  - 状況：自動操作で確認した範囲と未確認の環境を [対応環境での確認](ENVIRONMENT-VERIFICATION.md) に記録。OS の日本語入力エンジンによる実機確認は利用者の確認待ち。
- [ ] R1-031 編集時の性能を測定する @suzukihinata-dev ([#33](https://github.com/suzukihinata-dev/tenote/issues/33))
  - 完了条件：R1-010 で定めた条件で測定し、結果と目標の達否を記録する。未達の場合は対応をタスク化する。
  - 状況：画面描画を含まない内部処理の探索的な測定と複製処理の改善を実施。条件・結果と限界は [性能確認メモ](PERFORMANCE-EXPLORATION.md) に記録。R1-010 決定後の正式測定は未実施。
- [ ] R1-032 要件定義書の受け入れ確認を実施する @suzukihinata-dev ([#34](https://github.com/suzukihinata-dev/tenote/issues/34))
  - 完了条件：要件の未決定事項を確認条件に反映し、作成から編集、表示、保存・再読み込み、保存失敗、削除まで確認して結果を記録する。
  - 状況：暫定の保存先と模擬した変換で流れの1〜5を確認し [受け入れ確認の記録](ACCEPTANCE-CHECK.md) に記録。実機での日本語入力の確認 (R1-030) が済んだ後に完了する。
