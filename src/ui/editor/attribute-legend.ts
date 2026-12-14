import {
  ATTRIBUTE_COLOR_NOTE, ATTRIBUTE_NONE_NOTE, attributeCategories, attributeLimits, attributeToneClass, attributeTones,
  type AttributeTone,
} from "./attribute-style.ts";

function heading(dom: Document, text: string): HTMLHeadingElement {
  const element = dom.createElement("h3");
  element.textContent = text;
  return element;
}

function bulletList(dom: Document, texts: readonly string[]): HTMLUListElement {
  const list = dom.createElement("ul");
  for (const text of texts) {
    const item = dom.createElement("li");
    item.textContent = text;
    list.append(item);
  }
  return list;
}

/** 見た目の区分の見本。本文と同じクラスで描くので、本文と同じ文字色やハイライトになる。 */
export function createToneSample(dom: Document, tone: AttributeTone, text: string): HTMLSpanElement {
  const sample = dom.createElement("span");
  sample.className = attributeToneClass(tone);
  sample.textContent = text;
  return sample;
}

/** 表示の限界の説明。「詳しく」の最初に置き、範囲の一覧が長くても先に読めるようにする。 */
export function createAttributeLimits(dom: Document): HTMLElement {
  const group = dom.createElement("div");
  group.dataset.attributeLimits = "";
  group.append(heading(dom, "表示の限界"), bulletList(dom, attributeLimits));
  return group;
}

/**
 * 詳しい凡例。見た目の区分（速い・普通・遅い・貼り付け・色なし）ごとに見本を示し、
 * その中に入力元（直接入力か日本語変換か）ごとの区分の文字と意味を並べる。範囲の一覧と同じ定義から組み立てる。
 */
export function createAttributeLegend(dom: Document): HTMLElement {
  const group = dom.createElement("div");
  group.dataset.attributeLegend = "";
  group.dataset.attributeColors = "on";
  const guide = dom.createElement("p");
  guide.textContent = "色の見本と、各区分の意味です。色で見分けにくい場合も、範囲ごとの表示の前にある文字で区分を確認できます。";
  const list = dom.createElement("ul");
  for (const tone of attributeTones) {
    const item = dom.createElement("li");
    item.dataset.attributeTone = tone.tone;
    const categories = dom.createElement("ul");
    for (const definition of attributeCategories.filter(category => category.tone === tone.tone)) {
      const entry = dom.createElement("li");
      const label = dom.createElement("span");
      label.textContent = definition.label;
      const description = dom.createElement("span");
      description.textContent = `：${definition.description}。`;
      entry.append(label, description);
      categories.append(entry);
    }
    item.append(createToneSample(dom, tone.tone, tone.label), categories);
    list.append(item);
  }
  group.append(heading(dom, "凡例"), guide, list);
  return group;
}

/**
 * 色付きのときにトグルの近くへ出す1行の凡例。見本は本文と同じ見た目で示し、色が証明ではないことを添える。
 * 見本の色は祖先の data-attribute-colors に従うため、この要素自身を常に「色付き」にする。
 */
export function createAttributeLegendLine(dom: Document): HTMLElement {
  const line = dom.createElement("p");
  line.className = "attribute-legend-line";
  line.dataset.attributeLegendLine = "";
  line.dataset.attributeColors = "on";
  const samples = dom.createElement("span");
  samples.className = "attribute-legend-line__samples";
  for (const tone of attributeTones.filter(definition => definition.tone !== "none")) {
    samples.append(createToneSample(dom, tone.tone, tone.label), "・");
  }
  samples.append(ATTRIBUTE_NONE_NOTE);
  const note = dom.createElement("span");
  note.className = "attribute-legend-line__note";
  note.textContent = ATTRIBUTE_COLOR_NOTE;
  line.append(samples, note);
  return line;
}
