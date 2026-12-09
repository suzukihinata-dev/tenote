import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { DocumentSession } from "../src/core/document-session.ts";
import { MemoryDocumentRepository } from "../src/infrastructure/memory-document-repository.ts";
import type { Result, TenoteDocument } from "../src/contracts/document.ts";
import type { CheckedSaveResult } from "../src/core/checked-document-repository.ts";

const document: TenoteDocument = { id: "1", title: "題", text: "文", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };

test("保存で得た版を公開操作に渡し、その後の編集でも維持する", async () => {
  class Versioned extends MemoryDocumentRepository {
    override async saveIfUnchanged(doc: TenoteDocument): Promise<CheckedSaveResult> {
      return { ok: true, value: { ...doc, storageVersion: "0" } };
    }
  }
  const session = new DocumentSession(new Versioned());
  session.setDocument(document, true);
  await session.save();
  strictEqual(session.snapshot().document?.storageVersion, "0");
  session.update({ ...document, text: "変更" });
  strictEqual(session.snapshot().document?.storageVersion, "0");
  session.markDeleted(document.id);
  strictEqual(session.snapshot().document?.storageVersion, undefined);
});

test("保存失敗は未保存のまま通知し、再試行できる", async () => {
  class FailOnce extends MemoryDocumentRepository {
    failed = false;
    override async saveIfUnchanged(doc: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
      if (!this.failed) { this.failed = true; return { ok: false, error: "unavailable" }; }
      return super.saveIfUnchanged(doc, expected);
    }
  }
  const session = new DocumentSession(new FailOnce());
  session.setDocument(document, true);
  deepStrictEqual(await session.save(), { ok: false, error: "unavailable" });
  strictEqual(session.snapshot().isDirty, true);
  strictEqual(session.snapshot().saveStatus, "error");
  strictEqual((await session.save()).ok, true);
  strictEqual(session.snapshot().saveStatus, "saved");
  strictEqual(session.snapshot().isDirty, false);
});

test("保存中の追加編集は保存済みとせず、別文書の状態に古い結果を反映しない", async () => {
  let finish: ((result: Result<TenoteDocument>) => void) | undefined;
  class Deferred extends MemoryDocumentRepository {
    override async saveIfUnchanged(): Promise<CheckedSaveResult> {
      return new Promise((resolve) => { finish = resolve; });
    }
  }
  const session = new DocumentSession(new Deferred());
  session.setDocument(document, true);
  const pending = session.save();
  strictEqual(session.snapshot().saveStatus, "saving");
  session.update({ ...document, text: "新しい文" });
  finish!({ ok: true, value: document });
  await pending;
  strictEqual(session.snapshot().isDirty, true);
  strictEqual(session.snapshot().saveStatus, "idle");
  strictEqual(session.snapshot().document?.text, "新しい文");
  const another = session.save();
  session.setDocument({ ...document, id: "2" });
  finish!({ ok: true, value: document });
  await another;
  strictEqual(session.snapshot().document?.id, "2");
  strictEqual(session.snapshot().saveStatus, "idle");
});

test("編集状態は呼び出し側や取得した状態の変更から独立する", async () => {
  const repo = new MemoryDocumentRepository();
  const session = new DocumentSession(repo);
  const input: TenoteDocument = { ...document, text: "ab", spans: [{ start: 0, end: 1, kind: "typed", speed: "fast" }] };
  session.setDocument(input, true);
  input.spans[0].speed = "slow";
  strictEqual(session.snapshot().document?.spans[0].speed, "fast");
  const output = session.snapshot();
  output.document!.spans[0].end = 2;
  strictEqual(session.snapshot().document?.spans[0].end, 1);
  const next = session.snapshot().document!;
  session.update(next);
  next.spans[0].speed = "slow";
  strictEqual(session.snapshot().document?.spans[0].speed, "fast");
  await session.save();
  const stored = await repo.get("1");
  strictEqual(stored.ok && stored.value.spans[0].speed, "fast");
});

