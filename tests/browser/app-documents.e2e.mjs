import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { looks } from "./attribute-helpers.mjs";
import { answerConfirm, DISCARD, SIGN_OUT } from "./confirm-helpers.mjs";

test("アプリで保存した記事を再読み込み後に開き、本文と属性の表示を復元して編集を続けられる", { timeout: 60000 }, async (t) => {
  const { page, context, mount, ranges, setTime, close } = await openApp(t, { permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const field = page.getByLabel("本文");
    const title = page.getByLabel("タイトル");
    const save = () => page.getByRole("button", { name: "保存", exact: true }).click();
    const saved = () => page.getByText("保存しました。", { exact: true }).waitFor();
    const clickDocument = (name) => page.getByRole("button", { name, exact: true }).click();
    /** 一覧から記事を開き、編集画面がその記事に切り替わるまで待つ。 */
    const open = async (name) => {
      await clickDocument(name);
      await page.waitForFunction((name) => document.querySelector("input[aria-label=タイトル]")?.value === name, name);
    };
    const typeAtEnd = async (text) => {
      await field.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
      await page.keyboard.type(text);
    };
    const savedList = () => page.locator("[data-documents] .document-list__open").allTextContents();

    await mount({ controlledClock: true });
    // 保存先の説明は執筆画面ではなく、アカウント設定の「保存とデータについて」に出る（執筆画面には出ない）。
    strictEqual(await page.getByText(/保存は暫定の仕組みで、記事はこのブラウザー内にだけ保存されます/).isVisible(), false);
    await page.locator('[data-view-button="account"]').click();
    await page.locator('[data-account-item="account"]').click();
    await page.getByRole("heading", { name: "保存とデータについて" }).waitFor();
    await page.getByText(/保存は暫定の仕組みで、記事はこのブラウザー内にだけ保存されます/).waitFor();
    await page.getByText(/別のアカウントでログインしても保存された記事を読んだり変更したりできます/).waitFor();
    await page.locator('[data-view-button="documents"]').click();

    // 入力属性を持つ記事を作る。速度は注入した時計で決める。
    await page.getByRole("button", { name: "新規作成" }).click();
    await title.fill("最初の記事");
    await field.focus();
    await page.keyboard.type("a");
    await setTime(1300);
    await page.keyboard.type("b");
    await page.evaluate(() => navigator.clipboard.writeText("貼付\n二行"));
    await page.keyboard.press(`${modifier}+v`);
    await page.keyboard.insertText("確定");
    const firstText = "ab貼付\n二行確定";
    strictEqual(await field.inputValue(), firstText);
    const firstRanges = [
      { label: "直接入力・速度：不明：", color: looks.none, text: "a" },
      { label: "直接入力・速度：普通：", color: looks.medium, text: "b" },
      { label: "貼り付け・速度：不明：", color: looks.pasted, text: "貼付\n二行" },
      { label: "入力元不明・速度：不明：", color: looks.none, text: "確定" },
    ];
    deepStrictEqual(await ranges(), firstRanges);
    await page.getByText("未保存の変更があります。", { exact: true }).waitFor();

    // 保存して再読み込みし、一覧から開くと本文と各範囲の表示が復元される。
    await save();
    await saved();
    strictEqual(await page.getByText("未保存の変更があります。", { exact: true }).count(), 0);
    await mount({ controlledClock: true });
    deepStrictEqual(await savedList(), ["最初の記事"]);
    await open("最初の記事");
    strictEqual(await title.inputValue(), "最初の記事");
    strictEqual(await field.inputValue(), firstText);
    deepStrictEqual(await ranges(), firstRanges);

    // 別の記事を保存し、一覧で識別して開ける。
    await page.getByRole("button", { name: "新規作成" }).click();
    strictEqual(await field.inputValue(), "");
    await title.fill("二つ目の記事");
    await field.focus();
    await page.keyboard.type("second");
    await save();
    await saved();
    deepStrictEqual(await savedList(), ["二つ目の記事", "最初の記事"]);
    await mount({ controlledClock: true });
    await open("二つ目の記事");
    strictEqual(await field.inputValue(), "second");

    // 保存していない変更があるまま切り替えようとすると確認を求められる。キャンセルすると編集を保ち、承諾すると切り替わる。
    await typeAtEnd("2");
    await clickDocument("最初の記事");
    await answerConfirm(page, "cancel", DISCARD);
    strictEqual(await field.inputValue(), "second2");
    const opening = open("最初の記事");
    await answerConfirm(page, "ok", DISCARD);
    await opening;
    strictEqual(await field.inputValue(), firstText);
    deepStrictEqual(await ranges(), firstRanges);

    // それぞれの編集を続けて保存でき、再読み込み後も保持される。
    await typeAtEnd("!");
    await save();
    await saved();
    await open("二つ目の記事");
    strictEqual(await field.inputValue(), "second");
    await typeAtEnd("2");
    await save();
    await saved();
    await mount({ controlledClock: true });
    deepStrictEqual(await savedList(), ["二つ目の記事", "最初の記事"]);
    await open("二つ目の記事");
    strictEqual(await title.inputValue(), "二つ目の記事");
    strictEqual(await field.inputValue(), "second2");
    await open("最初の記事");
    strictEqual(await field.inputValue(), `${firstText}!`);
    // 開き直した後に追加入力した文字は、前の入力がないため速度不明になる。それ以前の表示は保たれる。
    deepStrictEqual(await ranges(), [...firstRanges, { label: "直接入力・速度：不明：", color: looks.none, text: "!" }]);

    // 同じ記事を別タブで開き、後から保存しても上書きしない。編集は属性ごと別の記事として保存できる。
    const other = await context.newPage();
    await mount({ controlledClock: true }, other);
    const otherField = other.getByLabel("本文");
    await other.getByRole("button", { name: "二つ目の記事", exact: true }).click();
    await otherField.waitFor();
    await page.getByRole("button", { name: "二つ目の記事", exact: true }).click();
    await page.waitForFunction(() => document.querySelector("input[aria-label=タイトル]")?.value === "二つ目の記事");
    await field.focus();
    await field.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.type("A");
    await save();
    await saved();
    await otherField.focus();
    await otherField.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await other.keyboard.type("B");
    await other.evaluate(() => navigator.clipboard.writeText("先"));
    await otherField.evaluate(el => el.setSelectionRange(0, 0));
    await other.keyboard.press(`${modifier}+v`);
    await other.getByRole("button", { name: "保存", exact: true }).click();
    await other.getByText(/別の場所で記事が変更または削除されたため保存できません/).waitFor();
    strictEqual(await otherField.inputValue(), "先second2B");
    strictEqual(await other.getByText("保存しました。", { exact: true }).count(), 0);
    await other.getByRole("button", { name: "別の記事として保存", exact: true }).click();
    // 結果はツールバーの2行目にも出る（画面の外の状態文だけにしない）。
    await other.locator("[data-save-notice]").getByText(/別の記事として保存しました。現在の元の記事の編集は未保存のままです/).waitFor();
    await mount({ controlledClock: true });
    deepStrictEqual(await savedList(), ["二つ目の記事（コピー）", "二つ目の記事", "最初の記事"]);
    await open("二つ目の記事");
    strictEqual(await field.inputValue(), "second2A");
    await open("二つ目の記事（コピー）");
    strictEqual(await field.inputValue(), "先second2B");
    // 貼り付けた文字は貼り付け、開いた後に直接入力した文字は速度不明として、属性ごと保存されている。
    deepStrictEqual(await ranges(), [
      { label: "貼り付け・速度：不明：", color: looks.pasted, text: "先" },
      { label: "直接入力・速度：不明：", color: looks.none, text: "second2B" },
    ]);
    await other.close();

    // 保存に失敗した場合は成功と示さず、編集内容を保ったまま再試行できる。
    await page.getByRole("button", { name: "新規作成" }).click();
    await title.fill("保存に失敗する記事");
    await field.focus();
    await page.keyboard.type("fail");
    await page.evaluate(() => {
      const original = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function () {
        IDBFactory.prototype.open = original;
        throw new Error("テスト用の保存失敗");
      };
    });
    await save();
    const failure = "保存できませんでした。保存を押して再試行してください。";
    await page.getByText(failure, { exact: true }).waitFor();
    strictEqual(await page.getByText("保存しました。", { exact: true }).count(), 0);
    strictEqual(await field.inputValue(), "fail");
    strictEqual(await page.getByRole("button", { name: "保存に失敗する記事", exact: true }).count(), 0);
    await save();
    await page.getByText(failure, { exact: true }).waitFor({ state: "detached" });
    await saved();
    await page.getByRole("button", { name: "保存に失敗する記事", exact: true }).waitFor();

    // 削除は対象を示して確認し、取り消せる。確定すると一覧から消え、再読み込み後も残らない。
    const remove = (name) => page.getByRole("button", { name: `「${name}」を削除`, exact: true }).click();
    await remove("保存に失敗する記事");
    await page.getByText("「保存に失敗する記事」を削除しますか？ 削除後は復元できません。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "キャンセル", exact: true }).click();
    strictEqual(await page.getByRole("button", { name: "保存に失敗する記事", exact: true }).count(), 1);
    strictEqual(await field.inputValue(), "fail");
    await remove("保存に失敗する記事");
    await page.getByRole("button", { name: "削除する", exact: true }).click();
    await page.getByRole("button", { name: "保存に失敗する記事", exact: true }).waitFor({ state: "detached" });
    strictEqual(await field.count(), 0);
    await mount({ controlledClock: true });
    // 別の記事として保存したコピーは残る。
    deepStrictEqual(await savedList(), ["二つ目の記事（コピー）", "二つ目の記事", "最初の記事"]);
  } finally {
    await close();
  }
});
