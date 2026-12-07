import assert from "node:assert/strict";
import test from "node:test";
import { createShare, resolveShare, revokeShare } from "../src/core/shared-document.ts";
import type { TenoteDocument } from "../src/contracts/document.ts";

const base: TenoteDocument = { id: "doc", title: "題", text: "元の本文", updatedAt: "2026-12-07T00:00:00.000Z", spans: [
  { start: 0, end: 1, kind: "typed", speed: "fast" },
] };
const active = (document: TenoteDocument = base) => ({ ownerId: "owner", document, deletedAt: null });

test("固定版は作成時の本文と属性を保ち、返却値の変更が保存状態に混ざらない", async () => {
  const original = structuredClone(base);
  const { token, record } = await createShare("owner", original, "snapshot");
  assert.match(token, /^[0-9a-f]{64}$/);
  assert.notEqual(record.tokenHash, token);
  original.text = "更新";
  original.spans[0].kind = "unknown";
  const snapshot = await resolveShare(record, token, async () => active(original));
  assert.deepEqual(snapshot, { title: "題", text: "元の本文", spans: base.spans });
  assert.ok(snapshot);
  snapshot.spans[0].kind = "pasted";
  assert.deepEqual((await resolveShare(record, token, async () => active(original)))?.spans, base.spans);
});

test("最新版は参照時の本文を返し、別の文書を誤って公開しない", async () => {
  const { token, record } = await createShare("owner", base, "latest");
  const current = { ...structuredClone(base), text: "最新" };
  const result = await resolveShare(record, token, async (id) => id === "doc" ? active(current) : null);
  assert.deepEqual(result, { title: "題", text: "最新", spans: current.spans });
  assert.equal(await resolveShare(record, token, async () => active({ ...current, id: "other" })), null);
  assert.equal(await resolveShare(record, token, async () => null), null);
});

test("トークン不一致と共有停止では本文を返さず、所有者以外は停止できない", async () => {
  const first = await createShare("owner", base, "latest");
  const second = await createShare("owner", base, "latest");
  assert.notEqual(first.token, second.token);
  let reads = 0;
  const load = async () => { reads++; return active(); };
  assert.equal(await resolveShare(first.record, second.token, load), null);
  assert.equal(await resolveShare(first.record, "invalid", load), null);
  assert.equal(revokeShare(first.record, "other"), null);
  assert.equal(reads, 0);
  const revoked = revokeShare(first.record, "owner");
  assert.ok(revoked?.revoked);
  assert.equal(await resolveShare(revoked, first.token, load), null);
  assert.equal(reads, 0);
});

test("削除中はどちらの共有も非公開、復元後は停止されていないリンクのみ再開する", async () => {
  for (const mode of ["snapshot", "latest"] as const) {
    const { token, record } = await createShare("owner", base, mode);
    const deleted = { ...active(), deletedAt: 1000 };
    assert.equal(await resolveShare(record, token, async () => deleted), null);
    assert.ok(await resolveShare(record, token, async () => active()));
    const revoked = revokeShare(record, "owner");
    assert.ok(revoked);
    assert.equal(await resolveShare(revoked, token, async () => active()), null);
  }
});

test("削除状態を確認できない場合や文書の所有者が異なる場合は公開しない", async () => {
  for (const mode of ["snapshot", "latest"] as const) {
    const { token, record } = await createShare("owner", base, mode);
    assert.equal(await resolveShare(record, token, async () => null), null);
    const unavailable = new Error("unavailable");
    await assert.rejects(resolveShare(record, token, async () => { throw unavailable; }), (error) => error === unavailable);
    assert.equal(await resolveShare(record, token, async () => ({ ...active(), ownerId: "other" })), null);
    assert.equal(await resolveShare(record, token, async () => active({ ...base, id: "other" })), null);
    assert.equal(await resolveShare(record, token, async () => ({ ...active(), deletedAt: undefined } as never)), null);
  }
});

test("無効な所有者と文書 ID を拒否する", async () => {
  await assert.rejects(createShare("", base, "latest"));
  await assert.rejects(createShare("owner", { ...base, id: "" }, "snapshot"));
});
