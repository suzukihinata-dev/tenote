import type { InputKind, SpeedBand, TenoteDocument } from "../contracts/document.ts";
import { DocumentHistory } from "./document-history.ts";
import { replaceText } from "./document-edit.ts";

/** 呼び出し側が操作前の選択範囲と操作後の本文から確認できた置換。 */
export interface ConfirmedEdit {
  start: number;
  end: number;
  text: string;
  kind: InputKind;
  speed: SpeedBand;
}

/** 入力元の判定は行わず、確定した置換と編集履歴を結び付ける。 */
export class EditOperationSession {
  private readonly history: DocumentHistory;

  constructor(initial: TenoteDocument) {
    this.history = new DocumentHistory(initial);
  }

  snapshot(): TenoteDocument {
    return this.history.snapshot();
  }

  /**
   * before は操作直前の本文。古い観測値は拒否する。
   * 置換範囲を特定できない場合は属性を推測せず全範囲を不明にする。
   */
  apply(before: string, after: string, edit: ConfirmedEdit | null): TenoteDocument {
    const current = this.history.snapshot();
    if (before !== current.text) throw new Error("操作前の本文が編集中の文書と一致しません");
    if (before === after && edit === null) return current;

    let next: TenoteDocument;
    if (edit === null) {
      next = { ...current, text: after, spans: [] };
    } else {
      next = replaceText(current, edit.start, edit.end, edit.text, { kind: edit.kind, speed: edit.speed });
      if (next.text !== after) throw new Error("置換結果が操作後の本文と一致しません");
    }
    // 同じ文字列への貼り直しでも入力元が変わる。本文だけで変更を判定しない。
    if (before === after && JSON.stringify(current.spans) === JSON.stringify(next.spans)) return current;
    this.history.apply(next);
    return this.history.snapshot();
  }

  /** タイトルを変える。本文と属性の編集履歴は保たれ、元に戻す・やり直しでもタイトルは変わらない。 */
  rename(title: string): void { this.history.rename(title); }

  undo(): TenoteDocument | null { return this.history.undo(); }
  redo(): TenoteDocument | null { return this.history.redo(); }
}
