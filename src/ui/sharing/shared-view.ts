import { HttpSharing } from "../../infrastructure/http-sharing.ts";
import { createAttributeView } from "../editor/attribute-view.ts";

/** 共有文書を読み取り専用で表示する。文字列を HTML として扱わない。 */
export function mountSharedView(root: HTMLElement, service: HttpSharing, token: string): void {
  const dom = root.ownerDocument;
  const main = dom.createElement("main");
  const status = dom.createElement("p"); status.setAttribute("role", "status"); status.textContent = "共有文書を読み込み中…";
  main.append(status); root.replaceChildren(main);
  void (async () => {
    try {
      const shared = await service.resolve(token);
      if (!shared) { status.textContent = "共有文書が見つからないか、公開が停止されています。"; return; }
      const heading = dom.createElement("h1"); heading.textContent = shared.title.trim() || "無題の文書";
      const text = dom.createElement("p"); text.style.whiteSpace = "pre-wrap"; text.textContent = shared.text;
      const note = dom.createElement("p"); note.textContent = "共有文書は閲覧専用です。";
      const attributes = createAttributeView({ id: "shared", ...shared, updatedAt: "2026-01-01T00:00:00.000Z" });
      main.replaceChildren(heading, note, text, attributes);
    } catch { status.textContent = "共有文書を読み込めませんでした。"; }
  })();
}
