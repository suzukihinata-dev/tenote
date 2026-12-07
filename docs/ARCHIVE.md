# 完了済みタスク

- [x] R1-008 入力方式ごとの属性の扱いを検証して決める @KMC-Y-Kimura @suzukihinata-dev ([#10](https://github.com/suzukihinata-dev/tenote/issues/10))
  - Zen・Google 日本語入力での変換・取消しと貼り付け、および Chrome の自動操作による複数行貼り付けを確認し、入力元・速度の扱いを [観測記録](https://github.com/suzukihinata-dev/tenote/blob/d83b02ac98db071a3354ee43fb7454cda5494ddb/docs/INPUT-METHOD-OBSERVATION.md) に記載。音声入力および Chrome・macOS 標準日本語入力による変換の実機確認は利用者の指示で今回はスキップし、未検証。実際の編集画面での属性維持は R1-017・R1-023・R1-030 で確認する。
- [x] R1-005 初期版の利用目的と対象範囲を決める @KMC-Y-Kimura @suzukihinata-dev ([#7](https://github.com/suzukihinata-dev/tenote/issues/7))
  - [要件定義書](https://github.com/suzukihinata-dev/tenote/blob/d83b02ac98db071a3354ee43fb7454cda5494ddb/docs/REQUIREMENTS.md) に共有・提示を重視する優先順位と初期版の機能範囲を記載。
- [x] R1-010 対応環境と性能目標を決める @KMC-Y-Kimura @suzukihinata-dev ([#12](https://github.com/suzukihinata-dev/tenote/issues/12))
  - 対象環境・基準端末・操作・測定方法と、利用者が承認した 10 万文字・95% が 100 ms 以内の目標を [要件定義書](https://github.com/suzukihinata-dev/tenote/blob/d83b02ac98db071a3354ee43fb7454cda5494ddb/docs/REQUIREMENTS.md) に記載。実測と達否は R1-031 で確認する。
- [x] R1-012 共有・証明に必要な信頼性を検討する @KMC-Y-Kimura @suzukihinata-dev ([#14](https://github.com/suzukihinata-dev/tenote/issues/14))
  - 共有範囲・閲覧権限・停止と取得済みコピーの扱い、本人確認・改ざん検知の範囲を [要件定義書](https://github.com/suzukihinata-dev/tenote/blob/d83b02ac98db071a3354ee43fb7454cda5494ddb/docs/REQUIREMENTS.md) に記載。安全な実装と実環境検証は未完了。
- [x] R1-013 書き出し機能の要否を決める @KMC-Y-Kimura @suzukihinata-dev ([#15](https://github.com/suzukihinata-dev/tenote/issues/15))
  - 初期版の UTF-8 テキスト書き出しを採用し、本文以外の入力属性等を含めない方針を [要件定義書](https://github.com/suzukihinata-dev/tenote/blob/d83b02ac98db071a3354ee43fb7454cda5494ddb/docs/REQUIREMENTS.md) に記載。

- [x] R1-001 TASK.mdの記述規約を整える @suzukihinata-dev
- [x] R1-002 完了済みタスクをARCHIVE.mdへ移行する @suzukihinata-dev
- [x] R1-003 tenoteの要件定義書を作成する @suzukihinata-dev
- [x] R1-004 要件定義書からタスクを書き出す @suzukihinata-dev
- [x] R1-033 タスクに対応するIssueとサブIssueを作成して紐づける @suzukihinata-dev
