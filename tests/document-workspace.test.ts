import "fake-indexeddb/auto";
import { test } from "node:test";
import { strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { HTMLButtonElement as HappyButton } from "happy-dom";
import { DocumentWorkspace } from "../src/ui/documents/document-workspace.ts";
import { IndexedDbDocumentRepository } from "../src/infrastructure/indexeddb-document-repository.ts";
import { MemoryDocumentRepository } from "../src/infrastructure/memory-document-repository.ts";
import type { Result, TenoteDocument } from "../src/contracts/document.ts";
import type { CheckedDeleteResult } from "../src/core/checked-document-repository.ts";

const delay = () => new Promise((resolve) => setTimeout(resolve, 10));

test("一覧、保存、再編集、削除を保存先と結び、未保存時の切り替えを確認する", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const repo = new IndexedDbDocumentRepository("workspace-test");
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  let nextId = 0;
  let allowDiscard = false;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => String(++nextId), now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => allowDiscard,
    mountEditor(_root, state, onChange) {
      current = state.document;
      change = onChange;
      return { update(next) { current = next.document; }, destroy() { current = null; change = null; } };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  await workspace.refresh();
  button("新しい文書").click();
  change!({ ...current!, title: "一つ目", text: "文", spans: [{ start: 0, end: 1, kind: "typed", speed: "fast" }] });
  button("新しい文書").click();
  strictEqual(current!.id, "1");
  button("保存").click();
  await delay();
  strictEqual(root.textContent?.includes("保存しました"), true);
  button("新しい文書").click();
  change!({ ...current!, title: "二つ目", text: "二" });
  button("保存").click();
  await delay();
  strictEqual((await repo.list()).ok, true);
  button("一つ目").click();
  await delay();
  strictEqual(current!.text, "文");
  strictEqual(current!.spans[0].speed, "fast");
  change!({ ...current!, text: "変更" });
  button("二つ目").click();
  await delay();
  strictEqual(current!.id, "1");
  allowDiscard = true;
  button("二つ目").click();
  await delay();
  strictEqual(current!.id, "2");
  root.querySelector<HappyButton>('[aria-label="「一つ目」を削除"]')!.click();
  button("削除する").click();
  await delay();
  strictEqual((await repo.get("1")).ok, false);
  strictEqual(current!.id, "2");
  await window.happyDOM.close();
});

test("読み込み中の編集を失わず、削除中の編集も未保存として残す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const doc: TenoteDocument = { id: "1", title: "文書", text: "A", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
  let finishGet: ((value: Result<TenoteDocument>) => void) | null = null;
  let finishDelete: ((value: CheckedDeleteResult) => void) | null = null;
  class SlowRepository extends MemoryDocumentRepository {
    override async get(): Promise<Result<TenoteDocument>> { return new Promise((resolve) => { finishGet = resolve; }); }
    override async deleteIfUnchanged(): Promise<CheckedDeleteResult> { return new Promise((resolve) => { finishDelete = resolve; }); }
  }
  const repo = new SlowRepository();
  await repo.save(doc);
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "new", now: () => doc.updatedAt, confirmDiscard: () => true,
    mountEditor(_root, state, onChange) {
      current = state.document; change = onChange;
      return { update(next) { current = next.document; }, destroy() { current = null; } };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  await workspace.refresh();
  button("新しい文書").click();
  button("文書").click();
  change!({ ...current!, text: "読込中の変更" });
  finishGet!({ ok: true, value: doc });
  await delay();
  strictEqual(current!.text, "読込中の変更");
  strictEqual(root.textContent?.includes("切り替えませんでした"), true);
  button("文書").click();
  finishGet!({ ok: true, value: doc });
  await delay();
  root.querySelector<HappyButton>('[aria-label="「文書」を削除"]')!.click();
  button("削除する").click();
  change!({ ...current!, text: "削除中の変更" });
  finishDelete!({ ok: true, value: undefined });
  await delay();
  strictEqual(current!.text, "削除中の変更");
  strictEqual(root.textContent?.includes("削除中の編集は未保存"), true);
  await window.happyDOM.close();
});

test("一覧取得に失敗したら再試行でき、未保存の文書がある間は画面終了を警告する", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  class UnavailableOnce extends MemoryDocumentRepository {
    attempts = 0;
    override async list(): Promise<Result<TenoteDocument[]>> {
      if (++this.attempts === 1) return { ok: false, error: "unavailable" };
      return super.list();
    }
  }
  const repo = new UnavailableOnce();
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "1", now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => false,
    mountEditor() { return { update() {}, destroy() {} }; },
  });
  await workspace.refresh();
  strictEqual(root.textContent?.includes("一覧を読み込めませんでした"), true);
  Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "一覧の読み込みを再試行")!.click();
  await delay();
  strictEqual(root.textContent?.includes("一覧を読み込めませんでした"), false);
  Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "新しい文書")!.click();
  strictEqual(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })), false);
  workspace.destroy();
  strictEqual(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })), true);
  await window.happyDOM.close();
});

