import { IndexedDbDocumentRepository } from "../../src/infrastructure/indexeddb-document-repository.ts";
import { mountApp } from "../../src/ui/app.ts";
// 入力の色（速度の文字色と貼り付けのハイライト）は全体のスタイルで付くため、本番の画面と同じく読み込む。
import "../../src/styles/global.css";

/**
 * R1-030 の手動確認用ページ。アプリ本体を模擬認証で起動し、本文入力欄で起きた入力イベントと
 * その時点の表示を記録する。OS の日本語入力エンジンは自動操作できないため、利用者が実際に入力する。
 * 保存先は本番用の保存領域とは別名の IndexedDB にする。
 */
const root = document.querySelector<HTMLElement>("#app")!;
mountApp(root, {
  focusMode: false,
  auth: {
    currentUser: async () => ({ email: "manual-verification@example.invalid" }),
    signIn: async () => {}, signUp: async () => {}, signOut: async () => {},
  },
  repository: new IndexedDbDocumentRepository("tenote-manual-verification"),
});

interface EventEntry {
  seq: number;
  kind: "event";
  at: string;
  type: string;
  trusted: boolean;
  inputType: string | null;
  composing: boolean | null;
  /** キー操作の種類。入力した文字の判別に使い、修飾キーは合わせて記録する。 */
  key: string | null;
  modifiers: string | null;
  data: string | null;
  /** 入力欄の名前 (本文・タイトル) または押したボタンの名前。 */
  field: string;
  value: string;
  start: number | null;
  end: number | null;
}
interface StateEntry {
  seq: number;
  kind: "state";
  at: string;
  value: string | null;
  /** 範囲ごとの表示（前の文字と本文）をそのまま並べる。 */
  ranges: string[];
}
interface LoadEntry {
  seq: number;
  kind: "load";
  at: string;
  userAgent: string;
}
type Entry = EventEntry | StateEntry | LoadEntry;

const storageKey = "tenote-manual-verification-log";
const status = document.querySelector<HTMLElement>("#status")!;
const count = document.querySelector<HTMLElement>("#count")!;
const log = document.querySelector<HTMLOListElement>("#log")!;
const ime = document.querySelector<HTMLSelectElement>("#ime")!;
let entries: Entry[] = [];
try {
  const stored: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
  if (Array.isArray(stored)) entries = stored as Entry[];
} catch { entries = []; }

const isTextField = (target: EventTarget | null): target is HTMLTextAreaElement | HTMLInputElement =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement;

function currentState(): StateEntry {
  const field = root.querySelector<HTMLTextAreaElement>("textarea");
  return {
    seq: entries.length + 1, kind: "state", at: new Date().toISOString(),
    value: field?.value ?? null,
    // 本文欄の「詳しく」（開いているときだけ中身がある）の範囲ごとの表示を読む。プレビューのリストは含めない。
    ranges: Array.from(root.querySelectorAll('[data-attribute-toggle="editor"] [data-attribute-ranges] > li')).map((item) => `${item.firstElementChild?.textContent}${item.lastElementChild?.textContent}`),
  };
}
let timer: number | null = null;
function render(): void {
  count.textContent = `記録: ${entries.length} 件`;
  log.replaceChildren(...entries.slice(-40).map((entry) => {
    const item = document.createElement("li");
    item.textContent = entry.kind === "event" ? entry.type === "click" ? `${entry.seq} ${entry.field} を押した` : `${entry.seq} ${entry.field} ${entry.type}${entry.inputType ? ` (${entry.inputType})` : ""}${entry.key ? ` key=${entry.key}` : ""}${entry.data !== null ? ` data=${JSON.stringify(entry.data)}` : ""} composing=${entry.composing} trusted=${entry.trusted}`
      : entry.kind === "state" ? `${entry.seq} 表示 ${JSON.stringify(entry.ranges)}` : `${entry.seq} ページを読み込んだ`;
    return item;
  }));
}
function persist(): void {
  try { localStorage.setItem(storageKey, JSON.stringify(entries)); }
  catch { status.textContent = "記録をブラウザに保存できませんでした。ページを再読み込みする前に「記録をコピー」してください。"; }
  render();
}
/** 一連の入力が落ち着いた時点の表示を残す。変換の確定は少し遅れて反映されるため、間隔を空けて記録する。 */
function snapshot(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    timer = null;
    entries.push(currentState());
    persist();
  }, 300);
}

