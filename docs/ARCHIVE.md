# 完了済みタスク

- [x] R1-021 入力速度や入力元が不明な範囲の表示を実装する @suzukihinata-dev ([#23](https://github.com/suzukihinata-dev/tenote/issues/23))
  - 区分ごとの文字と色を [入力属性の表示](https://github.com/suzukihinata-dev/tenote/blob/e4046105eeeb264b412525a3212e50324106f09a/docs/ATTRIBUTE-DISPLAY.md) に定め、範囲の一覧と凡例を同じ定義から組み立てる。最初の入力、長い中断後、貼り付け・削除・元に戻すの直後、キー操作と一致しない挿入、変換の確定、時刻を取得できない入力、特定できなかった編集、属性のない文書が推測せず不明表示になることをブラウザで確認。OS の日本語入力エンジンと音声入力での確認は R1-030。
- [x] R1-022 表示の凡例と限界の説明を実装する @suzukihinata-dev ([#24](https://github.com/suzukihinata-dev/tenote/issues/24))
  - 表示の限界（執筆者や心情の証明ではないこと、人が書いたか AI が生成したかの判定ではないこと）、範囲ごとの表示、凡例を未入力のときから画面に示す。凡例と範囲の色と文字の対応、強制された配色で全ての文字が同じ色になっても文字で区分を確認できることをブラウザで確認。各色の白地に対するコントラスト比は計算で確認。色同士の見分けやすさと実際の画面の読みやすさは未確認。
- [x] R1-023 本文編集時に変更されていない範囲の属性を維持する @suzukihinata-dev ([#25](https://github.com/suzukihinata-dev/tenote/issues/25))
  - 新規文書の編集画面で、選択範囲を直接入力・複数行の貼り付け・改行・入力元を特定しない挿入で置き換え、選択範囲を削除して入力した際に、前後の属性と表示が保たれ、置換部分に操作に応じた属性が付くことをブラウザで確認。元に戻す・やり直しでも本文と属性を一体で戻す。保存済み文書を開いてからの同じ確認は R1-024。
- [x] R1-035 編集画面の基本操作と表示の確認をキーボードで行えるようにする @suzukihinata-dev ([#55](https://github.com/suzukihinata-dev/tenote/issues/55))
  - R1-028 のうち保存・削除以外の部分。ログイン後に「新しい文書」へ、新規文書の作成後に本文へ、ログアウト後にログイン欄の最初の入力欄へフォーカスを移す。マウスを使わずに作成・編集・元に戻す・やり直し・表示の確認・テキストの書き出し・破棄の確認・ログアウトと再ログインができることを実ブラウザで確認。保存・削除のキーボード対応は R1-028 で R1-024・R1-027 の後に確認する。スクリーンリーダーでの読み上げは未確認。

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
- [x] R1-009 詳細な操作履歴の保存と再生の要否を決める @suzukihinata-dev ([#11](https://github.com/suzukihinata-dev/tenote/issues/11))
  - 初期版は収集・保存・再生しない。[詳細な操作履歴の方針](https://github.com/suzukihinata-dev/tenote/blob/45f828d8072bfa40ab321b8b9cf89ac7a9bc10d0/docs/HISTORY-POLICY.md) に、表示用の属性との区別、編集中の一時的な履歴（メモリ上・最大100件・非永続）、収集する場合に決める項目（目的・粒度・保存期間・説明・削除方法）を記載。編集と元に戻す・やり直しのどの状態も文書と範囲は契約の項目だけでできていることを自動テストで確認。

- [x] R1-001 TASK.mdの記述規約を整える @suzukihinata-dev
- [x] R1-002 完了済みタスクをARCHIVE.mdへ移行する @suzukihinata-dev
- [x] R1-003 tenoteの要件定義書を作成する @suzukihinata-dev
- [x] R1-004 要件定義書からタスクを書き出す @suzukihinata-dev
- [x] R1-033 タスクに対応するIssueとサブIssueを作成して紐づける @suzukihinata-dev