test("削除前に開始した一覧取得が遅れても削除済み文書を再表示しない", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const doc: TenoteDocument = { id: "1", title: "古い一覧", text: "A", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
  let deferred = false;
  let finishList: ((value: Result<TenoteDocument[]>) => void) | null = null;
  class SlowList extends MemoryDocumentRepository {
    override async list(): Promise<Result<TenoteDocument[]>> {
      if (deferred) return new Promise((resolve) => { finishList = resolve; });
      return super.list();
    }
  }
  const repo = new SlowList();
  await repo.save(doc);
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "2", now: () => doc.updatedAt, confirmDiscard: () => true,
    mountEditor() { return { update() {}, destroy() {} }; },
  });
  await workspace.refresh();
  deferred = true;
  const stale = workspace.refresh();
  root.querySelector<HappyButton>('[aria-label="「古い一覧」を削除"]')!.click();
  Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "削除する")!.click();
  await delay();
  finishList!({ ok: true, value: [doc] });
  await stale;
  strictEqual(root.textContent?.includes("古い一覧"), false);
  workspace.destroy();
  await window.happyDOM.close();
});

test("削除中は保存を開始できず、削除中の編集は削除後に保存できる", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const doc: TenoteDocument = { id: "1", title: "文書", text: "A", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
  let finishDelete: (() => Promise<void>) | null = null;
  class SlowDelete extends MemoryDocumentRepository {
    override async deleteIfUnchanged(expected: TenoteDocument): Promise<CheckedDeleteResult> {
      return new Promise((resolve) => {
        finishDelete = async () => resolve(await super.deleteIfUnchanged(expected));
      });
    }
  }
  const repo = new SlowDelete();
  await repo.save(doc);
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "new", now: () => doc.updatedAt, confirmDiscard: () => true,
    mountEditor(_root, state, onChange) {
      current = state.document;
      change = onChange;
      return { update(next) { current = next.document; }, destroy() { current = null; } };
    },
  });
  await workspace.refresh();
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  button("文書").click();
  await delay();
  root.querySelector<HappyButton>('[aria-label="「文書」を削除"]')!.click();
  button("削除する").click();
  change!({ ...current!, text: "削除中に編集" });
  strictEqual(button("保存").disabled, true);
  button("保存").click();
  strictEqual((await repo.get("1")).ok, true);
  await finishDelete!();
  await delay();
  strictEqual((await repo.get("1")).ok, false);
  strictEqual(button("保存").disabled, false);
  button("保存").click();
  await delay();
  const result = await repo.get("1");
  strictEqual(result.ok && result.value.text, "削除中に編集");
  workspace.destroy();
  await window.happyDOM.close();
});

test("古い編集画面から遅れて届いた変更で新しい文書を上書きしない", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let current: TenoteDocument | null = null;
  const callbacks: ((document: TenoteDocument) => void)[] = [];
  let id = 0;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, new MemoryDocumentRepository(), {
    createId: () => String(++id), now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => true,
    mountEditor(_root, state, onChange) {
      current = state.document;
      callbacks.push(onChange);
      return { update(next) { current = next.document; }, destroy() {} };
    },
  });
  await workspace.refresh();
  const create = () => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "新しい文書")!.click();
  create();
  const previous = current!;
  create();
  callbacks[0]({ ...previous, text: "遅れて届いた変更" });
  strictEqual(current!.id, "2");
  strictEqual(current!.text, "");
  workspace.destroy();
  callbacks[1]({ ...current!, text: "破棄後の変更" });
  await window.happyDOM.close();
});

test("保存競合時に属性を含む編集を別文書として退避できる", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const original: TenoteDocument = { id: "1", title: "元文書", text: "元", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
  const repo = new MemoryDocumentRepository();
  await repo.save(original);
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "copy-1", now: () => original.updatedAt, confirmDiscard: () => true,
    mountEditor(_root, state, onChange) {
      current = state.document;
      change = onChange;
      return { update(next) { current = next.document; }, destroy() { current = null; } };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  await workspace.refresh();
  button("元文書").click();
  await delay();
  change!({ ...current!, text: "編集", spans: [{ start: 0, end: 2, kind: "pasted", speed: "unknown" }] });
  await repo.save({ ...original, text: "別" });
  button("保存").click();
  await delay();
  strictEqual(button("別の文書として保存").hidden, false);
  button("別の文書として保存").click();
  await delay();
  const copy = await repo.get("copy-1");
  strictEqual(copy.ok && copy.value.text, "編集");
  strictEqual(copy.ok && copy.value.spans[0].kind, "pasted");
  strictEqual(root.textContent?.includes("元文書の編集は未保存"), true);
  strictEqual(current!.id, original.id);
  strictEqual(current!.text, "編集");
  const savedOriginal = await repo.get(original.id);
  strictEqual(savedOriginal.ok && savedOriginal.value.text, "別");
  workspace.destroy();
  await window.happyDOM.close();
});