const modifiersOf = (event: KeyboardEvent): string | null => {
  const names = [event.metaKey && "Meta", event.ctrlKey && "Ctrl", event.altKey && "Alt", event.shiftKey && "Shift"].filter(Boolean);
  return names.length > 0 ? names.join("+") : null;
};
for (const name of ["keydown", "compositionstart", "compositionupdate", "compositionend", "beforeinput", "input", "paste", "keyup"]) {
  root.addEventListener(name, (event) => {
    if (!isTextField(event.target)) return;
    const target = event.target;
    const detail = event as Event & { inputType?: unknown; isComposing?: unknown; data?: unknown };
    entries.push({
      seq: entries.length + 1, kind: "event", at: new Date().toISOString(), type: event.type, trusted: event.isTrusted,
      inputType: typeof detail.inputType === "string" ? detail.inputType : null,
      composing: typeof detail.isComposing === "boolean" ? detail.isComposing : null,
      key: event instanceof KeyboardEvent ? event.key : null,
      modifiers: event instanceof KeyboardEvent ? modifiersOf(event) : null,
      data: typeof detail.data === "string" ? detail.data : null,
      field: target instanceof HTMLTextAreaElement ? "本文" : "タイトル",
      value: target.value, start: target.selectionStart, end: target.selectionEnd,
    });
    snapshot();
  }, true);
}
// どの操作で表示が変わったか分かるよう、ボタンの操作も記録する。
root.addEventListener("click", (event) => {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const button = event.target;
  entries.push({
    seq: entries.length + 1, kind: "event", at: new Date().toISOString(), type: "click", trusted: event.isTrusted,
    inputType: null, composing: null, key: null, modifiers: null, data: null,
    field: `button:${(button.getAttribute("aria-label") ?? button.textContent ?? "").trim()}`, value: "", start: null, end: null,
  });
  snapshot();
}, true);
entries.push({ seq: entries.length + 1, kind: "load", at: new Date().toISOString(), userAgent: navigator.userAgent });
persist();

document.querySelector<HTMLButtonElement>("#sample")!.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText("一行目\n二行目");
    status.textContent = "サンプルをコピーしました。本文に貼り付けてください。";
  } catch { status.textContent = "コピーできませんでした。別の場所から複数行の文字列をコピーしてください。"; }
});
document.querySelector<HTMLButtonElement>("#clear")!.addEventListener("click", () => {
  entries = [];
  persist();
  status.textContent = "記録を消しました。";
});
document.querySelector<HTMLButtonElement>("#copy")!.addEventListener("click", async () => {
  const payload = JSON.stringify({
    environment: { userAgent: navigator.userAgent, ime: ime.value, copiedAt: new Date().toISOString() },
    entries,
  });
  try {
    await navigator.clipboard.writeText(payload);
    status.textContent = ime.value ? "記録をコピーしました。チャットへ貼り付けてください。" : "記録をコピーしました。日本語入力を選んでから、チャットへ貼り付けてください。";
  } catch {
    // クリップボードが使えない場合は、選択してコピーできるように示す。
    const area = document.createElement("textarea");
    area.readOnly = true;
    area.value = payload;
    area.setAttribute("aria-label", "記録");
    document.body.append(area);
    area.select();
    status.textContent = "クリップボードにコピーできませんでした。下の記録を選択してコピーしてください。";
  }
});
