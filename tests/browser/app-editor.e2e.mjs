import { test } from "node:test";
import { strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { readRanges } from "./attribute-helpers.mjs";

test("認証後に新規文書を作り、本文を編集し元に戻せる", { timeout: 30000 }, async (t) => {
  const { page, mount, close } = await openApp(t, { permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    await mount();
    await page.getByRole("button", { name: "新規作成" }).click();
    const field = page.getByLabel("本文");
    // 書き出しメニュー（ローカル版）にも、本文のみを書き出す説明がある。
    await page.getByRole("button", { name: "その他", exact: true }).click();
    await page.getByText("本文のみ。色や入力属性は含まれません", { exact: true }).waitFor();
    await page.getByRole("button", { name: "その他", exact: true }).click();
    await page.getByText("本文のみ。色や入力属性は含まれません", { exact: true }).waitFor({ state: "hidden" });
    await field.focus();
    // 作成したらすぐ本文を入力できる。
    strictEqual(await field.evaluate(el => el === document.activeElement), true);
    await page.keyboard.type("abc");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("Backspace");
    strictEqual(await field.inputValue(), "ac");
    await page.keyboard.press("Enter");
    await page.keyboard.insertText("日本語");
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "a\nc");
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.evaluate(() => navigator.clipboard.writeText("貼付\n二行"));
    await field.evaluate(el => el.setSelectionRange(1, 1));
    await page.keyboard.press(`${modifier}+v`);
    strictEqual(await field.inputValue(), "a貼付\n二行\n日本語c");
    // 範囲ごとの表示は、エディターの「詳しく」で確かめる（「入力の特徴」の画面は廃止）。
    strictEqual((await readRanges(page)).some(range => range.label === "貼り付け・速度：不明："), true);
    await field.focus();
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), "a\n日本語c");
    // 保存はブラウザ内の暫定な保存先へ行う。編集画面自身の保存ボタンは出さず、文書管理のものを一つだけ出す。
    strictEqual(await page.getByRole("button", { name: "保存", exact: true }).count(), 1);
    await page.getByText("未保存の変更があります。", { exact: true }).waitFor();

    // 保存していない変更があるままログアウトするときは確認を求められる。キャンセルすると編集を続けられる。
    const question = "保存していない変更や保存中の内容は失われることがあります。ログアウトしますか？";
    // ログアウトはアカウントのメニューから行う。
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    page.once("dialog", async dialog => { strictEqual(dialog.message(), question); await dialog.dismiss(); });
    await page.getByRole("button", { name: "ログアウト" }).click();
    strictEqual(await field.inputValue(), "a\n日本語c");
    await page.getByRole("button", { name: "アカウント", exact: true }).click();
    page.once("dialog", dialog => dialog.accept());
    await page.getByRole("button", { name: "ログアウト" }).click();
    await page.getByLabel("メールアドレス").waitFor();
    strictEqual(await field.count(), 0);
    strictEqual(await page.locator("[data-documents]").isHidden(), true);
  } finally {
    await close();
  }
});
