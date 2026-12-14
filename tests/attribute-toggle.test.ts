import assert from "node:assert/strict";
import test from "node:test";
import { Window } from "happy-dom";
import {
  ATTRIBUTE_COLOR_DEFAULTS, ATTRIBUTE_COLOR_STORAGE_KEYS, readAttributeColors, writeAttributeColors, type AttributeColorStorage,
} from "../src/ui/editor/attribute-preference.ts";
import { createAttributeToggle } from "../src/ui/editor/attribute-toggle.ts";
import { createAttributeRangeListView } from "../src/ui/editor/attribute-view.ts";
import { renderMarkdown } from "../src/ui/publications/markdown-view.ts";
import { createReaderBody } from "../src/ui/publications/article-view.ts";

/** localStorage の代わり。書き込んだ値を確かめられる。 */
function memoryStorage(initial: Record<string, string> = {}): AttributeColorStorage & { values: Record<string, string> } {
  const values = { ...initial };
  return { values, getItem: key => values[key] ?? null, setItem: (key, value) => { values[key] = value; } };
}
const brokenStorage: AttributeColorStorage = {
  getItem: () => { throw new Error("読めない"); },
  setItem: () => { throw new Error("書けない"); },
};
const nextTask = () => new Promise(resolve => setTimeout(resolve, 0));

async function withWindow(run: (dom: Document) => Promise<void> | void): Promise<void> {
  const window = new Window({ url: "https://tenote.test/" });
  try { await run(window.document as unknown as Document); }
  finally { await window.happyDOM.close(); }
}

test("初期値は1か所の定数で決まり、読む画面は単色・エディターは色付き。保存した状態を優先する", () => {
  assert.deepEqual(ATTRIBUTE_COLOR_DEFAULTS, { reader: false, editor: true });
  assert.deepEqual(ATTRIBUTE_COLOR_STORAGE_KEYS, { reader: "tenote.attributeColors.reader", editor: "tenote.attributeColors.editor" });
  const storage = memoryStorage();
  assert.equal(readAttributeColors("reader", storage), false);
  assert.equal(readAttributeColors("editor", storage), true);
  writeAttributeColors("reader", true, storage);
  writeAttributeColors("editor", false, storage);
  assert.deepEqual(storage.values, { "tenote.attributeColors.reader": "on", "tenote.attributeColors.editor": "off" });
  assert.equal(readAttributeColors("reader", storage), true);
  assert.equal(readAttributeColors("editor", storage), false);
  // 想定外の値・読めない保存先・保存先なしでは初期値で動き、例外を外に出さない。
  assert.equal(readAttributeColors("reader", memoryStorage({ "tenote.attributeColors.reader": "yes" })), false);
  assert.equal(readAttributeColors("editor", brokenStorage), true);
  assert.doesNotThrow(() => writeAttributeColors("reader", true, brokenStorage));
  assert.equal(readAttributeColors("reader", null), false);
});

