// 入力属性の表示（入力の色）を、ブラウザで計算された見た目で読む補助。

/**
 * 見た目の区分ごとの、ブラウザで計算された見た目（src/styles/global.css）。
 * 速度は文字色、貼り付けは「本文の色の文字 on ハイライトの背景」、色なしは本文の色。
 * 見た目は、背景が透明なら文字色だけ、背景があれば「文字色 on 背景色」で表す。
 */
export const looks = {
  fast: "rgb(29, 78, 216)",
  medium: "rgb(22, 101, 52)",
  slow: "rgb(146, 64, 14)",
  pasted: "rgb(38, 56, 50) on rgb(253, 230, 138)",
  none: "rgb(38, 56, 50)",
};

/** アプリの全体のスタイル（入力の色を含む）を読み込む。部品だけを組み立てる試験ページで使う。 */
export async function loadAppStyles(page) {
  await page.evaluate(async () => { await import("/src/styles/global.css"); });
}

/**
 * 「詳しく」を開き、範囲ごとの表示（前の文字・見た目・本文）を読む。scope はトグルの範囲（既定はエディター）。
 * 本文欄で入力を続けられるよう、フォーカスは動かさずに開く（プログラムからの click() はフォーカスを移さない）。
 */
export async function readRanges(page, scope = '[data-attribute-toggle="editor"]') {
  await page.evaluate((scope) => {
    const button = document.querySelector(`${scope} [data-attribute-details-toggle]`);
    if (!button) throw new Error("「詳しく」が見つかりません");
    if (button.getAttribute("aria-expanded") !== "true") button.click();
  }, scope);
  const list = page.locator(`${scope} [data-attribute-details]:not([hidden]) [data-attribute-ranges]`).first();
  await list.waitFor({ state: "attached" });
  return list.evaluate(element => Array.from(element.children).map(item => {
    const style = getComputedStyle(item.lastElementChild);
    const background = style.backgroundColor;
    const color = background === "rgba(0, 0, 0, 0)" ? style.color : `${style.color} on ${background}`;
    return { label: item.firstElementChild.textContent, color, text: item.lastElementChild.textContent };
  }));
}

/**
 * 「詳しく」の凡例を読む。見た目の区分ごとに、見本の見た目と、その中に並ぶ区分の文字と意味を返す。
 * readRanges の後に呼ぶ（「詳しく」が開いている必要がある）。
 */
export function readLegend(page, scope = '[data-attribute-toggle="editor"]') {
  return page.locator(`${scope} [data-attribute-details]:not([hidden]) [data-attribute-legend]`).first().evaluate(legend =>
    Array.from(legend.querySelectorAll(":scope > ul > li")).map(item => {
      const style = getComputedStyle(item.firstElementChild);
      const background = style.backgroundColor;
      return {
        tone: item.dataset.attributeTone,
        look: background === "rgba(0, 0, 0, 0)" ? style.color : `${style.color} on ${background}`,
        sample: item.firstElementChild.textContent,
        labels: Array.from(item.querySelectorAll("li")).map(entry => entry.firstElementChild.textContent),
        descriptions: Array.from(item.querySelectorAll("li")).map(entry => entry.lastElementChild.textContent),
      };
    }));
}

/** エディターの色の層の各範囲を、見た目と文字で読む。 */
export function readColorLayer(page) {
  return page.locator("[data-attribute-color-layer] > span").evaluateAll(items => items.map(item => {
    const style = getComputedStyle(item);
    const background = style.backgroundColor;
    return { color: background === "rgba(0, 0, 0, 0)" ? style.color : `${style.color} on ${background}`, text: item.textContent };
  }));
}
