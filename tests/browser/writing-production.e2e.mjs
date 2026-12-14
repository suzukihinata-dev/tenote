import { test } from "node:test";
import { ok, strictEqual } from "node:assert";
import { readFile } from "node:fs/promises";
import { openHttpApp, SAMPLE } from "./http-app-harness.mjs";
import { answerConfirm, confirmDialogOf, PUBLISH, UNPUBLISH } from "./confirm-helpers.mjs";

// 本番と同じ設定（HTTP API 版・focusMode 有効）で、記事一覧の行、執筆画面のツールバー、公開設定のパネル、「…」のメニュー、
// 入力欄の太さ、公開中・下書きのバッジ、表示名の案内を確かめる。通信は模擬 API。

const body = page => page.getByLabel("本文", { exact: true });
const title = page => page.getByLabel("タイトル", { exact: true });
const save = page => page.getByRole("button", { name: "保存", exact: true });
const noHorizontalScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
const openArticle = async (page, name) => {
  await page.locator("[data-documents] .document-list__open", { hasText: name }).first().click();
  await body(page).waitFor();
};
const row = (page, name) => page.locator(".document-list__row").filter({ has: page.locator(".document-list__open", { hasText: name }) });

test("記事一覧の確認中でない行は 56px 以下の1行で、長いタイトルは「…」で省略され、320px でも横スクロールがない", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t);
  try {
    for (const [width, height] of [[1440, 900], [390, 844], [320, 700]]) {
      await page.setViewportSize({ width, height });
      // bob の一覧には、とても長いタイトルの記事がある。alice の一覧には、無題の記事がある。
      for (const user of ["alice", "bob"]) {
        await open("documents", { user });
        await page.locator(".document-list__row").first().waitFor();
        // 公開状態が決まってから（確認中の行ではなく）測る。
        await page.locator('.document-list__state[data-state="checking"]').first().waitFor({ state: "detached" });
        const rows = await page.locator(".document-list__row").all();
        ok(rows.length >= 2);
        for (const item of rows) {
          const box = await item.boundingBox();
          ok(box.height <= 56, `${width}px ${user}: 行の高さ ${box.height}`);
          // 状態・タイトル・日時・共有・削除が同じ1行にある（縦の中心がそろう）。
          const parts = [".document-list__state", ".document-list__open", "time", '[aria-label$="を共有"]', '[aria-label$="を削除"]'];
          const centers = [];
          for (const selector of parts) {
            const part = await item.locator(selector).boundingBox();
            ok(part, `${width}px: ${selector} が見えない`);
            ok(part.y >= box.y - 1 && part.y + part.height <= box.y + box.height + 1, `${width}px: ${selector} が行の外にある`);
            centers.push(part.y + part.height / 2);
          }
          ok(Math.max(...centers) - Math.min(...centers) < 8, `${width}px: 折り返している ${centers}`);
          // 共有と削除のアイコンは 44×44px 以上。
          for (const selector of ['[aria-label$="を共有"]', '[aria-label$="を削除"]']) {
            const icon = await item.locator(selector).boundingBox();
            ok(icon.width >= 44 && icon.height >= 44, `${width}px: ${selector} の大きさ ${icon.width}×${icon.height}`);
          }
          // 並び順は 状態 → タイトル → 日時 → 共有 → 削除（左から右）。
          const lefts = [];
          for (const selector of parts) lefts.push((await item.locator(selector).boundingBox()).x);
          deepSorted(lefts, `${width}px: 並び順 ${lefts}`);
        }
        strictEqual(await noHorizontalScroll(page), true, `${width}px ${user}: 横スクロール`);
        // 狭い幅では、長いタイトルがはみ出した分を「…」で省略する（タイトルを縮め、日時とアイコンは縮めない）。
        if (user === "bob" && width <= 390) {
          const long = page.locator(".document-list__open", { hasText: "長いタイトルの記事でも" });
          const clipped = await long.evaluate(element => ({ over: element.scrollWidth > element.clientWidth, overflow: getComputedStyle(element).textOverflow, wrap: getComputedStyle(element).whiteSpace }));
          strictEqual(clipped.over, true, `${width}px: 長いタイトルが省略されていない`);
          strictEqual(clipped.overflow, "ellipsis");
          strictEqual(clipped.wrap, "nowrap");
        }
      }
    }
  } finally { await close(); }
});

