/* Task 179 скриншоты: визуальная проверка приветствия «С новым годом».
 * Открывает /?ny_sweep=preview, ждёт карточку, снимает два кадра:
 * сразу после появления и через секунду (карточка полностью раскрыта).
 * Запуск: node scripts/task179-shots.cjs http://127.0.0.1:3210 [директория]
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const OUT = process.argv[3] || "/tmp/t179-shots";

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  await page.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  const phaseOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="ny-sweep-greeting"]');
      return el ? (el.className.includes("ny-sweep-leaving") ? "leaving" : "shown") : "absent";
    });
  console.log("phase at appear:", await phaseOf());
  await page.screenshot({ path: OUT + "/preview-appear.png" });
  await page.waitForTimeout(1500);
  console.log("phase at full:", await phaseOf());
  await page.screenshot({ path: OUT + "/preview-full.png" });
  /* Мобильный вид: перезагрузка с узким вьюпортом */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  console.log("phase at mobile:", await phaseOf());
  await page.screenshot({ path: OUT + "/preview-mobile.png" });
  await browser.close();
  console.log("скриншоты:", fs.readdirSync(OUT).join(", "));
})();
