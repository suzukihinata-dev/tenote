import { createAttributeLegendLine } from "./attribute-legend.ts";
import { readAttributeColors, writeAttributeColors, type AttributeColorContext, type AttributeColorStorage } from "./attribute-preference.ts";
import { createAttributeDetailsView, type AttributedText, type AttributeDetailsView } from "./attribute-view.ts";

export interface AttributeToggleOptions {
  /** reader は公開記事・共有ページ・プレビュー、editor はエディターの本文欄。初期値と保存先が分かれる。 */
  context: AttributeColorContext;
  /** 色を付ける本文の要素。状態に応じて data-attribute-colors を "on" か "off" にする。 */
  target: HTMLElement;
  /**
   * 「詳しく」の範囲ごとの表示に出す本文と入力属性。開いたときと、開いている間の refresh() でだけ呼ぶ
   * （長い本文でも、閉じている間は範囲の一覧を作らない）。
   */
  source?: () => AttributedText | null;
  /**
   * 読み上げでの切り替えの名前。見える文字「入力の色」を含める（音声で操作する人が、見えている名前で呼べるようにするため）。
   * 同じ画面に切り替えが2つある場面（本文欄とプレビュー）では、どの本文の色かが分かる名前にする。省略すると「入力の色」。
   */
  label?: string;
  /** 切り替えボタンと同じ行の左側に置く要素（エディターの「本文」のラベルなど）。 */
  lead?: Node;
  /** 状態の保存先。省略すると localStorage、null なら保存しない。 */
  storage?: AttributeColorStorage | null;
  /** 状態が変わったときに呼ぶ（初期状態では呼ばない）。エディターはここで本文欄の文字色を切り替える。 */
  onChange?(on: boolean): void;
}

export interface AttributeToggle {
  /** 切り替えの行・1行の凡例・「詳しく」の中身をまとめた要素。本文の直前に置く。 */
  element: HTMLElement;
  isOn(): boolean;
  /** 状態を変える。保存はしない（保存は利用者が押したときだけ）。 */
  setOn(on: boolean): void;
  /** 本文を描き直した後に呼ぶ。今の状態を本文へ当て直し、「詳しく」が開いていれば範囲ごとの表示だけを本文に合わせる。 */
  refresh(): void;
  destroy(): void;
}

/** 切り替えに見える名前。読み上げの名前（label）は、この文字を含めたうえで場面ごとに区別する。 */
export const ATTRIBUTE_SWITCH_TEXT = "入力の色";

/** 「詳しく」と、その中身を結ぶ ID。同じ画面に複数の切り替えがあっても重ならないようにする。 */
let toggleCount = 0;

/**
 * 入力の色を「色付き」と「単色」で切り替える部品。公開記事・共有ページ・エディター・プレビューで同じものを使う。
 * 色そのものは CSS（祖先の data-attribute-colors="on"）で付け、本文の DOM は切り替えで変えない。
 * 本文の下に色付きの別の表示を置かず、同じ位置の本文の見た目だけが変わる。単色のときは1行の凡例を出さず
 * （本文の上に空いた帯を作らない）、「詳しく」は場所を残したまま見えなくする（global.css）。切り替えのボタンは
 * 押しても動かず、色付きにすると凡例の分だけ本文が下がる。
 */
