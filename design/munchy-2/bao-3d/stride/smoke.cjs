const { chromium } = require("playwright"),
  assert = require("node:assert/strict"),
  { pathToFileURL } = require("node:url");
async function smoke() {
  const browser = await chromium.launch({
    channel: "chrome",
    args: ["--enable-unsafe-swiftshader"],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1160, height: 745 }, offline: true });
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    await page.goto(pathToFileURL(process.cwd() + "/Bao.html").href);
    await page.waitForSelector("#classic[aria-pressed=true]");
    const image = () => page.locator("canvas").evaluate((el) => el.toDataURL());
    assert(await page.isDisabled("#remove"));
    await page.click("#compare");
    for (let s of ["classic", "burger", "dumpling", "taco", "sushi"]) {
      await page.click("#" + s);
      await page.waitForSelector("#" + s + "[aria-pressed=true]");
      await page.locator("#ref img").evaluate((el) => el.decode());
      assert(await page.locator("#ref img").isVisible());
      assert.equal(await page.getAttribute("#step", "aria-pressed"), String(s !== "classic"));
      assert.equal(await page.getAttribute("#remove", "aria-pressed"), "false");
      if (s !== "classic") {
        const dressed = await image();
        await page.click("#remove");
        assert.equal(await page.getAttribute("#remove", "aria-pressed"), "true");
        assert.equal(await page.getAttribute("#step", "aria-pressed"), "true");
        assert(await page.isDisabled("#fade"));
        assert(dressed !== (await image()), "Removing the wardrobe must change visible geometry");
        await page.click("#remove");
        assert(dressed === (await image()), "Restoring the wardrobe must retain pose and camera");
        if (s !== "sushi") await page.click("#remove");
      }
    }
    const before = await image();
    await page.locator("canvas").press("ArrowRight");
    assert(before !== (await image()));
    const rotated = await image();
    await page.click("#fade");
    await page.click("#remove");
    assert.equal(await page.getAttribute("#fade", "aria-pressed"), "false");
    await page.click("#remove");
    assert(rotated === (await image()), "Restore must keep the rotated view");
    await page.click("#remove");
    await page.click("#reset");
    assert.equal(before === (await image()), true, "Reset must restore the reference camera");
    await page.screenshot({ path: "/tmp/bao-ref-review.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click("#dumpling");
    await page.waitForSelector("#dumpling[aria-pressed=true]");
    await page.locator("#ref img").evaluate((el) => el.decode());
    await page.screenshot({ path: "/tmp/bao-ref-mobile.png" });
    await page.click("#remove");
    await page.click("#compare");
    assert.equal(await page.getAttribute("#remove", "aria-pressed"), "false");
    for (let id of ["stand", "wire", "wire", "fade", "fade", "night", "spin", "reset"])
      await page.click("#" + id);
    assert.equal(await page.getAttribute("#spin", "aria-pressed"), "false");
    assert.deepEqual(errors, []);
    console.log(
      "Outfit removal and restoration, Compare, poses, controls and offline operation passed",
    );
  } finally {
    await browser.close();
  }
}
smoke().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