function deepSorted(values, message) { for (let index = 1; index < values.length; index++) ok(values[index] > values[index - 1], message); }

test("「新規作成」は一覧の最後の行にあり、空の一覧では空の文言の下にある", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await page.locator(".document-list__row").first().waitFor();
    const items = page.locator(".document-list__items > li");
    const count = await items.count();
    strictEqual(await items.nth(count - 1).locator("[data-create]").count(), 1);
    strictEqual(await page.locator("[data-create]").count(), 1);
    strictEqual(await page.getByRole("button", { name: "新規作成", exact: true }).textContent(), "新規作成");
    // 一覧の中でいちばん下にある（ほかの行より下）。
    const createBox = await page.locator("[data-create]").boundingBox();
    for (const item of await page.locator(".document-list__row").all()) ok((await item.boundingBox()).y < createBox.y);

    await open("documents", { user: "alice", seed: "empty" });
    const empty = page.locator(".document-list__empty");
    await empty.waitFor();
    strictEqual(await empty.textContent(), "記事はまだありません。");
    strictEqual(await page.locator(".document-list__row").count(), 0);
    const emptyBox = await empty.boundingBox();
    const emptyCreate = await page.locator("[data-create]").boundingBox();
    ok(emptyCreate.y > emptyBox.y + emptyBox.height - 1, "空の文言の下に置く");
  } finally { await close(); }
});

test("執筆画面に「保存と共有について」はなく、保存先の説明はアカウント設定の「保存とデータについて」にある", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await page.locator(".document-list__row").first().waitFor();
    strictEqual(await page.getByText("保存と共有について").count(), 0);
    strictEqual(await page.locator("details").count(), 0);
    strictEqual(await page.getByRole("heading", { name: "記事の執筆" }).count(), 0);
    await openArticle(page, "朝の散歩");
    strictEqual(await page.getByText("保存と共有について").count(), 0);
    strictEqual(await page.getByText(/Neon に送られ/).isVisible(), false);
    // アカウント設定に、保存先・削除と復元・バックアップの説明がある。共有と書き出しの注意は含まない。
    await page.locator("[data-view-button='account']").click();
    await page.locator("[data-account-item='account']").click();
    await page.getByRole("heading", { name: "保存とデータについて" }).waitFor();
    const text = await page.locator("[data-storage-text]").textContent();
    ok(text.includes("Neon に送られ") && text.includes("30日間復元できます") && text.includes("バックアップ"));
    ok(!text.includes("共有リンク") && !text.includes("書き出し"));
    // 共有リンクの注意は共有の画面にある。
    await page.locator("[data-view-button='documents']").click();
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await page.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    await page.getByText(/URL を知る人は誰でも閲覧でき/).first().waitFor();
  } finally { await close(); }
});

