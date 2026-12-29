/* Task 180 скриншоты: непрозрачность приветствия и уход = приход.
 * Открывает /?ny_sweep=preview, снимает: появление, полный кадр,
 * ДВА кадра ухода (карточка возвращается вниз тем же путём, вуаль
 * тает) и пустую страницу после. Плюс computed-style проверки:
 * вуаль без rgba-белила, карточка без backdrop-filter, на уходе
 * играет ny-sweep-card-out с движением ВНИЗ (translateY > 0).
 * Запуск: node scripts/task180-shots.cjs http://127.0.0.1:3210 [директория]
 */
const { chromium } = require("playwright");
const fs = require("fs");

const BASE = process.argv[2] || "http://127.0.0.1:8097";
const OUT = process.argv[3] || "/tmp/t180-shots";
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

  /* ── Computed styles: прозрачности нет ── */
  const styles = await page.evaluate(() => {
    const root = document.querySelector(".ny-sweep-root");
    const card = document.querySelector(".ny-sweep-card");
    return {
      rootBg: getComputedStyle(root).backgroundImage,
      cardBg: getComputedStyle(card).backgroundImage,
      cardBlur: getComputedStyle(card).backdropFilter || getComputedStyle(card).webkitBackdropFilter,
      cardAnim: getComputedStyle(card).animationName,
    };
  });
  if (/rgba\(255,\s*255,\s*255,\s*0\.38\)/.test(styles.rootBg))
    bad("вуаль полупрозрачна (rgba 0.38 в computed)");
  else ok("вуаль без полупрозрачного белого слоя");
  /* Chrome сериализует linear-gradient(180deg, …) без угла (это default) */
  if (/linear-gradient\(\s*rgb\(255,\s*255,\s*255\)/.test(styles.rootBg))
    ok("вуаль — непрозрачный светлый градиент");
  else bad("в вуали нет непрозрачного градиента: " + styles.rootBg.slice(0, 120));
  if (styles.cardBlur && styles.cardBlur !== "none")
    bad("карточка на backdrop-стекле: " + styles.cardBlur);
  else ok("backdrop-filter карточки = none");
  if (/rgba\(255,\s*255,\s*255,\s*0\.9\)/.test(styles.cardBg))
    bad("фон карточки с альфой");
  else ok("фон карточки без альфы");
  await page.screenshot({ path: OUT + "/1-appear.png" });

  /* Полный кадр: карточка раскрыта, hero за вуалью не виден */
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + "/2-full.png" });

  /* ── Уход: hold 7000 мс от появления в DOM ── */
  const phaseOf = () =>
    page.evaluate(() => {
      const el = document.querySelector('[data-testid="ny-sweep-greeting"]');
      return el ? (el.className.includes("ny-sweep-leaving") ? "leaving" : "shown") : "absent";
    });
  let left = false;
  for (let i = 0; i < 40; i++) {
    if ((await phaseOf()) === "leaving") { left = true; break; }
    await page.waitForTimeout(250);
  }
  if (left) ok("фаза leaving наступила");
  else bad("leaving не наступила за 10 с");

  /* Кадр в середине ухода + проверка анимации и направления движения */
  const leaving = await page.evaluate(() => {
    const card = document.querySelector(".ny-sweep-card");
    const cs = getComputedStyle(card);
    return { anim: cs.animationName, transform: cs.transform };
  });
  if (leaving.anim === "ny-sweep-card-out") ok("на уходе играет ny-sweep-card-out");
  else bad("анимация ухода: " + leaving.anim);
  /* matrix(a,b,c,d,tx,ty): ty > 0 — карточка уходит ВНИЗ (как приходила) */
  const m = leaving.transform.match(/matrix\(([^)]+)\)/);
  const ty = m ? parseFloat(m[1].split(",")[5]) : null;
  if (ty !== null && ty > 0) ok(`карточка движется ВНИЗ (translateY=${ty.toFixed(1)}px — зеркало прихода)`);
  else bad("карточка уходит не вниз: transform=" + leaving.transform);
  await page.screenshot({ path: OUT + "/3-leaving-mid.png" });
  await page.waitForTimeout(450);
  await page.screenshot({ path: OUT + "/4-leaving-late.png" });

  /* После ухода страница снова чистая */
  await page.waitForTimeout(700);
  if ((await phaseOf()) === "absent") ok("всплывашка снята с DOM после ухода");
  else bad("всплывашка не снята с DOM");
  await page.screenshot({ path: OUT + "/5-after.png" });

  /* Мобильный вид: перезагрузка с узким вьюпортом */
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector('[data-testid="ny-sweep-greeting"]', { timeout: 15000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: OUT + "/6-mobile.png" });

  await browser.close();
  if (errors.length) bad("pageerror: " + errors[0].slice(0, 120));
  else ok("консоль/страница без ошибок");
  console.log("скриншоты:", fs.readdirSync(OUT).join(", "));
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})();
