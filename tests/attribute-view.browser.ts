import { createAttributeDetails } from "../src/ui/editor/attribute-view.ts";
import { attributeLimits } from "../src/ui/editor/attribute-style.ts";
import "../src/styles/global.css";

const result = document.querySelector<HTMLElement>("#result")!;
try {
  const text = "<img src=x>\n貼付";
  const view = createAttributeDetails(document, {
    text, spans: [{ start: 12, end: text.length, kind: "pasted", speed: "unknown" }],
  });
  document.body.append(view);
  const items = view.querySelectorAll("[data-attribute-ranges] > li");
  if (items.length !== 2 || !items[0].textContent?.includes("入力元不明・速度：不明") ||
      !items[1].textContent?.includes("貼り付け・速度：不明") ||
      view.querySelector("img") || !items[0].textContent?.includes("<img src=x>")) {
    throw new Error("表示内容が正しくありません");
  }
  const limits = view.querySelector("[data-attribute-limits]");
  if (attributeLimits.some((sentence) => !limits?.textContent?.includes(sentence))) {
    throw new Error("表示の限界がありません");
  }
  const graphemeView = createAttributeDetails(document, {
    text: "か\u3099👩‍💻",
    spans: [
      { start: 0, end: 1, kind: "typed", speed: "slow" },
      { start: 1, end: 3, kind: "typed", speed: "fast" },
      { start: 3, end: 7, kind: "pasted", speed: "unknown" },
    ],
  });
  const graphemeItems = [...graphemeView.querySelectorAll("[data-attribute-ranges] > li")];
  if (graphemeItems.length !== 2 ||
      graphemeItems[0].querySelectorAll("span")[1].textContent !== "か\u3099" ||
      graphemeItems[1].querySelectorAll("span")[1].textContent !== "👩‍💻" ||
      graphemeItems.some((item) => !item.textContent?.includes("入力元不明・速度：不明"))) {
    throw new Error("表示上の文字が属性境界で分割されました");
  }
  const colorView = createAttributeDetails(document, {
    text: "あいうえお",
    spans: [
      { start: 0, end: 1, kind: "typed", speed: "slow" },
      { start: 1, end: 2, kind: "typed", speed: "medium" },
      { start: 2, end: 3, kind: "typed", speed: "fast" },
      { start: 3, end: 4, kind: "typed", speed: "unknown" },
      { start: 4, end: 5, kind: "pasted", speed: "unknown" },
    ],
  });
  document.body.append(colorView);
  const colorItems = [...colorView.querySelectorAll("[data-attribute-ranges] > li")];
  // 速度は文字色、貼り付けはハイライト、不明は色なしで描く（色は全体のスタイルの読み込み後に付く）。
  const looks = colorItems.map((item) => {
    const style = getComputedStyle(item.querySelectorAll("span")[1]);
    return `${style.color} ${style.backgroundColor}`;
  });
  const legendTones = [...colorView.querySelectorAll("[data-attribute-legend] > ul > li")].map((item) => item.getAttribute("data-attribute-tone"));
  if (new Set(looks).size !== 5 ||
      !colorItems[0].textContent?.includes("直接入力・速度：遅い") ||
      !colorItems[1].textContent?.includes("直接入力・速度：普通") ||
      !colorItems[2].textContent?.includes("直接入力・速度：速い") ||
      !colorView.querySelector("[data-attribute-legend]")?.textContent?.includes("色で見分けにくい場合も") ||
      legendTones.join(",") !== "fast,medium,slow,pasted,none") {
    throw new Error("速度の配色または文字による区分が正しくありません");
  }
  result.textContent = "PASS";
} catch (error) {
  result.textContent = `FAIL: ${String(error)}`;
}