test("行のどこを押しても記事が開き、共有・削除のアイコンは行を開かずに操作する。削除の確認中は2行になり、キャンセルで1行に戻る", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await page.locator(".document-list__row").first().waitFor();
    const walk = row(page, "朝の散歩");
    // 日時・状態のアイコン・行の余白のどこを押しても開く。
    // 行全体を覆う ::after がポインターを受けるので、要素ではなく画面上の位置を押す。
    const pressAt = async (locator, position) => { const box = await locator.boundingBox(); await page.mouse.click(box.x + (position?.x ?? box.width / 2), box.y + (position?.y ?? box.height / 2)); };
    for (const target of [walk.locator("time"), walk.locator(".document-list__state"), walk]) {
      if (target === walk) await pressAt(walk, { x: 400, y: 10 });
      else await pressAt(target);
      await body(page).waitFor();
      strictEqual(await title(page).inputValue(), "朝の散歩");
      await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
      await page.locator(".document-list__row").first().waitFor();
    }
    // 共有のアイコンは、記事を開かずに共有のダイアログを開く。Esc で閉じると、共有のアイコンにフォーカスが戻る。
    await walk.getByRole("button", { name: "「朝の散歩」を共有" }).click();
    await page.getByRole("dialog", { name: "「朝の散歩」の共有" }).waitFor();
    strictEqual(await body(page).count(), 0);
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "detached" });
    strictEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "「朝の散歩」を共有");
    await page.locator(".document-list__row").first().waitFor();
    // 削除のアイコンは、記事を開かずに行の中で確認を出す。確認中は2行になり、キャンセルで1行に戻る。
    const plan = row(page, "週末の計画");
    await plan.waitFor();
    const before = (await plan.boundingBox()).height;
    ok(before <= 56);
    await plan.getByRole("button", { name: "「週末の計画」を削除" }).click();
    strictEqual(await body(page).count(), 0);
    await plan.getByText("「週末の計画」を削除しますか？ 削除後30日間は復元できます。").waitFor();
    ok((await plan.boundingBox()).height > before + 30, "確認中は2行になる");
    // 元に戻せない操作なので最初のフォーカスは「キャンセル」。質問文は両方のボタンの説明として読み上げる。
    strictEqual(await page.evaluate(() => document.activeElement?.textContent), "キャンセル");
    for (const name of ["削除する", "キャンセル"]) {
      strictEqual(await plan.getByRole("button", { name }).evaluate(button => document.getElementById(button.getAttribute("aria-describedby"))?.textContent), "「週末の計画」を削除しますか？ 削除後30日間は復元できます。");
    }
    await plan.getByRole("button", { name: "キャンセル" }).click();
    ok(Math.abs((await plan.boundingBox()).height - before) < 1, "キャンセルで1行に戻る");
    strictEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "「週末の計画」を削除");
    // 削除すると行が消え、フォーカスは「新規作成」へ移る。
    await plan.getByRole("button", { name: "「週末の計画」を削除" }).click();
    await plan.getByRole("button", { name: "削除する" }).click();
    await plan.waitFor({ state: "detached" });
    strictEqual(await page.evaluate(() => document.activeElement?.hasAttribute("data-create")), true);
  } finally { await close(); }
});

test("1440×900 で、記事を開いた直後に本文欄と「保存」が画面内にあり、ツールバーはスクロールしても上に残る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await openArticle(page, "朝の散歩");
    strictEqual(await page.evaluate(() => scrollY), 0);
    const field = await body(page).boundingBox();
    const saveBox = await save(page).boundingBox();
    ok(field.y >= 0 && field.y + 100 <= 900, `本文欄の上端 ${field.y}`);
    ok(saveBox.y >= 0 && saveBox.y + saveBox.height <= 900, `保存の位置 ${saveBox.y}`);
    // 見出し「記事の執筆」と二重の枠はない。
    strictEqual(await page.getByRole("heading", { name: "記事の執筆" }).count(), 0);
    strictEqual(await page.locator(".workspace-editor").evaluate(element => getComputedStyle(element).borderTopWidth), "0px");
    // ツールバーは1行で、左に「← 記事一覧」、右に 保存状態・プレビュー・公開設定・保存・「…」の順に並ぶ。
    const toolbar = page.locator(".editor-toolbar");
    const names = ["記事一覧へ戻る", "プレビュー", "公開設定", "保存", "その他"];
    const lefts = [];
    for (const name of names) lefts.push((await page.getByRole("button", { name, exact: true }).boundingBox()).x);
    deepSorted(lefts, `ツールバーの並び ${lefts}`);
    ok((await toolbar.boundingBox()).height <= 70, "ツールバーは1行");
    // 長い本文でスクロールしても、ツールバーは上に残る。
    // 本文欄の中で収まるのでページが短い場合に備え、試験のために本体を縦に伸ばす。
    await page.evaluate(() => { document.body.style.minHeight = "3000px"; window.scrollTo(0, 600); });
    ok(await page.evaluate(() => scrollY) > 300);
    const stuck = await toolbar.boundingBox();
    ok(Math.abs(stuck.y) < 1, `ツールバーの位置 ${stuck.y}`);
    ok(await save(page).isVisible());
    const stuckSave = await save(page).boundingBox();
    ok(stuckSave.y >= 0 && stuckSave.y + stuckSave.height <= 900);
  } finally { await close(); }
});

