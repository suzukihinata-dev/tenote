# インターフェース仕様（初期契約）

## 位置付け

二人が並行して作業するための暫定契約。型の正本は `src/contracts/`。要件定義の未決定事項を確定するものではない。契約を変更するときは双方で Issue 上で相談し、呼び出し側と実装側を同じ変更で更新する。

## 文書と文字属性

`TenoteDocument` は `id`、`title`、`text`、`spans`、`updatedAt` を持つ。`updatedAt` は UTC の ISO 8601 文字列。`TextSpan` は `{ start, end, kind, speed }`。範囲は JavaScript の文字列と同じ UTF-16 コード単位で開始を含み終了を含まない。絵文字等は複数単位になり得る。範囲は `0 <= start < end <= text.length` を満たし、重ならないものとする。属性のない範囲は不明として扱う。`kind` は `typed | pasted | unknown`、`speed` は `slow | medium | fast | unknown`。貼り付けや測定不能の場合の速度は `unknown` とする。境界値・色は共同担当者の [入力速度の暫定案](INPUT_SPEED_DRAFT.md) に合わせる。日本語入力の判定は未決定。各操作時の範囲更新は、編集画面が `EditOperationSession.apply` を通じて呼ぶ。

試作中の HTTP 保存先は、競合検出のため文書に任意項目 `storageVersion` を付ける。取得または保存時点のサーバー側の版を示す文字列であり、本文や入力属性ではない。文書を複製するときは保持し、HTTP の保存本文や書き出しには含めない。新規作成時は基準に使わず、更新・削除時は開いた時点の基準の版を送る。版を確認できない場合は更新しない。

## 関数と結果

`DocumentRepository` は以下の非同期操作を提供する。`Result<T>` は成功時 `{ ok: true, value: T }`、失敗時 `{ ok: false, error: 'not_found' | 'unavailable' | 'invalid_data' }`。`unavailable` は保存先にアクセスできない場合、`invalid_data` は保存内容が契約に違反する場合を想定する。操作が失敗した場合、画面は成功と表示しない。

| 操作 | 引数 | 成功時の `value` | 想定する失敗 |
| --- | --- | --- | --- |
| `list()` | なし | `TenoteDocument[]` | `unavailable` |
| `get(id)` | 文字列ID | `TenoteDocument` | `not_found`, `unavailable` |
| `save(document)` | `TenoteDocument` 全体 | 保存後の `TenoteDocument` | `invalid_data`, `unavailable` |
| `delete(id)` | 文字列ID | `undefined` | `not_found`, `unavailable` |

`save` は同じIDがあれば置換、なければ新規作成する。IDと更新日時の生成元、競合・重複保存の方針は未決定。仮実装 `MemoryDocumentRepository` は入力検証や永続化を実装していない。一方 `IndexedDbDocumentRepository` はブラウザ内の保存部品であり、範囲の整合性を検証して書き込み確定後に成功を返す。契約外の詳細履歴は保存しない。アプリ本体の保存先は版によって異なり、本番（HTTP API 版）は `HttpDocumentRepository`、ログインのないローカル版と Neon Auth 版は `IndexedDbDocumentRepository` を使う（`src/ui/app.ts` の `openWorkspace`）。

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

`DocumentRepository` をアプリ内部の呼び出し契約とし、保存先の実装を差し替える。

- **本番（HTTP API 版）**：Vercel の関数（`api/`、処理の本体は `server/`）が、記事（`api/documents.ts`）・削除した記事の復元・共有（`api/shares.ts`・`api/shared.ts`）・公開記事とタグ（`api/articles.ts`）・プロフィール（`api/profile.ts`）・ユーザー名とパスワードの認証（`api/auth-*.ts`）を提供し、Neon の PostgreSQL に保存する。画面は同一オリジンの Cookie と CSRF トークンで呼び出す（`HttpDocumentRepository`・`HttpSharing`・`HttpPublications`）。記事の削除は削除日時を記録する論理削除で、30 日（720 時間）以内は所有者が復元でき、期限を過ぎた記事は後始末の処理（`api/cleanup.ts`）が削除する。
- **ローカル版・Neon Auth 版**：保存部品は IndexedDB の `tenote` データベースを使い、記事を外部へ送らない。ユーザーの区別はなく、同じブラウザーを使える人は保存した記事を閲覧できる。

