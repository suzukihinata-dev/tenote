/** 位置は JavaScript の文字列と同じ UTF-16 コード単位、開始を含み終了を含まない。 */
export type InputKind = "typed" | "ime" | "pasted" | "unknown";
export type SpeedBand = "slow" | "medium" | "fast" | "unknown";

export interface TextSpan {
  start: number;
  end: number;
  kind: InputKind;
  speed: SpeedBand;
}

export interface TenoteDocument {
  id: string;
  title: string;
  text: string;
  spans: TextSpan[];
  updatedAt: string;
  /** 保存先が競合検出に使う版。本文や入力属性ではなく、保存先間で共有しない。 */
  storageVersion?: string;
}

export type RepositoryError = "not_found" | "unavailable" | "invalid_data";
export type Result<T> = { ok: true; value: T } | { ok: false; error: RepositoryError };

/** 保存先を隠す境界。現状の実装はメモリ上の仮実装のみ。 */
export interface DocumentRepository {
  list(): Promise<Result<TenoteDocument[]>>;
  get(id: string): Promise<Result<TenoteDocument>>;
  save(document: TenoteDocument): Promise<Result<TenoteDocument>>;
  delete(id: string): Promise<Result<void>>;
}