test("390px でもツールバーは1行に収まり、ボタンは 44px 以上で、横スクロールがない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 390, height: 844 } });
  try {
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await open("documents", { user: "alice" });
      await openArticle(page, "朝の散歩");
      const toolbar = await page.locator(".editor-toolbar__bar").boundingBox();
      ok(toolbar.height <= 56, `${width}px: ツールバーの高さ ${toolbar.height}`);
      for (const name of ["記事一覧へ戻る", "プレビュー", "公開設定", "保存", "その他"]) {
        const box = await page.getByRole("button", { name, exact: true }).boundingBox();
        ok(box.width >= 44 && box.height >= 44, `${width}px: ${name} ${box.width}×${box.height}`);
        ok(box.y >= toolbar.y - 1 && box.y + box.height <= toolbar.y + toolbar.height + 1, `${width}px: ${name} が1行の外`);
        ok(box.x >= 0 && box.x + box.width <= width, `${width}px: ${name} が画面の外`);
      }
      const saveBox = await save(page).boundingBox();
      ok(saveBox.y + saveBox.height <= 844);
      strictEqual(await noHorizontalScroll(page), true, `${width}px: 横スクロール`);
    }
  } finally { await close(); }
});

test("公開設定のパネルが開閉し、タグの入力と公開・取り消しができる。バッジと保存時の案内も変わる", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    // 一覧の状態アイコン。
    strictEqual(await row(page, "朝の散歩").getByRole("img", { name: "公開中", exact: true }).count(), 1);
    strictEqual(await row(page, "週末の計画").getByRole("img", { name: "下書き", exact: true }).count(), 1);
    // 公開中の記事：「公開中」のバッジと、保存時の案内。
    await openArticle(page, "朝の散歩");
    await page.locator('[data-publication-badge="published"]').waitFor();
    strictEqual(await page.locator("[data-title-badge]").textContent(), "公開中");
    await page.getByText("保存すると、公開中の記事も更新されます。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    // 下書き：「下書き」のバッジで、案内は出ない。
    await openArticle(page, "週末の計画");
    await page.locator('[data-publication-badge="draft"]').waitFor();
    strictEqual(await page.locator("[data-title-badge]").textContent(), "下書き");
    strictEqual(await page.getByText("保存すると、公開中の記事も更新されます。").isVisible(), false);

    // パネルは「公開設定」で開閉する（aria-expanded・aria-controls）。Esc と閉じるボタンで閉じ、ボタンにフォーカスが戻る。
    const toggle = page.getByRole("button", { name: "公開設定", exact: true });
    const panel = page.locator(".publication-controls");
    strictEqual(await panel.isVisible(), false);
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await toggle.getAttribute("aria-controls"), await panel.getAttribute("id"));
    await toggle.click();
    await panel.waitFor();
    strictEqual(await toggle.getAttribute("aria-expanded"), "true");
    strictEqual(await page.evaluate(() => document.activeElement?.tagName), "INPUT");
    await page.keyboard.press("Escape");
    strictEqual(await panel.isVisible(), false);
    strictEqual(await page.evaluate(() => document.activeElement?.textContent.trim()), "公開設定");
    await toggle.click();
    await page.getByRole("button", { name: "パネルを閉じる" }).click();
    strictEqual(await panel.isVisible(), false);
    strictEqual(await toggle.getAttribute("aria-expanded"), "false");
    strictEqual(await page.evaluate(() => document.activeElement?.textContent.trim()), "公開設定");

    // 未保存の間は公開できず、保存してから、タグを入れて公開できる。
    await toggle.click();
    await page.getByLabel("タグ（カンマ区切り・最大10個）").fill("メモ, 週末");
    await panel.getByRole("button", { name: "記事を公開", exact: true }).click();
    await answerConfirm(page, "ok", PUBLISH);
    await panel.getByText("公開しました。", { exact: true }).waitFor();
    await page.locator('[data-publication-badge="published"]').waitFor();
    await page.getByText("保存すると、公開中の記事も更新されます。", { exact: true }).waitFor();
    // 公開を取り消すと、下書きに戻る。
    await panel.getByRole("button", { name: "公開を取り消す" }).click();
    await answerConfirm(page, "ok", UNPUBLISH);
    await panel.getByText("公開を取り消しました。", { exact: true }).waitFor();
    await page.locator('[data-publication-badge="draft"]').waitFor();
    strictEqual(await page.getByText("保存すると、公開中の記事も更新されます。").isVisible(), false);
    // 一覧へ戻ると、状態のアイコンも合わせて更新される（取り消したので下書き）。
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await row(page, "週末の計画").getByRole("img", { name: "下書き", exact: true }).waitFor();
  } finally { await close(); }
});

