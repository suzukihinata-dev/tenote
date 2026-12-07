import { createAttributeView } from "../src/ui/editor/attribute-view.ts";
import { attributeLimits } from "../src/ui/editor/attribute-style.ts";

const result = document.querySelector<HTMLElement>("#result")!;
try {
  const text = "<img src=x>\n貼付";
  const view = createAttributeView({
    id: "1", title: "", text, updatedAt: "2026-01-01T00:00:00.000Z",
    spans: [{ start: 12, end: text.length, kind: "pasted", speed: "unknown" }],
  });
  document.body.append(view);
  const items = view.querySelectorAll("ol > li");
  if (items.length !== 2 || !items[0].textContent?.includes("入力元不明・速度：不明") ||
      !items[1].textContent?.includes("貼り付け・速度：不明") ||
      view.querySelector("img") || !items[0].textContent?.includes("<img src=x>")) {
    throw new Error("表示内容が正しくありません");
  }
  const limits = view.querySelector("[data-attribute-limits]");
  if (attributeLimits.some((sentence) => !limits?.textContent?.includes(sentence))) {
    throw new Error("表示の限界がありません");
  }
  const graphemeView = createAttributeView({
    id: "3", title: "", text: "か\u3099👩‍💻", updatedAt: "2026-01-01T00:00:00.000Z",
    spans: [
      { start: 0, end: 1, kind: "typed", speed: "slow" },
      { start: 1, end: 3, kind: "typed", speed: "fast" },
      { start: 3, end: 7, kind: "pasted", speed: "unknown" },
    ],
  });
  const graphemeItems = [...graphemeView.querySelectorAll("ol > li")];
  if (graphemeItems.length !== 2 ||
      graphemeItems[0].querySelectorAll("span")[1].textContent !== "か\u3099" ||
      graphemeItems[1].querySelectorAll("span")[1].textContent !== "👩‍💻" ||
      graphemeItems.some((item) => !item.textContent?.includes("入力元不明・速度：不明"))) {
    throw new Error("表示上の文字が属性境界で分割されました");
  }
  const colorView = createAttributeView({
    id: "2", title: "", text: "あいうえお", updatedAt: "2026-01-01T00:00:00.000Z",
    spans: [
      { start: 0, end: 1, kind: "typed", speed: "slow" },
      { start: 1, end: 2, kind: "typed", speed: "medium" },
      { start: 2, end: 3, kind: "typed", speed: "fast" },
      { start: 3, end: 4, kind: "typed", speed: "unknown" },
      { start: 4, end: 5, kind: "pasted", speed: "unknown" },
    ],
  });
  document.body.append(colorView);
  const colorItems = [...colorView.querySelectorAll("ol > li")];
  const colors = colorItems.map((item) => getComputedStyle(item.querySelectorAll("span")[1]).color);
  const legendLabels = [...colorView.querySelectorAll("[data-attribute-legend] li")].map((item) => item.firstElementChild?.textContent);
  if (new Set(colors.slice(0, 4)).size !== 4 || colors[3] !== colors[4] ||
      !colorItems[0].textContent?.includes("直接入力・速度：遅い") ||
      !colorItems[1].textContent?.includes("直接入力・速度：普通") ||
      !colorItems[2].textContent?.includes("直接入力・速度：速い") ||
      !colorView.querySelector("[data-attribute-legend]")?.textContent?.includes("色で見分けにくい場合も、文字で区分を確認できます") ||
      legendLabels.length !== 6) {
    throw new Error("速度の配色または文字による区分が正しくありません");
  }
  result.textContent = "PASS";
} catch (error) {
  result.textContent = `FAIL: ${String(error)}`;
}