export function createAttributeToggle(options: AttributeToggleOptions): AttributeToggle {
  const { context, target } = options;
  const label = options.label ?? ATTRIBUTE_SWITCH_TEXT;
  const dom = target.ownerDocument;
  const element = dom.createElement("div");
  element.className = "attribute-toggle";
  element.dataset.attributeToggle = context;

  const bar = dom.createElement("div");
  bar.className = "attribute-toggle__bar";
  if (options.lead) {
    const lead = dom.createElement("div");
    lead.className = "attribute-toggle__lead";
    lead.append(options.lead);
    bar.append(lead);
  }
  // 「詳しく」は切り替えと同じ行に置き、開いた中身は凡例の下に出す。<details> では開閉の操作と中身を別の行に
  // 置けないため、開閉ボタン（aria-expanded と aria-controls）で作る。開閉の印は読み上げない。
  const panelId = `tenote-attribute-details-${++toggleCount}`;
  const more = dom.createElement("button");
  more.type = "button";
  more.className = "attribute-more";
  more.dataset.attributeDetailsToggle = "";
  more.setAttribute("aria-expanded", "false");
  more.setAttribute("aria-controls", panelId);
  more.setAttribute("aria-label", `詳しく（${label}）`);
  const marker = dom.createElement("span");
  marker.className = "attribute-more__marker";
  marker.setAttribute("aria-hidden", "true");
  more.append(marker, "詳しく");
  // 状態は aria-checked で読み上げる。名前は状態によらず同じにし、見た目の状態の文字は読み上げから外す。
  const button = dom.createElement("button");
  button.type = "button";
  button.className = "attribute-switch";
  button.setAttribute("role", "switch");
  button.setAttribute("aria-label", label);
  const track = dom.createElement("span");
  track.className = "attribute-switch__track";
  track.setAttribute("aria-hidden", "true");
  const thumb = dom.createElement("span");
  thumb.className = "attribute-switch__thumb";
  track.append(thumb);
  const name = dom.createElement("span");
  name.className = "attribute-switch__name";
  name.textContent = ATTRIBUTE_SWITCH_TEXT;
  // 「色付き」と「単色」を同じ場所に重ね、見えない方を隠す。文字の幅でボタンの幅が変わり、つまみが横に動くのを防ぐ。
  const state = dom.createElement("span");
  state.className = "attribute-switch__state";
  state.setAttribute("aria-hidden", "true");
  const stateOn = dom.createElement("span");
  stateOn.dataset.attributeSwitchState = "on";
  stateOn.textContent = "色付き";
  const stateOff = dom.createElement("span");
  stateOff.dataset.attributeSwitchState = "off";
  stateOff.textContent = "単色";
  state.append(stateOn, stateOff);
  button.append(track, name, state);
  bar.append(more, button);

  const legend = createAttributeLegendLine(dom);
  const panel = dom.createElement("div");
  panel.id = panelId;
  panel.className = "attribute-details-panel";
  panel.dataset.attributeDetails = "";
  // 本文欄とプレビューの「詳しく」を同時に開くと、同じ見出し（表示の限界・凡例・範囲ごとの表示）が2組並ぶ。
  // 読み上げで区別できるよう、開閉ボタンと同じ名前の領域にする。
  panel.setAttribute("role", "region");
  panel.setAttribute("aria-label", `詳しく（${label}）`);
  panel.hidden = true;
  element.append(bar, legend, panel);

  let on = readAttributeColors(context, options.storage);
  let expanded = false;
  let alive = true;
  /** 「詳しく」の中身。初めて開いたときに作り、表示の限界と凡例は作り直さない。 */
  let details: AttributeDetailsView | null = null;

  /** 範囲ごとの表示だけを本文に合わせる。一覧は変わった項目だけを差し替えるので、スクロール位置を保つ。 */
  const fillDetails = (): void => {
    if (!alive || !expanded) return;
    if (!details) {
      details = createAttributeDetailsView(dom, label === ATTRIBUTE_SWITCH_TEXT ? {} : { rangesLabel: `範囲ごとの表示（${label}）` });
      panel.append(details.element);
    }
    details.update(options.source?.() ?? null);
  };
  const setExpanded = (next: boolean): void => {
    // 単色では「詳しく」を見せないので、開かない。
    expanded = next && on;
    more.setAttribute("aria-expanded", String(expanded));
    panel.hidden = !expanded;
    fillDetails();
  };
  /** 読み取り専用の画面では、色付きのときだけ各範囲に区分名の title を付ける。単色では外す。 */
  const applyTitles = (): void => {
    if (context !== "reader") return;
    for (const range of Array.from(target.querySelectorAll<HTMLElement>("[data-attr-label]"))) {
      if (on) range.title = range.dataset.attrLabel ?? "";
      else range.removeAttribute("title");
    }
  };
  const apply = (): void => {
    button.setAttribute("aria-checked", String(on));
    element.dataset.attributeState = on ? "on" : "off";
    target.dataset.attributeColors = on ? "on" : "off";
    // 単色では「詳しく」を閉じ、閉じている間は範囲の一覧を本文に合わせない（長い本文でも編集を遅くしない）。
    if (!on && expanded) setExpanded(false);
    applyTitles();
  };
  const setOn = (next: boolean): void => {
    if (!alive || next === on) return;
    on = next;
    apply();
    options.onChange?.(on);
  };
  const onClick = (): void => {
    if (!alive) return;
    const next = !on;
    setOn(next);
    writeAttributeColors(context, next, options.storage);
  };
  const onMore = (): void => { if (alive) setExpanded(!expanded); };
  // エディターでは、押しても本文欄のフォーカス・選択範囲・変換中の文字を保つ。キーボードでは Tab で移って操作できる。
  const keepFocus = (event: MouseEvent): void => { event.preventDefault(); };
  button.addEventListener("click", onClick);
  more.addEventListener("click", onMore);
  if (context === "editor") {
    button.addEventListener("mousedown", keepFocus);
    more.addEventListener("mousedown", keepFocus);
  }
  apply();

  return {
    element,
    isOn: () => on,
    setOn,
    refresh(): void {
      if (!alive) return;
      target.dataset.attributeColors = on ? "on" : "off";
      applyTitles();
      fillDetails();
    },
    destroy(): void {
      alive = false;
      button.removeEventListener("click", onClick);
      more.removeEventListener("click", onMore);
      button.removeEventListener("mousedown", keepFocus);
      more.removeEventListener("mousedown", keepFocus);
      panel.replaceChildren();
      details = null;
      element.remove();
    },
  };
}