test("「…」のメニューから本文を書き出せ、「本文のみ。色や入力属性は含まれません」の説明がある", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 }, permissions: [] });
  try {
    await open("documents", { user: "alice" });
    await openArticle(page, "週末の計画");
    const more = page.getByRole("button", { name: "その他", exact: true });
    const item = page.getByRole("button", { name: "テキストを書き出す", exact: true });
    strictEqual(await item.isVisible(), false);
    strictEqual(await more.getAttribute("aria-expanded"), "false");
    // 開閉ボタンと項目のリスト（ARIA の menu ではない）なので、aria-haspopup は付けない。
    strictEqual(await more.getAttribute("aria-haspopup"), null);
    await more.click();
    strictEqual(await more.getAttribute("aria-expanded"), "true");
    await item.waitFor();
    await page.getByText("本文のみ。色や入力属性は含まれません", { exact: true }).waitFor();
    // 説明は項目の補足として読み上げられる。
    ok((await item.getAttribute("aria-describedby")) !== null);
    const download = page.waitForEvent("download");
    await item.click();
    const file = await download;
    strictEqual(file.suggestedFilename(), "週末の計画.txt");
    strictEqual(await readFile(await file.path(), "utf8"), "- 土曜：図書館\n- 日曜：買い物");
    // 項目を選ぶとメニューが閉じ、フォーカスは「…」へ戻る。
    strictEqual(await item.isVisible(), false);
    strictEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "その他");
    // Esc でも閉じ、外側を押しても閉じる。
    await more.click();
    await page.keyboard.press("Escape");
    strictEqual(await item.isVisible(), false);
    // Esc で閉じて戻ったフォーカスでは、ツールチップ「その他」を出さない。
    strictEqual(await more.evaluate(el => getComputedStyle(el, "::after").visibility), "hidden");
    await more.click();
    await page.locator("h1").click();
    strictEqual(await item.isVisible(), false);
  } finally { await close(); }
});

