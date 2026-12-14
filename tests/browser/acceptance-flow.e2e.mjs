import { test } from "node:test";
import { deepStrictEqual, strictEqual } from "node:assert";
import { openApp } from "./app-harness.mjs";
import { looks, readLegend } from "./attribute-helpers.mjs";

// 表示の定義（入力属性の表示）に対応する、ブラウザで計算された見た目。速度は文字色、貼り付けはハイライト、不明は色なし。
const typedUnknown = (text) => ({ label: "直接入力・速度：不明：", color: looks.none, text });

/** 要件定義書の「受け入れ確認の流れ」(1〜5) をアプリ本体でなぞる。 */
test("受け入れ確認の流れ：作成と変換を含む入力、速度と貼り付けの混在、編集と履歴、保存と再読み込み、保存失敗と削除", { timeout: 60000 }, async (t) => {
  const { page, context, mount, ranges, setTime, close } = await openApp(t, { permissions: ["clipboard-read", "clipboard-write"] });
  try {
    const modifier = process.platform === "darwin" ? "Meta" : "Control";
    const field = page.getByLabel("本文");
    const title = page.getByLabel("タイトル");
    const save = () => page.getByRole("button", { name: "保存", exact: true }).click();
    const saved = () => page.getByText("保存しました。", { exact: true }).waitFor();
    const open = async (name) => {
      await page.getByRole("button", { name, exact: true }).click();
      await page.waitForFunction((name) => document.querySelector("input[aria-label=タイトル]")?.value === name, name);
    };
    const protocol = await context.newCDPSession(page);
    /** ブラウザの開発者向けプロトコルで日本語の変換と確定を模擬する。OS の入力エンジンは経由しない。 */
    const commit = async (reading, word) => {
      const before = await field.inputValue();
      await protocol.send("Input.imeSetComposition", { text: reading, selectionStart: reading.length, selectionEnd: reading.length });
      if (word !== reading) await protocol.send("Input.imeSetComposition", { text: word, selectionStart: word.length, selectionEnd: word.length });
      await protocol.send("Input.insertText", { text: word });
      await page.waitForFunction((text) => document.querySelector("textarea").value === text, before + word);
    };

    await mount({ controlledClock: true });

    // 1. 文書を作成し、日本語の変換を含む文章を入力する。
    await page.getByRole("button", { name: "新しい文書" }).click();
    await title.fill("受け入れ確認");
    await field.focus();
    await commit("きょう", "今日");
    await commit("は", "は");
    await page.keyboard.type("1");
    await setTime(1300);
    await page.keyboard.type("0");
    await commit("じ", "時");
    await commit("です", "です");
    strictEqual(await field.inputValue(), "今日は10時です");

    // 2. 入力速度の異なる文章と貼り付けた文章を混ぜ、凡例と表示が対応することを確認する。
    //   変換の後の最初の直接入力は速度を測れず、その後は前の入力からの間隔で遅い・普通・速いになる。
    await setTime(1900);
    await page.keyboard.type("A");
    await setTime(2500);
    await page.keyboard.type("B");
    await setTime(2800);
    await page.keyboard.type("C");
    await setTime(2900);
    await page.keyboard.type("D");
    await page.evaluate(() => navigator.clipboard.writeText("貼付\n二行"));
    await page.keyboard.press(`${modifier}+v`);
    const mixedText = "今日は10時ですABCD貼付\n二行";
    strictEqual(await field.inputValue(), mixedText);
    const mixed = [
      { label: "日本語変換・速度：不明：", color: looks.none, text: "今日は" },
      typedUnknown("1"),
      { label: "直接入力・速度：普通：", color: looks.medium, text: "0" },
      { label: "日本語変換・速度：不明：", color: looks.none, text: "時です" },
      typedUnknown("A"),
      { label: "直接入力・速度：遅い：", color: looks.slow, text: "B" },
      { label: "直接入力・速度：普通：", color: looks.medium, text: "C" },
      { label: "直接入力・速度：速い：", color: looks.fast, text: "D" },
      { label: "貼り付け・速度：不明：", color: looks.pasted, text: "貼付\n二行" },
    ];
    deepStrictEqual(await ranges(), mixed);
    const legend = await readLegend(page);
    // 各範囲の前の文字は凡例のただ1つの見た目の区分に属し、範囲はその見本と同じ見た目で描かれる。
    for (const item of mixed) {
      const groups = legend.filter(group => group.labels.includes(item.label.slice(0, -1)));
      strictEqual(groups.length, 1, item.label);
      strictEqual(groups[0].look, item.color, item.label);
    }
    // 表示が証明や心情の診断ではない旨を、本文欄の「詳しく」と「入力の特徴」の画面で確認できる。
    const editorDetails = page.locator('[data-attribute-toggle="editor"] [data-attribute-details]');
    await editorDetails.getByText("表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。", { exact: true }).waitFor();
    await editorDetails.getByText("人が書いたか、AI が生成したかを判定するものではありません。", { exact: true }).waitFor();
    await page.locator('[data-view-button="attributes"]').click();
    const attributes = page.locator('[data-view="attributes"]');
    await attributes.getByText("表示は入力の特徴を示すもので、執筆者や心情を証明するものではありません。", { exact: true }).waitFor();
    await attributes.getByText("人が書いたか、AI が生成したかを判定するものではありません。", { exact: true }).waitFor();
    await page.locator('[data-view-button="documents"]').click();
    await field.focus();

    // 3. 途中への挿入、削除、元に戻す・やり直しの後も、本文と各範囲の表示が対応する。
    await field.evaluate(el => el.setSelectionRange(3, 3));
    await page.keyboard.type("x");
    const insertedText = "今日はx10時ですABCD貼付\n二行";
    strictEqual(await field.inputValue(), insertedText);
    // 挿入した文字は速度不明の直接入力になり、同じ属性の直後の文字と一つの範囲にまとまる。
    const inserted = [mixed[0], typedUnknown("x1"), ...mixed.slice(2)];
    deepStrictEqual(await ranges(), inserted);
    await page.keyboard.press("Backspace");
    strictEqual(await field.inputValue(), mixedText);
    deepStrictEqual(await ranges(), mixed);
    await page.keyboard.press(`${modifier}+z`);
    strictEqual(await field.inputValue(), insertedText);
    deepStrictEqual(await ranges(), inserted);
    await page.keyboard.press(`${modifier}+Shift+z`);
    strictEqual(await field.inputValue(), mixedText);
    deepStrictEqual(await ranges(), mixed);

    // 4. 保存して再読み込みし、本文と表示が復元される。
    await save();
    await saved();
    await mount({ controlledClock: true });
    await open("受け入れ確認");
    strictEqual(await field.inputValue(), mixedText);
    deepStrictEqual(await ranges(), mixed);

    // 5. 保存失敗と削除の確認を試し、誤って成功扱いされない。
    await field.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.type("Z");
    await page.evaluate(() => {
      const original = IDBFactory.prototype.open;
      IDBFactory.prototype.open = function () {
        IDBFactory.prototype.open = original;
        throw new Error("テスト用の保存失敗");
      };
    });
    await save();
    await page.getByText("保存できませんでした。保存を押して再試行してください。", { exact: true }).waitFor();
    strictEqual(await page.getByText("保存しました。", { exact: true }).count(), 0);
    // 失敗した保存は反映されず、保存先には前回保存した内容が残る。
    await mount({ controlledClock: true });
    await open("受け入れ確認");
    strictEqual(await field.inputValue(), mixedText);
    const remove = () => page.getByRole("button", { name: "「受け入れ確認」を削除", exact: true }).click();
    await remove();
    await page.getByText("「受け入れ確認」を削除しますか？ 削除後は復元できません。", { exact: true }).waitFor();
    await page.getByRole("button", { name: "キャンセル", exact: true }).click();
    strictEqual(await page.getByRole("button", { name: "受け入れ確認", exact: true }).count(), 1);
    await remove();
    await page.getByRole("button", { name: "削除する", exact: true }).click();
    await page.getByRole("button", { name: "受け入れ確認", exact: true }).waitFor({ state: "detached" });
    await page.getByText("文書を削除しました。", { exact: true }).waitFor();
    await mount({ controlledClock: true });
    strictEqual(await page.getByRole("button", { name: "受け入れ確認", exact: true }).count(), 0);
  } finally {
    await close();
  }
});
