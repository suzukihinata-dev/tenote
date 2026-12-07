import { attributeCategories, attributeLimits } from "./attribute-style.ts";

function heading(text: string): HTMLHeadingElement {
  const element = document.createElement("h3");
  element.textContent = text;
  return element;
}

function bulletList(texts: readonly string[]): HTMLUListElement {
  const list = document.createElement("ul");
  for (const text of texts) {
    const item = document.createElement("li");
    item.textContent = text;
    list.append(item);
  }
  return list;
}

/** 表示の限界の説明。本文の長さに関係なく読める位置に置く。 */
export function createAttributeLimits(): HTMLElement {
  const group = document.createElement("div");
  group.dataset.attributeLimits = "";
  group.append(heading("表示の限界"), bulletList(attributeLimits));
  return group;
}

/** 凡例。区分ごとの色と文字、意味を、範囲の表示と同じ定義から組み立てる。 */
export function createAttributeLegend(): HTMLElement {
  const group = document.createElement("div");
  group.dataset.attributeLegend = "";
  const guide = document.createElement("p");
  guide.textContent = "各範囲の色と、範囲の前にある文字の意味です。色で見分けにくい場合も、文字で区分を確認できます。";
  const list = document.createElement("ul");
  for (const definition of attributeCategories) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    label.textContent = definition.label;
    label.style.color = definition.color;
    const description = document.createElement("span");
    description.textContent = `：${definition.description}。`;
    item.append(label, description);
    list.append(item);
  }
  group.append(heading("凡例"), guide, list);
  return group;
}