test("表示名が未設定のまま公開しようとすると、公開の前に案内とプロフィール設定へのリンクが出て、「このまま公開する」で続けられる", { timeout: 90000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    // bob は表示名を設定していない。
    await open("documents", { user: "bob" });
    await page.getByRole("button", { name: "新規作成" }).click();
    await title(page).fill("ボブの下書き");
    await body(page).fill("ボブが書いた下書き。");
    await save(page).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    const panel = page.locator(".publication-controls");
    await panel.getByRole("button", { name: "記事を公開", exact: true }).click();
    const notice = panel.locator("[data-display-name-notice]");
    await notice.waitFor();
    await notice.getByText("表示名が未設定です。記事には『tenote ユーザー』と表示されます。", { exact: true }).waitFor();
    const link = notice.getByRole("link", { name: "プロフィール設定を開く" });
    strictEqual(await link.getAttribute("href"), "#account");
    strictEqual(await confirmDialogOf(page).count(), 0, "案内は公開の確認の前に出る");
    // 「このまま公開する」で、今の流れ（確認 → 公開）に進む。
    await notice.getByRole("button", { name: "このまま公開する" }).click();
    await answerConfirm(page, "ok", PUBLISH);
    await panel.getByText("公開しました。", { exact: true }).waitFor();
    await page.locator('[data-publication-badge="published"]').waitFor();
    // 案内のリンクは、アカウント設定のプロフィール設定へ移る。
    await open("documents", { user: "bob" });
    await page.getByRole("button", { name: "新規作成" }).click();
    await title(page).fill("もう一つの下書き");
    await save(page).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    await page.locator(".publication-controls").getByRole("button", { name: "記事を公開", exact: true }).click();
    await page.getByRole("link", { name: "プロフィール設定を開く" }).click();
    await page.getByRole("heading", { name: "プロフィール設定" }).waitFor();
    // 設定を終えて記事に戻ったとき、古い案内が残らない。
    await page.getByRole("button", { name: "記事を書く", exact: true }).click();
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    strictEqual(await page.locator("[data-display-name-notice]").isVisible(), false);
    // 表示名を設定済みの alice は、案内なしで確認に進む。
    await open("documents", { user: "alice" });
    await openArticle(page, "週末の計画");
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    await page.locator(".publication-controls").getByRole("button", { name: "記事を公開", exact: true }).click();
    await answerConfirm(page, "cancel", PUBLISH);
    strictEqual(await page.locator("[data-display-name-notice]").isVisible(), false);
  } finally { await close(); }
});

test("入力欄の文字の太さは 400 で、色の層と本文欄の文字の位置が一致する", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await openArticle(page, "朝の散歩");
    // 本文欄・タイトル欄・タグ欄・プロフィールの欄（ラベルの中にある入力欄）は、ラベルの太字を引き継がず 400。
    const weight = locator => locator.evaluate(element => getComputedStyle(element).fontWeight);
    strictEqual(await weight(body(page)), "400");
    strictEqual(await weight(title(page)), "400");
    strictEqual(await weight(page.locator("[data-attribute-color-layer]")), "400");
    // ラベルの文字自体は太字のまま。
    ok(Number(await page.locator('label[for^="tenote-title-"]').evaluate(element => getComputedStyle(element).fontWeight)) >= 600);
    await page.getByRole("button", { name: "公開設定", exact: true }).click();
    strictEqual(await weight(page.getByLabel("タグ（カンマ区切り・最大10個）")), "400");
    await page.keyboard.press("Escape");
    // 色の層と、本文欄と同じスタイルで作った比較用の要素で、同じ文字の位置が一致する。
    await page.getByRole("switch", { name: "入力の色", exact: true }).evaluate(element => { if (element.getAttribute("aria-checked") !== "true") element.click(); });
    const result = await page.evaluate(() => {
      const textarea = document.querySelector('textarea[aria-label="本文"]');
      const layer = document.querySelector("[data-attribute-color-layer]");
      const style = getComputedStyle(textarea);
      const mirror = document.createElement("div");
      for (const property of ["fontFamily", "fontSize", "fontWeight", "fontStyle", "lineHeight", "letterSpacing", "wordSpacing", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft", "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"]) mirror.style[property] = style[property];
      Object.assign(mirror.style, { position: "absolute", inset: "0", boxSizing: "border-box", whiteSpace: "pre-wrap", overflowWrap: "break-word", overflow: "hidden", visibility: "hidden", borderStyle: "solid", borderColor: "transparent" });
      mirror.textContent = textarea.value;
      layer.parentElement.append(mirror);
      const rects = (root, offsets) => offsets.map(offset => {
        // 文字の位置を、入れ子の span をたどって数える。
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let remaining = offset;
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (remaining < node.length) { const range = document.createRange(); range.setStart(node, remaining); range.setEnd(node, remaining + 1); const rect = range.getClientRects()[0]; return [rect.left, rect.top]; }
          remaining -= node.length;
        }
        return null;
      });
      const offsets = [0, 5, 20, 40, 80, textarea.value.length - 2];
      const mine = rects(layer, offsets); const theirs = rects(mirror, offsets);
      mirror.remove();
      return { mine, theirs, offsets };
    });
    ok(result.mine.every(Boolean) && result.theirs.every(Boolean), JSON.stringify(result));
    result.mine.forEach((point, index) => {
      ok(Math.abs(point[0] - result.theirs[index][0]) < 0.6 && Math.abs(point[1] - result.theirs[index][1]) < 0.6,
        `文字 ${result.offsets[index]} の位置が違う: 色の層 ${point} / 本文欄 ${result.theirs[index]}`);
    });
  } finally { await close(); }
});

