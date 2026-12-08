# 文章処理

入力属性や編集操作など、画面や保存先に依存しない処理を置く。共通の文書・範囲の型は `src/contracts/document.ts` を参照。

## 置換と属性

`replaceText(document, start, end, text, attribute)` は、`start` を含み `end` を含まない範囲を文字列に置換した新しい文書を返す。位置は JavaScript と同じ UTF-16 コード単位。元の文書は変更しない。置換されなかった部分の属性を保ち、追加文字に渡された属性を設定する。削除時の追加文字は空文字にする。範囲不正や直接入力以外に不明以外の速度を指定した場合は例外を返す。

```ts
const edited = replaceText(document, 1, 3, "貼付", { kind: "pasted", speed: "unknown" });
```

この関数は編集操作の発生源や範囲をブラウザから判定しない。呼び出し側は確実に取得できた操作を渡し、確定できない入力元・速度を推測しないこと。既存の文書は共通契約の範囲条件を満たす必要がある。

## 編集中の履歴

`new DocumentHistory(document)` は文書単位の履歴を作成する。`snapshot()` で独立した現在状態を取得し、`apply(edited)` で新しい状態を登録する。`undo()` / `redo()` は復元した文書を返し、操作できない場合は `null` を返す。履歴は最大100件で、メモリ内のみで保持する。別 ID の文書や範囲外などの不正な属性を適用しようとすると例外を返し、それまでの履歴を維持する。

```ts
const history = new DocumentHistory(document);
history.apply(replaceText(history.snapshot(), 0, 0, "あ", { kind: "unknown", speed: "unknown" }));
const previous = history.undo();
```

このクラス自体は入力画面や IME のイベントを扱わない。アプリ側では `src/ui/editor/editor-session-prototype.ts` が編集部品と接続し、元に戻す・やり直す操作で文書と属性を一緒に戻す。接続後の確認範囲は [完了タスク](../../docs/ARCHIVE.md) の R1-017、R1-019、R1-023 を参照。

## 画面からの編集操作

`EditOperationSession` は、画面が観測した操作と `DocumentHistory` をつなぐ。`apply(before, after, edit)` には操作前後の本文と、範囲・挿入文字・入力属性を確定できた場合の置換を渡す。操作前の本文が現在の状態と異なる場合や、置換の結果が操作後の本文と一致しない場合は拒否して履歴を維持する。範囲を確定できない場合は `edit` に `null` を渡し、本文を反映したうえで全範囲を不明として扱う。同じ文字列を貼り直した場合など、本文が変わらなくても属性が変われば履歴に記録する。`undo()` / `redo()` は本文と属性をまとめて復元する。

この処理は範囲や入力元を自動判定しない。アプリ側の `src/ui/editor/editor-view.ts` がブラウザーの編集イベントから判定できた置換範囲を渡し、判定できない変更は `null` として属性を不明にする。`src/ui/editor/editor-session-prototype.ts` は IME の変換中に文書を書き換えず、確定後に選択範囲を置換し、キーボードとブラウザーの履歴操作をこの履歴へ接続する。タイトルと保存状態の管理は呼び出し側が行う。IME や入力方式ごとの確認範囲は [観測記録](../../docs/INPUT-METHOD-OBSERVATION.md)、[完了タスク](../../docs/ARCHIVE.md)、[残作業](../../docs/TASK.md) を参照。