test("読む画面のトグルは、本文の DOM を変えずに色付きと単色を切り替え、色付きのときだけ凡例・「詳しく」・title を出す", async () => {
  await withWindow(async dom => {
    const storage = memoryStorage();
    const target = dom.createElement("div");
    const text = "# 見出し\n\n- 一つ";
    const spans = [{ start: 2, end: 5, kind: "ime" as const, speed: "fast" as const }];
    target.append(renderMarkdown(dom, text, { spans }));
    dom.body.append(target);
    let built = 0;
    const changes: boolean[] = [];
    const toggle = createAttributeToggle({ context: "reader", target, storage, onChange: on => changes.push(on), source: () => {
      built++;
      return { text, spans };
    } });
    target.before(toggle.element);
    const button = toggle.element.querySelector<HTMLButtonElement>('[role="switch"]')!;
    const more = toggle.element.querySelector<HTMLButtonElement>("[data-attribute-details-toggle]")!;
    const legend = toggle.element.querySelector<HTMLElement>("[data-attribute-legend-line]")!;
    const panel = toggle.element.querySelector<HTMLElement>("[data-attribute-details]")!;
    const before = target.innerHTML.replace(/ title="[^"]*"/g, "");

    // 初期は単色。状態は role="switch" と aria-checked で読み上げられる。
    assert.equal(button.getAttribute("aria-label"), "入力の色");
    assert.equal(button.type, "button");
    assert.equal(button.getAttribute("aria-checked"), "false");
    assert.equal(toggle.isOn(), false);
    assert.equal(target.dataset.attributeColors, "off");
    // 単色では凡例と「詳しく」を見せない（global.css が data-attribute-state="off" で、凡例は表示から外し、
    // 「詳しく」は場所を残して隠す）。要素の hidden は使わず、状態は data-attribute-state で CSS に渡す。
    assert.equal(toggle.element.dataset.attributeState, "off");
    assert.equal(legend.hidden, false);
    assert.equal(more.hidden, false);
    assert.equal(target.querySelectorAll("[title]").length, 0);
    // 「詳しく」は中身を controls で結ぶ開閉ボタン。単色では押しても開かない。
    assert.equal(more.type, "button");
    assert.equal(more.getAttribute("aria-label"), "詳しく（入力の色）");
    assert.equal(more.getAttribute("aria-controls"), panel.id);
    assert.equal(more.textContent, "詳しく");
    // 開閉の印は文字にしない（読み上げの名前に記号が入らないようにするため）。
    assert.equal(more.querySelector("[aria-hidden='true']")?.textContent, "");
    more.click();
    assert.equal(more.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);
    assert.equal(built, 0);

    button.click();
    assert.equal(button.getAttribute("aria-checked"), "true");
    assert.equal(target.dataset.attributeColors, "on");
    assert.equal(toggle.element.dataset.attributeState, "on");
    // 各範囲に区分名の title が付く。
    assert.deepEqual(Array.from(target.querySelectorAll<HTMLElement>("[data-attr-label]")).map(span => span.title), ["日本語変換・速度：速い", "入力元不明・速度：不明"]);
    assert.equal(storage.values["tenote.attributeColors.reader"], "on");
    assert.deepEqual(changes, [true]);
    // 色の切り替えで本文の DOM（見出しやリストの要素と文字）は変わらない。
    assert.equal(target.innerHTML.replace(/ title="[^"]*"/g, ""), before);

    // 「詳しく」の中身は開くまで作らない。開くと限界・凡例・範囲ごとの表示を作る。
    assert.equal(built, 0);
    more.click();
    assert.equal(more.getAttribute("aria-expanded"), "true");
    assert.equal(panel.hidden, false);
    assert.equal(built, 1);
    const limits = panel.querySelector("[data-attribute-limits]");
    const list = panel.querySelector("[data-attribute-ranges]");
    assert.deepEqual(Array.from(list!.children).map(item => item.textContent), ["入力元不明・速度：不明：# ", "日本語変換・速度：速い：見出し", "入力元不明・速度：不明：\n\n- 一つ"]);
    // 開いている間の refresh() は範囲の一覧だけを合わせる。限界・凡例・一覧の要素は作り直さない（スクロール位置を保つ）。
    toggle.refresh();
    assert.equal(built, 2);
    assert.equal(panel.querySelector("[data-attribute-limits]"), limits);
    assert.equal(panel.querySelector("[data-attribute-ranges]"), list);
    assert.equal(panel.querySelectorAll("[data-attribute-legend]").length, 1);

    // 単色に戻すと「詳しく」を閉じ、title を外す。閉じている間は作り直さない。
    button.click();
    await nextTask();
    assert.equal(more.getAttribute("aria-expanded"), "false");
    assert.equal(panel.hidden, true);
    assert.equal(target.dataset.attributeColors, "off");
    assert.equal(target.querySelectorAll("[title]").length, 0);
    toggle.refresh();
    assert.equal(built, 2);
    assert.equal(storage.values["tenote.attributeColors.reader"], "off");
    assert.deepEqual(changes, [true, false]);

    // 保存した状態は次に作るトグルにも引き継ぐ。エディターとは別に保存する。
    button.click();
    const next = createAttributeToggle({ context: "reader", target: dom.createElement("div"), storage });
    assert.equal(next.isOn(), true);
    const editor = createAttributeToggle({ context: "editor", target: dom.createElement("div"), storage });
    assert.equal(editor.isOn(), true);
    editor.element.querySelector<HTMLButtonElement>('[role="switch"]')!.click();
    assert.equal(storage.values["tenote.attributeColors.editor"], "off");
    assert.equal(storage.values["tenote.attributeColors.reader"], "on");
  });
});

test("同じ画面に切り替えが2つあるとき（本文欄とプレビュー）は、読み上げの名前で区別できる。見える名前「入力の色」は名前に含める", async () => {
  await withWindow(dom => {
    const body = createAttributeToggle({ context: "editor", target: dom.createElement("span"), storage: memoryStorage() });
    const preview = createAttributeToggle({ context: "reader", target: dom.createElement("div"), label: "プレビューの入力の色", storage: memoryStorage() });
    const names = [body, preview].map(toggle => [
      toggle.element.querySelector('[role="switch"]')!.getAttribute("aria-label"),
      toggle.element.querySelector("[data-attribute-details-toggle]")!.getAttribute("aria-label"),
      toggle.element.querySelector(".attribute-switch__name")!.textContent,
    ]);
    assert.deepEqual(names, [
      ["入力の色", "詳しく（入力の色）", "入力の色"],
      ["プレビューの入力の色", "詳しく（プレビューの入力の色）", "入力の色"],
    ]);
    // 「詳しく」の中身の ID は重ならない。開いたときの範囲ごとの表示の名前も区別する。
    const ids = [body, preview].map(toggle => toggle.element.querySelector("[data-attribute-details]")!.id);
    assert.notEqual(ids[0], ids[1]);
    preview.setOn(true);
    preview.element.querySelector<HTMLButtonElement>("[data-attribute-details-toggle]")!.click();
    assert.equal(preview.element.querySelector("[data-attribute-ranges]")?.getAttribute("aria-label"), "範囲ごとの表示（プレビューの入力の色）");
    body.element.querySelector<HTMLButtonElement>("[data-attribute-details-toggle]")!.click();
    assert.equal(body.element.querySelector("[data-attribute-ranges]")?.getAttribute("aria-label"), "範囲ごとの表示");
    // 状態の文字は「色付き」と「単色」を重ねて置き、押しても幅が変わらないようにする（見えない方は CSS で隠す）。
    const state = body.element.querySelector(".attribute-switch__state")!;
    assert.equal(state.getAttribute("aria-hidden"), "true");
    assert.deepEqual(Array.from(state.children).map(child => [child.getAttribute("data-attribute-switch-state"), child.textContent]), [["on", "色付き"], ["off", "単色"]]);
  });
});

test("範囲ごとの表示は、編集で変わった範囲の項目だけを差し替え、一覧の要素と変わらない項目を残す", async () => {
  await withWindow(dom => {
    const spans = (text: string) => Array.from(text, (_, index) => ({ start: index, end: index + 1, kind: "typed" as const, speed: (["fast", "medium", "slow"] as const)[index % 3] }));
    const view = createAttributeRangeListView(dom, { text: "abcdef", spans: spans("abcdef") });
    const list = view.element;
    const items = Array.from(list.children);
    assert.deepEqual(items.map(item => item.lastElementChild?.textContent), ["a", "b", "c", "d", "e", "f"]);
    // 途中の1文字を変えると、その項目だけを作り直す。前後の項目は同じ要素のまま。
    view.update({ text: "abXdef", spans: spans("abXdef") });
    const after = Array.from(list.children);
    assert.deepEqual(after.map(item => item.lastElementChild?.textContent), ["a", "b", "X", "d", "e", "f"]);
    assert.deepEqual(after.map((item, index) => item === items[index]), [true, true, false, true, true, true]);
    // 末尾に書き足しても、前の項目は残す。消すと減らす。同じ内容なら何もしない。
    view.update({ text: "abXdefg", spans: spans("abXdefg") });
    assert.equal(list.children.length, 7);
    assert.equal(list.children[0], items[0]);
    view.update({ text: "ab", spans: spans("ab") });
    assert.deepEqual(Array.from(list.children).map(item => item.lastElementChild?.textContent), ["a", "b"]);
    const kept = list.children[1];
    view.update({ text: "ab", spans: spans("ab") });
    assert.equal(list.children[1], kept);
    assert.equal(view.element, list);
    // 壊れた入力属性では、推測せず本文全体を入力元不明として示す。
    view.update({ text: "本文", spans: [{ start: 0, end: 5, kind: "typed", speed: "fast" }] });
    assert.deepEqual(Array.from(list.children).map(item => item.textContent), ["入力元不明・速度：不明：本文"]);
  });
});

test("エディターのトグルは初期が色付きで、title は付けず、押しても本文欄のフォーカスを奪わない", async () => {
  await withWindow(dom => {
    const target = dom.createElement("span");
    const label = dom.createElement("label"); label.textContent = "本文";
    const toggle = createAttributeToggle({ context: "editor", target, lead: label, storage: memoryStorage() });
    const button = toggle.element.querySelector<HTMLButtonElement>('[role="switch"]')!;
    assert.equal(button.getAttribute("aria-checked"), "true");
    assert.equal(target.dataset.attributeColors, "on");
    // ラベルは切り替えと同じ行の左側に置く。ボタンはラベルの外にある。
    assert.equal(toggle.element.querySelector(".attribute-toggle__bar")?.firstElementChild?.contains(label), true);
    assert.equal(label.contains(button), false);
    // 切り替えと「詳しく」のどちらを押しても、本文欄のフォーカスを奪わない。
    for (const control of [button, toggle.element.querySelector<HTMLButtonElement>("[data-attribute-details-toggle]")!]) {
      const mousedown = new (dom.defaultView as unknown as typeof globalThis).MouseEvent("mousedown", { bubbles: true, cancelable: true });
      control.dispatchEvent(mousedown);
      assert.equal(mousedown.defaultPrevented, true);
    }
    // 保存先が使えなくても切り替えられる。
    const broken = createAttributeToggle({ context: "editor", target: dom.createElement("span"), storage: brokenStorage });
    broken.element.querySelector<HTMLButtonElement>('[role="switch"]')!.click();
    assert.equal(broken.isOn(), false);
    // 破棄した後は操作しても状態を変えない。
    toggle.destroy();
    button.click();
    assert.equal(toggle.isOn(), true);
  });
});

test("読む画面の本文は、Markdown を描いた本文の直前に切り替えを置き、描き直しても状態を当て直す", async () => {
  await withWindow(dom => {
    const storage = memoryStorage({ "tenote.attributeColors.reader": "on" });
    const reader = createReaderBody(dom, { storage });
    reader.render({ text: "**一**", spans: [{ start: 2, end: 3, kind: "typed", speed: "slow" }] });
    const content = reader.element.querySelector<HTMLElement>(".reader-body__content")!;
    assert.equal(reader.element.firstElementChild, reader.toggle.element);
    assert.equal(content.dataset.attributeColors, "on");
    assert.equal(content.querySelector("strong [data-attr-label]")?.getAttribute("title"), "直接入力・速度：遅い");
    reader.render({ text: "*二*", spans: [{ start: 1, end: 2, kind: "pasted", speed: "unknown" }] });
    assert.equal(content.querySelector("em [data-attr-label]")?.getAttribute("title"), "貼り付け・速度：不明");
    assert.equal(content.querySelectorAll(".markdown-body").length, 1);
  });
});