test("別の編集者が先に保存したときは未保存の内容を保持する", async () => {
  const repo = new MemoryDocumentRepository();
  await repo.save(document);
  const first = new DocumentSession(repo);
  const second = new DocumentSession(repo);
  first.setDocument(document);
  second.setDocument(document);
  first.update({ ...document, text: "先の編集" });
  second.update({ ...document, text: "後の編集" });
  strictEqual((await first.save()).ok, true);
  deepStrictEqual(await second.save(), { ok: false, error: "conflict" });
  strictEqual(second.snapshot().document?.text, "後の編集");
  strictEqual(second.snapshot().isDirty, true);
  strictEqual(second.snapshot().saveStatus, "error");
  const saved = await repo.get(document.id);
  strictEqual(saved.ok && saved.value.text, "先の編集");
});

test("保存中の編集を次の保存で正しい基準と比較する", async () => {
  let finish: (() => void) | undefined;
  class Deferred extends MemoryDocumentRepository {
    override async saveIfUnchanged(doc: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
      await new Promise<void>((resolve) => { finish = resolve; });
      return super.saveIfUnchanged(doc, expected);
    }
  }
  const repo = new Deferred();
  const session = new DocumentSession(repo);
  session.setDocument(document, true);
  const pending = session.save();
  session.update({ ...document, text: "保存中の追加" });
  finish!();
  strictEqual((await pending).ok, true);
  strictEqual(session.snapshot().isDirty, true);
  const next = session.save();
  finish!();
  strictEqual((await next).ok, true);
  const saved = await repo.get(document.id);
  strictEqual(saved.ok && saved.value.text, "保存中の追加");
  strictEqual(session.snapshot().isDirty, false);
});

test("競合した編集を属性ごと別文書へ保存し、元文書の状態を維持する", async () => {
  const repo = new MemoryDocumentRepository();
  const original: TenoteDocument = { ...document, text: "元", spans: [{ start: 0, end: 1, kind: "typed", speed: "fast" }] };
  await repo.save(original);
  const session = new DocumentSession(repo);
  session.setDocument(original);
  session.update({ ...original, text: "編", spans: [{ start: 0, end: 1, kind: "pasted", speed: "unknown" }] });
  await repo.save({ ...original, text: "別" });
  deepStrictEqual(await session.save(), { ok: false, error: "conflict" });
  const result = await session.saveCopy("copy-1", "2026-01-02T00:00:00.000Z");
  strictEqual(result.ok, true);
  const copy = await repo.get("copy-1");
  strictEqual(copy.ok && copy.value.text, "編");
  deepStrictEqual(copy.ok && copy.value.spans, [{ start: 0, end: 1, kind: "pasted", speed: "unknown" }]);
  strictEqual(copy.ok && copy.value.title, "題（コピー）");
  const originalSaved = await repo.get(original.id);
  strictEqual(originalSaved.ok && originalSaved.value.text, "別");
  strictEqual(session.snapshot().document?.id, original.id);
  strictEqual(session.snapshot().isDirty, true);
  deepStrictEqual(await session.save(), { ok: false, error: "conflict" });
  deepStrictEqual(await session.saveCopy("copy-1", original.updatedAt), { ok: false, error: "conflict" });
  strictEqual(session.snapshot().document?.text, "編");
});

test("別文書として保存中に編集しても保存時点と現在の内容を区別する", async () => {
  let finish: (() => void) | undefined;
  class Deferred extends MemoryDocumentRepository {
    override async saveIfUnchanged(doc: TenoteDocument, expected: TenoteDocument | null): Promise<CheckedSaveResult> {
      await new Promise<void>((resolve) => { finish = resolve; });
      return super.saveIfUnchanged(doc, expected);
    }
  }
  const repo = new Deferred();
  const session = new DocumentSession(repo);
  session.setDocument(document, true);
  const pending = session.saveCopy("copy-1", document.updatedAt);
  session.update({ ...document, text: "保存中の追加" });
  finish!();
  strictEqual((await pending).ok, true);
  const copy = await repo.get("copy-1");
  strictEqual(copy.ok && copy.value.text, "文");
  strictEqual(session.snapshot().document?.text, "保存中の追加");
  strictEqual(session.snapshot().isDirty, true);
});

test("未変更の文書をコピーしても元文書を未保存にしない", async () => {
  const repo = new MemoryDocumentRepository();
  await repo.save(document);
  const session = new DocumentSession(repo);
  session.setDocument(document);
  strictEqual((await session.saveCopy("copy-1", document.updatedAt)).ok, true);
  strictEqual(session.snapshot().isDirty, false);
  strictEqual(session.snapshot().document?.id, document.id);
});
