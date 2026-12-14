/*!
 * @license ISC
 * アイコンの形は lucide-react v0.577.0（https://lucide.dev）から写したもの。依存パッケージとしては追加していない。
 * 利用条件（lucide-react の LICENSE の全文。一部は Feather 由来で MIT）：
 *
 * ISC License
 *
 * Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2026 as part of Feather (MIT). All other copyright (c) for Lucide are held by Lucide Contributors 2026.
 *
 * Permission to use, copy, modify, and/or distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * ---
 *
 * The MIT License (MIT) (for portions derived from Feather)
 *
 * Copyright (c) 2013-2026 Cole Bemis
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */

/** 24×24・線幅2・塗りなしの線画で、色は currentColor に従う。 */
type IconShape = readonly [tag: "path" | "circle" | "rect" | "line", attributes: Readonly<Record<string, string>>];

const shapes = {
  /** Lucide: house */
  house: [
    ["path", {"d": "M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"}],
    ["path", {"d": "M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"}],
  ],
  /** Lucide: pen-line */
  penLine: [
    ["path", {"d": "M13 21h8"}],
    ["path", {"d": "M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"}],
  ],
  /** Lucide: user-round */
  userRound: [
    ["circle", {"cx": "12", "cy": "8", "r": "5"}],
    ["path", {"d": "M20 21a8 8 0 0 0-16 0"}],
  ],
  /** Lucide: search */
  search: [
    ["path", {"d": "m21 21-4.34-4.34"}],
    ["circle", {"cx": "11", "cy": "11", "r": "8"}],
  ],
  /** Lucide: trash-2 */
  trash2: [
    ["path", {"d": "M10 11v6"}],
    ["path", {"d": "M14 11v6"}],
    ["path", {"d": "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"}],
    ["path", {"d": "M3 6h18"}],
    ["path", {"d": "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"}],
  ],
  /** Lucide: log-out */
  logOut: [
    ["path", {"d": "m16 17 5-5-5-5"}],
    ["path", {"d": "M21 12H9"}],
    ["path", {"d": "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"}],
  ],
  /** Lucide: settings */
  settings: [
    ["path", {"d": "M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"}],
    ["circle", {"cx": "12", "cy": "12", "r": "3"}],
  ],
  /** Lucide: hard-drive */
  hardDrive: [
    ["path", {"d": "M10 16h.01"}],
    ["path", {"d": "M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"}],
    ["path", {"d": "M21.946 12.013H2.054"}],
    ["path", {"d": "M6 16h.01"}],
  ],
  /** Lucide: x */
  x: [
    ["path", {"d": "M18 6 6 18"}],
    ["path", {"d": "m6 6 12 12"}],
  ],
  /** Lucide: globe */
  globe: [
    ["circle", {"cx": "12", "cy": "12", "r": "10"}],
    ["path", {"d": "M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"}],
    ["path", {"d": "M2 12h20"}],
  ],
  /** Lucide: file-pen-line */
  filePenLine: [
    ["path", {"d": "M14.364 13.634a2 2 0 0 0-.506.854l-.837 2.87a.5.5 0 0 0 .62.62l2.87-.837a2 2 0 0 0 .854-.506l4.013-4.009a1 1 0 0 0-3.004-3.004z"}],
    ["path", {"d": "M14.487 7.858A1 1 0 0 1 14 7V2"}],
    ["path", {"d": "M20 19.645V20a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l2.516 2.516"}],
    ["path", {"d": "M8 18h1"}],
  ],
  /** Lucide: share-2 */
  share2: [
    ["circle", {"cx": "18", "cy": "5", "r": "3"}],
    ["circle", {"cx": "6", "cy": "12", "r": "3"}],
    ["circle", {"cx": "18", "cy": "19", "r": "3"}],
    ["line", {"x1": "8.59", "x2": "15.42", "y1": "13.51", "y2": "17.49"}],
    ["line", {"x1": "15.41", "x2": "8.59", "y1": "6.51", "y2": "10.49"}],
  ],
  /** Lucide: plus */
  plus: [
    ["path", {"d": "M5 12h14"}],
    ["path", {"d": "M12 5v14"}],
  ],
  /** Lucide: ellipsis */
  ellipsis: [
    ["circle", {"cx": "12", "cy": "12", "r": "1"}],
    ["circle", {"cx": "19", "cy": "12", "r": "1"}],
    ["circle", {"cx": "5", "cy": "12", "r": "1"}],
  ],
  /** Lucide: copy */
  copy: [
    ["rect", {"width": "14", "height": "14", "x": "8", "y": "8", "rx": "2", "ry": "2"}],
    ["path", {"d": "M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"}],
  ],
  /** Lucide: arrow-left */
  arrowLeft: [
    ["path", {"d": "m12 19-7-7 7-7"}],
    ["path", {"d": "M19 12H5"}],
  ],
  /** Lucide: chevron-right */
  chevronRight: [
    ["path", {"d": "m9 18 6-6-6-6"}],
  ],
  /** Lucide: circle-dashed */
  circleDashed: [
    ["path", {"d": "M10.1 2.182a10 10 0 0 1 3.8 0"}],
    ["path", {"d": "M13.9 21.818a10 10 0 0 1-3.8 0"}],
    ["path", {"d": "M17.609 3.721a10 10 0 0 1 2.69 2.7"}],
    ["path", {"d": "M2.182 13.9a10 10 0 0 1 0-3.8"}],
    ["path", {"d": "M20.279 17.609a10 10 0 0 1-2.7 2.69"}],
    ["path", {"d": "M21.818 10.1a10 10 0 0 1 0 3.8"}],
    ["path", {"d": "M3.721 6.391a10 10 0 0 1 2.7-2.69"}],
    ["path", {"d": "M6.391 20.279a10 10 0 0 1-2.69-2.7"}],
  ],
  /** Lucide: triangle-alert */
  triangleAlert: [
    ["path", {"d": "m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"}],
    ["path", {"d": "M12 9v4"}],
    ["path", {"d": "M12 17h.01"}],
  ],
  /** Lucide: eye */
  eye: [
    ["path", {"d": "M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"}],
    ["circle", {"cx": "12", "cy": "12", "r": "3"}],
  ],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconName = keyof typeof shapes;

const SVG_NS = "http://www.w3.org/2000/svg";

/** 装飾のSVGを作る。名前は隣のボタンの aria-label や文字が担うので、読み上げからは外す。 */
export function createIcon(doc: Document, name: IconName): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, "svg");
  for (const [key, value] of Object.entries({
    viewBox: "0 0 24 24", width: "24", height: "24", fill: "none", stroke: "currentColor",
    "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false",
  })) svg.setAttribute(key, value);
  svg.classList.add("icon");
  for (const [tag, attributes] of shapes[name] as readonly IconShape[]) {
    const element = doc.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
    svg.append(element);
  }
  return svg;
}
