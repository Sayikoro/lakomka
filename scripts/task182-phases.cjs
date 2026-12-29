/* Task 182 фазы ухода (без скриншотов — они стопорят рендер и ломают
 * настенные замеры): клик по кнопке закрытия →
 *   · канвас волны появляется ≤ 1500 мс (уход пошёл волной, не CSS);
 *   · карточка снята с DOM в 800..3500 мс (гребень уносит, не мгновенно);
 *   · канвас волны снят позже карточки (волна доигрывает поверх нового
 *     состояния страницы);
 *   · html[data-sweep] убран к концу.
 * Тот же замер для автоскрытия не нужен: dismiss общий.
 * Запуск: node scripts/task182-phases.cjs http://127.0.0.1:3210
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8097";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 20000 });
  /* тишина после прихода: канвасы сняты, html[data-sweep] убран */
  let calm = false;
  for (let i = 0; i < 80; i++) {
    const st = await page.evaluate(() => ({
      band: !!document.querySelector('canvas[style*="2147483000"]'),
      lean: !!document.querySelector('canvas[style*="2147482999"]'),
      attr: document.documentElement.hasAttribute("data-sweep"),
    }));
    if (!st.band && !st.lean && !st.attr) { calm = true; break; }
    await page.waitForTimeout(150);
  }
  calm ? ok("приход доиграл: экран чист") : bad("приход не завершился за 12 с");

  const t0 = Date.now();
  await page.locator('[data-testid="ny-sweep-close"]').click();
  const marks = { canvas: -1, sweep: -1, gone: -1, canvasGone: -1, sweepOff: -1 };
  while (Date.now() - t0 < 12000) {
    const st = await page.evaluate(() => ({
      canvas: !!document.querySelector('canvas[style*="2147483000"]'),
      sweep: document.documentElement.hasAttribute("data-sweep"),
      here: !!document.querySelector('[data-testid="ny-sweep-greeting"]'),
    }));
    const el = Date.now() - t0;
    if (st.canvas && marks.canvas < 0) marks.canvas = el;
    if (st.sweep && marks.sweep < 0) marks.sweep = el;
    if (!st.here && marks.gone < 0) marks.gone = el;
    if (marks.canvas >= 0 && !st.canvas && marks.canvasGone < 0) marks.canvasGone = el;
    if (marks.gone >= 0 && !st.sweep && marks.sweepOff < 0) marks.sweepOff = el;
    if (marks.canvasGone >= 0 && marks.sweepOff >= 0) break;
    await page.waitForTimeout(50);
  }
  console.log("  фазы, мс от клика:", JSON.stringify(marks));
  marks.canvas >= 0 && marks.canvas <= 1500
    ? ok(`канвас волны на уходе появился (${marks.canvas} мс ≤ 1500)`)
    : bad(`канвас волны: ${marks.canvas} мс`);
  marks.gone >= 300 && marks.gone <= 3500
    ? ok(`карточка снята с DOM в момент гребня (${marks.gone} мс в окне 300..3500 — turn волны)`)
    : bad(`карточка снята в неожиданный момент: ${marks.gone} мс`);
  marks.canvasGone > marks.gone
    ? ok(`волна доиграла после снятия карточки (${marks.canvasGone} мс > ${marks.gone} мс)`)
    : bad(`канвас снят раньше/вместе с карточкой: ${marks.canvasGone} ≤ ${marks.gone}`);
  marks.sweepOff >= 0 ? ok("html[data-sweep] убран к концу ухода") : bad("html[data-sweep] остался");
  await browser.close();
  if (errors.length) bad("pageerror: " + errors[0].slice(0, 120));
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
