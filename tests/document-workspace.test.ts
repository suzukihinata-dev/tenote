import "fake-indexeddb/auto";
import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { Window } from "happy-dom";
import type { HTMLButtonElement as HappyButton } from "happy-dom";
import { DocumentWorkspace } from "../src/ui/documents/document-workspace.ts";
import { IndexedDbDocumentRepository } from "../src/infrastructure/indexeddb-document-repository.ts";
import { MemoryDocumentRepository } from "../src/infrastructure/memory-document-repository.ts";
import type { Result, TenoteDocument } from "../src/contracts/document.ts";
import type { CheckedDeleteResult } from "../src/core/checked-document-repository.ts";

const delay = () => new Promise((resolve) => setTimeout(resolve, 10));
/**
 * 条件がそろうまで待つ。保存先（fake-indexeddb）の応答にかかる時間は実行環境の負荷で変わるため、
 * 結果を確かめる前に固定の時間だけ待つと、全体の実行時にまれに失敗する。
 */
async function until(condition: () => boolean | Promise<boolean>, message: string, timeout = 5000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`次の状態になりませんでした：${message}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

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
  const listed = (name: string): boolean => Array.from(root.querySelectorAll("button")).some((item) => item.textContent === name);
  await workspace.refresh();
  button("新規作成").click();
  change!({ ...current!, title: "一つ目", text: "文", spans: [{ start: 0, end: 1, kind: "typed", speed: "fast" }] });
  button("新規作成").click();
  strictEqual(current!.id, "1");
  button("保存").click();
  // 保存の完了を示した後に一覧を読み直すので、一覧に並ぶまで待つ。
  await until(() => root.textContent?.includes("保存しました") === true && listed("一つ目"), "一つ目を保存して一覧に並べる");
  button("新規作成").click();
  change!({ ...current!, title: "二つ目", text: "二" });
  button("保存").click();
  await until(() => listed("二つ目") && listed("一つ目"), "二つ目を保存して一覧に並べる");
  strictEqual((await repo.list()).ok, true);
  button("一つ目").click();
  await until(() => current?.id === "1", "一つ目を開く");
  strictEqual(current!.text, "文");
  strictEqual(current!.spans[0].speed, "fast");
  change!({ ...current!, text: "変更" });
  // 破棄を確かめて断ると切り替えない。起きないことを確かめるため、ここは短く待つ。
  button("二つ目").click();
  await delay();
  strictEqual(current!.id, "1");
  allowDiscard = true;
  button("二つ目").click();
  await until(() => current?.id === "2", "破棄を認めて二つ目を開く");
  root.querySelector<HappyButton>('[aria-label="「一つ目」を削除"]')!.click();
  button("削除する").click();
  await until(async () => !(await repo.get("1")).ok && !listed("一つ目"), "一つ目を削除して一覧から外す");
  strictEqual((await repo.get("1")).ok, false);
  strictEqual(current!.id, "2");
  await window.happyDOM.close();
});

test("読み込み中の編集を失わず、削除中の編集も未保存として残す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const doc: TenoteDocument = { id: "1", title: "記事", text: "A", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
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
  button("新規作成").click();
  button("記事").click();
  // 未保存の新規記事があるので、破棄の確認（Promise）が済んでから読み込みが始まる。
  await delay();
  change!({ ...current!, text: "読込中の変更" });
  finishGet!({ ok: true, value: doc });
  await delay();
  strictEqual(current!.text, "読込中の変更");
  strictEqual(root.textContent?.includes("切り替えませんでした"), true);
  button("記事").click();
  await delay();
  finishGet!({ ok: true, value: doc });
  await delay();
  root.querySelector<HappyButton>('[aria-label="「記事」を削除"]')!.click();
  button("削除する").click();
  change!({ ...current!, text: "削除中の変更" });
  finishDelete!({ ok: true, value: undefined });
  await delay();
  strictEqual(current!.text, "削除中の変更");
  strictEqual(root.textContent?.includes("削除中の編集は未保存"), true);
  await window.happyDOM.close();
});

test("一覧取得に失敗したら再試行でき、未保存の記事がある間は画面終了を警告する", async () => {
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
  Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "新規作成")!.click();
  strictEqual(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })), false);
  workspace.destroy();
  strictEqual(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })), true);
  await window.happyDOM.close();
});

test("削除前に開始した一覧取得が遅れても削除済み記事を再表示しない", async () => {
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
  const doc: TenoteDocument = { id: "1", title: "記事", text: "A", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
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
  button("記事").click();
  await delay();
  root.querySelector<HappyButton>('[aria-label="「記事」を削除"]')!.click();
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

test("古い編集画面から遅れて届いた変更で新規作成を上書きしない", async () => {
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
  const create = () => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === "新規作成")!.click();
  create();
  const previous = current!;
  create();
  // 未保存の新規記事の破棄の確認（Promise）が済むのを待つ。
  await delay();
  callbacks[0]({ ...previous, text: "遅れて届いた変更" });
  strictEqual(current!.id, "2");
  strictEqual(current!.text, "");
  workspace.destroy();
  callbacks[1]({ ...current!, text: "破棄後の変更" });
  await window.happyDOM.close();
});

test("保存競合時に属性を含む編集を別記事として退避できる", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const original: TenoteDocument = { id: "1", title: "元記事", text: "元", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" };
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
  button("元記事").click();
  await delay();
  change!({ ...current!, text: "編集", spans: [{ start: 0, end: 2, kind: "pasted", speed: "unknown" }] });
  await repo.save({ ...original, text: "別" });
  button("保存").click();
  await delay();
  strictEqual(button("別の記事として保存").hidden, false);
  button("別の記事として保存").click();
  await delay();
  const copy = await repo.get("copy-1");
  strictEqual(copy.ok && copy.value.text, "編集");
  strictEqual(copy.ok && copy.value.spans[0].kind, "pasted");
  strictEqual(root.textContent?.includes("元の記事の編集は未保存"), true);
  strictEqual(current!.id, original.id);
  strictEqual(current!.text, "編集");
  const savedOriginal = await repo.get(original.id);
  strictEqual(savedOriginal.ok && savedOriginal.value.text, "別");
  workspace.destroy();
  await window.happyDOM.close();
});

test("編集画面が保存できなくなったら保存を禁じ、保存操作は編集画面に渡す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const repo = new MemoryDocumentRepository();
  let saveable = true;
  let editorRoot: HTMLElement | null = null;
  let tools: { controls: HTMLElement; saveabilityChanged(): void } | null = null;
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "1", now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => true,
    mountEditor(root, state, onChange, received) {
      editorRoot = root as unknown as HTMLElement;
      current = state.document;
      change = onChange;
      tools = received as unknown as typeof tools;
      return { update() {}, destroy() {}, canSave: () => saveable };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  await workspace.refresh();
  button("新規作成").click();
  change!({ ...current!, text: "編集" });
  // 編集画面が配置しなければ、保存操作は編集画面の前に置かれたままになる。
  strictEqual(editorRoot!.previousElementSibling, tools!.controls);
  strictEqual(button("保存").disabled, false);
  // 編集画面が保存できなくなったことを伝えると保存は無効になり、押しても保存されない。
  saveable = false;
  tools!.saveabilityChanged();
  strictEqual(button("保存").disabled, true);
  button("保存").click();
  await delay();
  const untouched = await repo.list();
  strictEqual(untouched.ok && untouched.value.length, 0);
  // 再び保存できるようになると保存できる。
  saveable = true;
  tools!.saveabilityChanged();
  strictEqual(button("保存").disabled, false);
  button("保存").click();
  await delay();
  strictEqual(root.textContent?.includes("保存しました"), true);
  await window.happyDOM.close();
});

test("一覧は更新が新しい順に並べ、各記事に更新日時を示す", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  const repo = new MemoryDocumentRepository();
  await repo.save({ id: "a", title: "古い", text: "1", spans: [], updatedAt: "2026-01-01T00:00:00.000Z" });
  await repo.save({ id: "b", title: "新しい", text: "2", spans: [], updatedAt: "2026-01-03T00:00:00.000Z" });
  await repo.save({ id: "c", title: "間", text: "3", spans: [], updatedAt: "2026-01-02T00:00:00.000Z" });
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "1", now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => true,
    mountEditor() { return { update() {}, destroy() {} }; },
  });
  await workspace.refresh();
  deepStrictEqual(Array.from(root.querySelectorAll("ul .document-list__open")).map((item) => item.textContent), ["新しい", "間", "古い"]);
  deepStrictEqual(Array.from(root.querySelectorAll("time")).map((item) => item.getAttribute("datetime")), [
    "2026-01-03T00:00:00.000Z", "2026-01-02T00:00:00.000Z", "2026-01-01T00:00:00.000Z",
  ]);
  workspace.destroy();
  await window.happyDOM.close();
});

test("ショートカットで保存し、未保存の変更がある間は閉じられない", async () => {
  const window = new Window();
  const root = window.document.createElement("main");
  window.document.body.append(root);
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  let editorArea: HTMLElement | null = null;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, new MemoryDocumentRepository(), {
    createId: () => "1", now: () => "2026-01-01T00:00:00.000Z", confirmDiscard: () => false,
    mountEditor(root, state, onChange, tools) {
      editorArea = tools.controls.parentElement as unknown as HTMLElement;
      current = state.document;
      change = onChange;
      return { update() {}, destroy() {} };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find((item) => item.textContent === name)!;
  await workspace.refresh();
  strictEqual(workspace.canClose(), true);
  button("新規作成").click();
  change!({ ...current!, text: "編集" });
  strictEqual(workspace.canClose(), false);
  // Ctrl+S と Cmd+S を保存に使い、既定の動作（ページの保存）は打ち消す。
  for (const modifier of [{ ctrlKey: true, key: "s" }, { metaKey: true, key: "S" }]) {
    const event = new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...modifier });
    editorArea!.dispatchEvent(event as unknown as Event);
    strictEqual(event.defaultPrevented, true);
  }
  await delay();
  strictEqual(root.textContent?.includes("保存しました"), true);
  strictEqual(workspace.canClose(), true);
  // 修飾キーのない s や、変換中のキーでは保存しない。
  for (const option of [{ key: "s" }, { key: "s", ctrlKey: true, isComposing: true }]) {
    const event = new window.KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...option });
    editorArea!.dispatchEvent(event as unknown as Event);
    strictEqual(event.defaultPrevented, false);
  }
  workspace.destroy();
  await window.happyDOM.close();
});

test("記事一覧と編集を分け、公開状態と未保存内容を扱う", async () => {
  const window = new Window();
  const root = window.document.createElement("main"); window.document.body.append(root);
  const repo = new MemoryDocumentRepository();
  const date = "2026-01-01T00:00:00.000Z";
  await repo.save({ id: "public", title: "公開記事", text: "公開", spans: [], updatedAt: date });
  await repo.save({ id: "draft", title: "下書き記事", text: "下書き", spans: [], updatedAt: date });
  let current: TenoteDocument | null = null;
  let change: ((document: TenoteDocument) => void) | null = null;
  let allowDiscard = false;
  let statusFails = false;
  const workspace = new DocumentWorkspace(root as unknown as HTMLElement, repo, {
    createId: () => "new", now: () => date, confirmDiscard: () => allowDiscard, focusMode: true,
    loadPublishedIds: async () => { if (statusFails) throw new Error("offline"); return ["public"]; },
    mountEditor(_root, state, onChange) {
      current = state.document; change = onChange;
      return { update(next) { current = next.document; }, destroy() { current = null; } };
    },
  });
  const button = (name: string) => Array.from(root.querySelectorAll("button")).find(item => item.textContent === name)!;
  await workspace.refresh();
  const rows = Array.from(root.querySelectorAll(".document-list__items li"));
  strictEqual(rows.find(row => row.textContent?.includes("公開記事"))?.querySelector(".document-list__state")?.getAttribute("aria-label"), "公開中");
  strictEqual(rows.find(row => row.textContent?.includes("下書き記事"))?.querySelector(".document-list__state")?.getAttribute("aria-label"), "下書き");
  const backButton = () => root.querySelector<HappyButton>('button[aria-label="記事一覧へ戻る"]')!;
  button("下書き記事").click(); await delay();
  strictEqual(root.querySelector(".document-list")!.parentElement!.hasAttribute("hidden"), true);
  change!({ ...current!, text: "未保存の編集" });
  backButton().click(); await delay();
  strictEqual(current!.text, "未保存の編集");
  allowDiscard = true; backButton().click(); await delay();
  strictEqual(current, null);
  strictEqual(root.querySelector(".document-list")!.parentElement!.hasAttribute("hidden"), false);
  statusFails = true; await workspace.refresh();
  strictEqual(root.querySelector('[aria-label="公開状態を確認できません"]') !== null, true);
  // 「新規作成」は一覧の最後の行。
  strictEqual(root.querySelector(".document-list__items")!.lastElementChild!.querySelector("[data-create]") !== null, true);
  workspace.destroy(); await window.happyDOM.close();
});