画面の動作と確認の手順は [開発ガイド](DEVELOPMENT.md) を参照する。

## 画面と状態

初期版の想定遷移は「文書一覧 → 文書編集 → 一覧」。アプリ本体はこの遷移を実装する（保存先は上の「API・DB」のとおり版によって異なる）。`EditorState` は `document`（未選択は `null`）、`isDirty`、`saveStatus` を持つ。編集は `isDirty=true`、保存開始は `saving`、成功は `saved`、失敗は `error` とする。保存中に編集された変更は未保存状態を維持し、それ以外の保存成功時は `isDirty=false` とする。競合時は保存せず `conflict` を返し、別文書としての保存を案内する。`EditorViewProps` は状態、`onTextChange(text): void`、`onSave(): void` を受け取る。アプリの編集画面はこの部品にタイトルと入力属性を組み合わせたもので、保存は文書管理の保存ボタンと ⌘S / Ctrl+S から行う。

## 境界の確認

`npm test` は仮保存先に加え、IndexedDB の模擬環境での保存・取得・一覧・削除、文書管理と編集の結合、入力速度の境界を確認する。`npm run test:browser` は実ブラウザでアプリ本体の作成・編集・保存・再読み込み・保存失敗・削除と、検証画面での保存部品の永続化を確認する。日本語変換はブラウザの開発者向けプロトコルによる模擬で、OS の入力エンジンによる確認は [対応環境での確認](ENVIRONMENT-VERIFICATION.md) に記録する。

文書管理側の結合処理 `DocumentWorkspace` は `CheckedDocumentRepository` と、編集画面を組み立てる `mountEditor(root, state, onChange, tools)` を受け取る。編集画面は本文と属性を含む文書全体を変更として通知し、管理側は保存状態を `update` で返す。`tools.controls` は編集画面の上部に固定するツールバー（戻る・保存状態・保存、競合時の「別の記事として保存」）で、編集画面は配置を変えない。`tools.actions`（ツールバー右側の並び）と `tools.saveButton` は、編集画面がプレビュー・公開設定・「…」のボタンを保存ボタンの前後に差し込むために渡す。編集画面は任意で `canSave()` を返せ、false の間は管理側は保存を実行しない。保存可否が変わったときは編集画面が `tools.saveabilityChanged()` を呼ぶ。読み込み中の追加編集を検知した場合は文書切り替えを中止し、削除中の追加編集は未保存の文書として残す。`isEditing()` は編集画面を開いているかを返し、別の画面から「記事を書く」で戻るときに開いていた編集画面へ戻すかの判断に使う。未保存の破棄の確認 `confirmDiscard()` は真偽値か Promise を返し（アプリ内の確認ダイアログの結果を待つ）、`showList()` は一覧へ戻れたかを Promise で返す。`onShare(document, opener)` は共有のダイアログを開き、閉じたときにフォーカスを戻す先として押したボタンを受け取る。`onEditingChange(title)` は編集中の記事のタイトル（編集していなければ null）を知らせ、ブラウザーのタブの題名に使う。編集画面のオプションに「入力の特徴」画面への表示先（`attributeRoot`）はない。認証の部品（`mountUsernameAuthPrototype`・`mountAuthView`）は `signOut()` を返し、アカウントのメニューの「ログアウト」から呼ばれる。未保存の確認 `canSignOut` は真偽値か Promise を返す。`mountUsernameAuthPrototype` は任意で `slots`（ログアウトと危険な操作を置く場所。アカウント設定の並び順を呼び出し側で決める）と `hasUnsavedChanges`（アカウント削除の確認の文に、保存していない変更も失われることを足す）を、`mountAuthView` は `logoutSlot` を受け取る。復元画面 `mountRecoveryView` は `reload()` で一覧を読み込み直す。
