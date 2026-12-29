/* Task 182 скриншоты: уход приветствия «С новым годом» тем же эффектом
 * Sweep. Открывает /?ny_sweep=preview, дожидается тишины после прихода
 * (канвасы волны сняты), кликает кнопку закрытия и проверяет: канвас волны
 * появился, CSS-таяние НЕ запущено (карточка стоит до гребня), карточка
 * снята с DOM на гребне (~1,7 с), после пробега канвасы/html[data-sweep]
 * убраны. Отдельные сценарии: reduced-motion — запасной CSS-зеркальный
 * уход Task 180; мобильный — уход волной. Кадры: полный, сбор волны,
 * пробег по экрану, после волны, fallback, мобильный.
 * Запуск: node scripts/task182-shots.cjs http://127.0.0.1:3210 [директория]
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const OUT = process.argv[3] || "/tmp/t182-shots";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

/* Тишина после волны: ни канвасов волны/lean, ни html[data-sweep] */
const quiet = async (page, timeoutMs = 9000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const st = await page.evaluate(() => ({
      band: !!document.querySelector('canvas[style*="2147483000"]'),
      lean: !!document.querySelector('canvas[style*="2147482999"]'),
      attr: document.documentElement.hasAttribute("data-sweep"),
    }));
    if (!st.band && !st.lean && !st.attr) return true;
    await page.waitForTimeout(150);
  }
  return false;
};

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];

  /* ── 1. Уход волной по кнопке закрытия ── */
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  (await quiet(page))
    ? ok("после прихода волна доиграла: канвасы сняты, html[data-sweep] убран")
    : bad("приход не завершился за 9 с");
  await page.waitForTimeout(300);
  await page.screenshot({ path: OUT + "/1-full.png" });

  const t0 = Date.now();
  await page.locator('[data-testid="ny-sweep-close"]').click();

  /* волна собирается заново: канвас волны появился, CSS-таяние НЕ запущено */
  let started = false;
  while (Date.now() - t0 < 2000 && !started) {
    started = await page.evaluate(() => !!document.querySelector('canvas[style*="2147483000"]'));
    if (!started) await page.waitForTimeout(60);
  }
  started ? ok("уход: канвас волны Sweep появился на экране") : bad("канвас волны на уходе не появился");
  const noFade = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="ny-sweep-greeting"]');
    return !!el && !el.className.includes("ny-sweep-leaving");
  });
  noFade ? ok("во время сбора волны карточка стоит: ny-sweep-leaving не надет") : bad("уход пошёл по CSS-ветке вместо волны");
  /* Кадры до/после волны. ГРЕБЕНЬ в кадр не попадает: композитор
     SwiftShader отдаёт кадры с запаздыванием ~2 с (ср. заметку Task 177
     про софтверный GL) — визуальную проверку волны делает владелец на
     живом GPU; здесь важна цепь DOM: карточка стоит до гребня, снимается
     волной, страница после — чистая. Точные фазы — task182-phases.cjs. */
  await page.waitForTimeout(500);
  await page.screenshot({ path: OUT + "/2-exit-early.png" });
  await page.waitForTimeout(700);
  await page.screenshot({ path: OUT + "/3-exit-midrun.png" });

  let gone = false;
  try {
    await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { state: "detached", timeout: 6000 });
    gone = true;
  } catch {}
  gone ? ok("карточка снята с DOM (гребень уносит) — точные фазы в task182-phases") : bad("карточка не снята с DOM за 6 с");

  /* волна доиграла: канвасы убраны, html[data-sweep] снят */
  (await quiet(page))
    ? ok("после ухода волна доиграла и убрала за собой канвасы")
    : bad("после ухода остались канвасы волны или html[data-sweep]");
  await page.screenshot({ path: OUT + "/4-after.png" });
  await ctx.close();

  /* ── 2. Fallback: reduced-motion — CSS-зеркало Task 180 ── */
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  const page2 = await ctx2.newPage();
  page2.on("pageerror", (e) => errors.push(String(e)));
  await page2.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page2.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  const t1 = Date.now();
  await page2.locator('[data-testid="ny-sweep-close"]').click();
  let left = false;
  while (Date.now() - t1 < 2000 && !left) {
    left = await page2.evaluate(
      () => (document.querySelector('[data-testid="ny-sweep-greeting"]')?.className || "").includes("ny-sweep-leaving"),
    );
    if (!left) await page2.waitForTimeout(60);
  }
  left ? ok("reduced-motion: уход по запасной CSS-ветке (ny-sweep-leaving)") : bad("reduced-motion: карточка не уходит");
  let gone2 = false;
  try {
    await page2.waitForSelector('[data-testid="ny-sweep-greeting"]', { state: "detached", timeout: 1800 });
    gone2 = true;
  } catch {}
  gone2 ? ok("reduced-motion: карточка снята с DOM после таяния") : bad("reduced-motion: карточка осталась в DOM");
  await page2.screenshot({ path: OUT + "/5-fallback.png" });
  await ctx2.close();

  /* ── 3. Мобильный: уход волной по кнопке ── */
  const ctx3 = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
  const page3 = await ctx3.newPage();
  page3.on("pageerror", (e) => errors.push(String(e)));
  await page3.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page3.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  (await quiet(page3)) ? ok("мобильный: приход доиграл") : bad("мобильный: приход не завершился");
  const t2 = Date.now();
  await page3.locator('[data-testid="ny-sweep-close"]').click();
  let band3 = false;
  while (Date.now() - t2 < 2000 && !band3) {
    band3 = await page3.evaluate(() => !!document.querySelector('canvas[style*="2147483000"]'));
    if (!band3) await page3.waitForTimeout(60);
  }
  band3 ? ok("мобильный: уход волной запущен") : bad("мобильный: волна на уходе не пошла");
  await page3.waitForTimeout(1000);
  await page3.screenshot({ path: OUT + "/6-mobile-exit.png" });
  await ctx3.close();

  await browser.close();
  if (errors.length) bad("pageerror: " + errors[0].slice(0, 120));
  else ok("консоль/страница без ошибок");
  console.log("скриншоты:", fs.readdirSync(OUT).join(", "));
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
