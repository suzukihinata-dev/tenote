# 完了済みタスク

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
- [x] R1-001 TASK.mdの記述規約を整える @suzukihinata-dev
- [x] R1-002 完了済みタスクをARCHIVE.mdへ移行する @suzukihinata-dev
- [x] R1-003 tenoteの要件定義書を作成する @suzukihinata-dev
- [x] R1-004 要件定義書からタスクを書き出す @suzukihinata-dev
- [x] R1-033 タスクに対応するIssueとサブIssueを作成して紐づける @suzukihinata-dev
