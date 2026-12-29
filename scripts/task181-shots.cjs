/* Task 181 скриншоты: кнопка закрытия и подпись-юрлицо на приветствии.
 * Открывает /?ny_sweep=preview, проверяет: кнопка в углу карточки,
 * подпись «ООО Компания «Лакомка»», клик по кнопке запускает тот же
 * уход-зеркало (вниз), после — карточка снята с DOM. Кадры: полный,
 * середина ухода, мобильный.
 * Запуск: node scripts/task181-shots.cjs http://127.0.0.1:3210 [директория]
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const OUT = process.argv[3] || "/tmp/t181-shots";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(BASE + "/?ny_sweep=preview", { waitUntil: "load", timeout: 60000 });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });

  /* ── Кнопка закрытия ── */
  const btn = page.locator('[data-testid="ny-sweep-close"]');
  const box = await btn.boundingBox();
  const card = await page.locator(".ny-sweep-card").boundingBox();
  if (box && card) {
    ok(`кнопка видна (${Math.round(box.width)}×${Math.round(box.height)})`);
    if (box.x + box.width <= card.x + card.width + 1 && box.y >= card.y) {
      ok("кнопка внутри карточки, верхний правый угол");
    } else bad(`кнопка вне карточки: btn=${JSON.stringify(box)} card=${JSON.stringify(card)}`);
  } else bad("кнопка закрытия не найдена");
  const label = await btn.getAttribute("aria-label");
  label === "Закрыть" ? ok('aria-label «Закрыть»') : bad("aria-label: " + label);
  await page.screenshot({ path: OUT + "/1-full.png" });

  /* ── Подпись — юрлицо ── */
  const brand = (await page.locator(".ny-sweep-brand").innerText()).trim();
  brand === "ООО Компания «Лакомка»"
    ? ok('подпись: «ООО Компания «Лакомка»»')
    : bad("подпись: " + brand);

  /* ── Клик по кнопке → уход. Task 182: уход идёт той же волной Sweep
     (канвас волны на экране, карточка стоит до гребня); без WebGL2/VT —
     запасной CSS-зеркальный уход Task 180 (класс ny-sweep-leaving).
     Сперва дожидаемся тишины после прихода: канвасы волны сняты и
     html[data-sweep] убран, чтобы маркеры ухода не путались с приходом. */
  let calm = false;
  for (let i = 0; i < 60; i++) {
    const st = await page.evaluate(() => ({
      band: !!document.querySelector('canvas[style*="2147483000"]'),
      lean: !!document.querySelector('canvas[style*="2147482999"]'),
      attr: document.documentElement.hasAttribute("data-sweep"),
    }));
    if (!st.band && !st.lean && !st.attr) { calm = true; break; }
    await page.waitForTimeout(150);
  }
  calm ? ok("приход доиграл: канвасы волны сняты") : bad("приход не завершился за 9 с");
  await page.locator('[data-testid="ny-sweep-close"]').click();
  let sweep = false, left = false;
  for (let i = 0; i < 30; i++) {
    const st = await page.evaluate(() => ({
      cls: document.querySelector('[data-testid="ny-sweep-greeting"]')?.className || "",
      band: !!document.querySelector('canvas[style*="2147483000"]'),
      attr: document.documentElement.hasAttribute("data-sweep"),
    }));
    if (st.band || st.attr) { sweep = true; break; }
    if (st.cls.includes("ny-sweep-leaving")) { left = true; break; }
    await page.waitForTimeout(100);
  }
  if (sweep) ok("клик по кнопке запускает уход волной Sweep (канвас волны на экране)");
  else if (left) ok("клик по кнопке запустил фазу leaving (запасной CSS-уход)");
  else bad("после клика карточка не уходит");

  if (left) {
    /* Запасной путь: замер в середине ухода — на нулевом кадре анимации
       transform ещё identity (from = none), «зеркальность» видна на
       середине хода */
    await page.waitForTimeout(350);
    const leaving = await page.evaluate(() => {
      const c = document.querySelector(".ny-sweep-card");
      return c ? getComputedStyle(c).transform : "";
    });
    const m = leaving.match(/matrix\(([^)]+)\)/);
    const ty = m ? parseFloat(m[1].split(",")[5]) : null;
    if (ty !== null && ty > 0) ok(`карточка уходит ВНИЗ (translateY=${ty.toFixed(1)}px — зеркало прихода)`);
    else bad("уход по кнопке не зеркалит приход: " + leaving);
    await page.screenshot({ path: OUT + "/2-leaving-mid.png" });
    await page.waitForTimeout(1100);
  } else {
    /* Волновой путь: класс leaving так и не надевается (проверено выше);
       карточку снимает change волны в момент turn (~0,5-0,7 с после
       клика — точные фазы в task182-phases.cjs), затем волна доигрывает */
    await page.screenshot({ path: OUT + "/2-exit-gather.png" });
    await page.waitForTimeout(1600);
  }
  const gone = await page.evaluate(
    () => !document.querySelector('[data-testid="ny-sweep-greeting"]')
  );
  gone ? ok("после ухода карточка снята с DOM") : bad("карточка осталась в DOM");

  /* ── Мобильный вид: кнопка и длинная подпись ── */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  const mBox = await page.locator('[data-testid="ny-sweep-close"]').boundingBox();
  const mCard = await page.locator(".ny-sweep-card").boundingBox();
  if (mBox && mCard && mBox.x + mBox.width <= mCard.x + mCard.width + 1 && mBox.y >= mCard.y)
    ok("на мобильном кнопка внутри карточки");
  else bad("на мобильном кнопка вне карточки");
  await page.screenshot({ path: OUT + "/3-mobile.png" });

  await browser.close();
  if (errors.length) bad("pageerror: " + errors[0].slice(0, 120));
  else ok("консоль/страница без ошибок");
  console.log("скриншоты:", fs.readdirSync(OUT).join(", "));
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