test("無題の記事の行には、本文の冒頭が薄い色で出る", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 1440, height: 900 } });
  try {
    await open("documents", { user: "alice" });
    await page.locator(".document-list__row").first().waitFor();
    const lead = page.locator(".document-list__lead");
    strictEqual(await lead.count(), 1);
    strictEqual(await lead.textContent(), "タイトル未定の下書き。書きかけのメモを残しておく。");
    const colors = await page.evaluate(() => ({
      lead: getComputedStyle(document.querySelector(".document-list__lead")).color,
      titled: getComputedStyle(document.querySelector(".document-list__open:not(:has(.document-list__lead))")).color,
      leadWeight: getComputedStyle(document.querySelector(".document-list__lead")).fontWeight,
    }));
    ok(colors.lead !== colors.titled, `冒頭の色 ${colors.lead} とタイトルの色 ${colors.titled} が同じ`);
    strictEqual(colors.leadWeight, "400");
    // 読み上げでは「無題の記事：冒頭」。共有・削除のアイコンの名前にも同じ表示名を使う。
    const name = "無題の記事：タイトル未定の下書き。書きかけのメモを残しておく。";
    await page.getByRole("button", { name, exact: true }).waitFor();
    await page.getByRole("button", { name: `「${name}」を共有`, exact: true }).waitFor();
    await page.getByRole("button", { name: `「${name}」を削除`, exact: true }).waitFor();
    // 本文も空の記事は「無題の記事」。
    await page.getByRole("button", { name: "新規作成" }).click();
    await save(page).click();
    await page.getByText("保存しました。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "記事一覧へ戻る", exact: true }).click();
    await page.getByRole("button", { name: "無題の記事", exact: true }).waitFor();
    void SAMPLE;
  } finally { await close(); }
});

test("共有アイコンのツールチップは、下の行の共有アイコンに重ならない", { timeout: 60000 }, async t => {
  const { page, open, close } = await openHttpApp(t, { viewport: { width: 390, height: 844 } });
  try {
    await open("documents", { user: "alice" });
    await page.locator(".document-list__row").first().waitFor();
    const share = row(page, "朝の散歩").getByRole("button", { name: "「朝の散歩」を共有" });
    await share.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    const box = await share.boundingBox();
    const rowBox = await row(page, "朝の散歩").boundingBox();
    const tip = await share.evaluate(el => {
      const style = getComputedStyle(el, "::after");
      return { visibility: style.visibility, top: parseFloat(style.top), height: parseFloat(style.height) };
    });
    strictEqual(tip.visibility, "visible");
    // 吹き出しの縦の位置は、アイコンの中心に合わせる（行の外へ出ない）。
    ok(tip.height <= rowBox.height);
    ok(box.y >= rowBox.y && box.y + box.height <= rowBox.y + rowBox.height + 1);
  } finally { await close(); }
});
