# インターフェース仕様（初期契約）

## 位置付け

二人が並行して作業するための暫定契約。型の正本は `src/contracts/`。要件定義の未決定事項を確定するものではない。契約を変更するときは双方で Issue 上で相談し、呼び出し側と実装側を同じ変更で更新する。

## 文書と文字属性

`TenoteDocument` は `id`、`title`、`text`、`spans`、`updatedAt` を持つ。`updatedAt` は UTC の ISO 8601 文字列。`TextSpan` は `{ start, end, kind, speed }`。範囲は JavaScript の文字列と同じ UTF-16 コード単位で開始を含み終了を含まない。絵文字等は複数単位になり得る。範囲は `0 <= start < end <= text.length` を満たし、重ならないものとする。属性のない範囲は不明として扱う。`kind` は `typed | pasted | unknown`、`speed` は `slow | medium | fast | unknown`。貼り付けや測定不能の場合の速度は `unknown` とする。境界値・色は共同担当者の [入力速度の暫定案](INPUT_SPEED_DRAFT.md) に合わせる。日本語入力の判定は未決定。各操作時の範囲更新は部品として実装済みだが、編集画面には未接続。

## 関数と結果

`DocumentRepository` は以下の非同期操作を提供する。`Result<T>` は成功時 `{ ok: true, value: T }`、失敗時 `{ ok: false, error: 'not_found' | 'unavailable' | 'invalid_data' }`。`unavailable` は保存先にアクセスできない場合、`invalid_data` は保存内容が契約に違反する場合を想定する。操作が失敗した場合、画面は成功と表示しない。

| 操作 | 引数 | 成功時の `value` | 想定する失敗 |
| --- | --- | --- | --- |
| `list()` | なし | `TenoteDocument[]` | `unavailable` |
| `get(id)` | 文字列ID | `TenoteDocument` | `not_found`, `unavailable` |
| `save(document)` | `TenoteDocument` 全体 | 保存後の `TenoteDocument` | `invalid_data`, `unavailable` |
| `delete(id)` | 文字列ID | `undefined` | `not_found`, `unavailable` |

`save` は同じIDがあれば置換、なければ新規作成する。IDと更新日時の生成元、競合・重複保存の方針は未決定。仮実装 `MemoryDocumentRepository` は入力検証や永続化を実装していない。一方 `IndexedDbDocumentRepository` はブラウザ内の保存部品であり、範囲の整合性を検証して書き込み確定後に成功を返す。契約外の詳細履歴は保存しない。どちらもアプリ画面からの接続は未実装。

文書管理専用の追加インターフェース `CheckedDocumentRepository` は `saveIfUnchanged(document, expected)` と `deleteIfUnchanged(expected)` を提供する。保存時の `expected` は最後に読み込んだか保存した文書で、新規文書は `null`。削除時は一覧で確認した文書を渡す。現在の保存内容と一致しない場合は `conflict` を返し、書き込み・削除を行わない。IndexedDB では比較と操作を同じ読み書き処理で行う。保存中に次の編集があっても、実際に保存した内容を次回比較の基準とし、競合した編集は未保存のまま残す。この追加契約は共有の `DocumentRepository.save` / `delete` を置き換えず、それらの直接呼び出しには競合防止を適用しない。別の保存方式や実際の編集画面への統合時には契約を調整する。

`DocumentSession.saveCopy(id, updatedAt)` は、呼び出し時点の本文・入力属性を新しい ID の文書に保存する。元文書の ID・内容・保存基準は変更しない。既存 ID の指定や保存失敗時は既存文書を上書きしない。保存中の追加編集は元文書の未保存状態として維持する。

IndexedDB の更新日時検証は、秒まで含む UTC の ISO 8601 文字列（`Z` またはゼロの時差付き、秒の小数は任意）を受け付ける。存在しない日付、時差のない日時、UTC 以外の時差を持つ日時は `invalid_data` とする。保存の書き込み要求が成功しても、保存処理全体が中断された場合は `unavailable` を返す。

### 呼び出し例（HTTPではない）

```ts
const result = await repository.get('doc-1');
if (result.ok) console.log(result.value.text);
else console.log(result.error);
```

## API・DB

現時点で HTTP API やサーバーは存在しない。`DocumentRepository` をアプリ内部の呼び出し契約とする。既存の試作保存部品は IndexedDB の `tenote` データベースを使用し、外部送信やユーザー識別を行わない。これは以前の端末内保存案の試作である。現在は Neon 保存を前提とし、サーバー API、認証、アクセス制御、データの移行・復旧を設計・実装する必要がある。

## 画面と状態

初期版の想定遷移は「文書一覧 → 文書編集 → 一覧」。実装済みの画面は起動確認画面のみで、遷移は未実装。`EditorState` は `document`（未選択は `null`）、`isDirty`、`saveStatus` を持つ。編集は `isDirty=true`、保存開始は `saving`、成功は `saved`、失敗は `error` とする。保存中に編集された変更は未保存状態を維持し、それ以外の保存成功時は `isDirty=false` とする。競合時の扱いは未決定。`EditorViewProps` は状態、`onTextChange(text): void`、`onSave(): void` を受け取る予定であり、現在の起動確認画面はこの部品ではない。

## 境界の確認

`npm test` は仮保存先に加え、IndexedDB の模擬環境での保存・取得・一覧・削除と入力速度の境界を確認する。`npm run test:browser` は実ブラウザで仮画面と保存部品の永続化を確認する。日本語入力や実際の編集画面との接続は未検証・未実装。

文書管理側の結合処理 `DocumentWorkspace` は `DocumentRepository` と、編集画面を組み立てる `mountEditor` を受け取る。編集画面は本文と属性を含む文書全体を変更として通知し、管理側は保存状態を `update` で返す。入力画面との正式な接続方法は共同管理の契約と調整が必要であり、現在の `EditorViewProps` を置き換える決定ではない。読み込み中の追加編集を検知した場合は文書切り替えを中止し、削除中の追加編集は未保存の文書として残す。
