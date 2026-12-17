/* Task 174 E2E: эффект появления попапов («Жвачка» по умолчанию) и ссылка
 * «ShabanOFF Design» → https://shabanoff.me/.
 *
 * Стенд :8096 (.deploy-package, собран MODE=both). Сценарии:
 * A) На витрине класс fx-pop-gum стоит на <html> (запечён server-side,
 *    живой PopupFx после гидратации его подтверждает/обновляет).
 * B) В футере «ShabanOFF Design» — ссылка на https://shabanoff.me/
 *    (target=_blank, rel=noopener noreferrer).
 * C) Клик по плитке «Система скидок» открывает попап: у панели и фона
 *    играет анимация lk-pop-gum (computed style), у панели — класс
 *    lk-pop-panel; закрытие по крестику работает.
 * D) Админка → Настройки: секция «Появление попапов», ровно 12 радио,
 *    выбран gum; выбор «Желе» + «Показать пример» → превью-модалка
 *    анимируется lk-pop-jelly ДО сохранения (live=false); выбор «Без
 *    анимации» → превью без анимации; вернуть «Жвачку».
 * E) Живое обновление без пересборки: через API ставим «Маятник»,
 *    перезагружаем витрину — класс на <html> становится fx-pop-swing,
 *    попап анимируется lk-pop-swing; возвращаем gum через API.
 *
 * Запуск: node scripts/task174-e2e.cjs http://127.0.0.1:8096
 */
const { chromium } = require("playwright");

const BASE = process.argv[2] || "http://127.0.0.1:8096";
const ADMIN_LOGIN = process.env.ADMIN_LOGIN || "admin@lakomka.local";
const ADMIN_PASS = process.env.ADMIN_PASS || "Lakomka2026!";
let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    userAgent:
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  });
  const page = await ctx.newPage();
  const consoleErrors = [];
  page.on("console", (m) => {
    if (m.type() === "error") {
      const url = (m.location() && m.location().url) || "";
      /* медиа песочницы нет (uploads вне пакета), штатный 401 анонимной
         проверки auth, сторонняя аналитика из продовых настроек — шум среды */
      if (/\/uploads\//.test(url)) return;
      if (/\/api\/auth\//.test(url) && /401|Unauthorized/.test(m.text())) return;
      if (/mc\.yandex|yastatic|metrika/i.test(url)) return;
      if (/ERR_CERT_AUTHORITY_INVALID/.test(m.text())) return;
      consoleErrors.push(m.text() + " @ " + url);
    }
  });
  page.on("pageerror", (e) => consoleErrors.push("pageerror: " + e.message));

  const api = async (path, opts) =>
    page.evaluate(async ({ path, opts }) => {
      const r = await fetch(path, { cache: "no-store", ...opts });
      let j = null;
      try { j = await r.json(); } catch { /* пусто */ }
      return { status: r.status, json: j };
    }, { path, opts });

  const animOf = (sel) =>
    page.evaluate((s) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const cs = getComputedStyle(el);
      return { anim: cs.animationName, dur: cs.animationDuration, cls: el.className };
    }, sel);

  const restoreFx = async (key) => {
    await api("/api/admin/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ popup_effect: key }),
    });
  };

  /* ── A. Класс эффекта на <html> ── */
  console.log("── A. Класс fx-pop-gum на <html> ──");
  await page.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1500); // гидратация + живые настройки
  const htmlCls = await page.evaluate(() => document.documentElement.className);
  /fx-pop-gum/.test(htmlCls)
    ? ok("класс fx-pop-gum на <html> (запечён + подтверждён PopupFx)")
    : bad("класс эффекта не gum: " + htmlCls);

  /* ── B. Ссылка студии в футере ── */
  console.log("── B. Футер: ShabanOFF Design → shabanoff.me ──");
  const link = await page.evaluate(() => {
    const a = document.querySelector('a[href="https://shabanoff.me/"]');
    if (!a) return null;
    return {
      text: (a.textContent || "").trim(),
      target: a.getAttribute("target"),
      rel: a.getAttribute("rel") || "",
    };
  });
  link && /ShabanOFF Design/.test(link.text) && link.target === "_blank" && /noopener/.test(link.rel)
    ? ok(`ссылка «${link.text}» → shabanoff.me в новой вкладке (noopener)`)
    : bad("ссылка студии не найдена или без target/rel: " + JSON.stringify(link));

  /* ── C. Попап «Система скидок» — анимация жвачки ── */
  console.log("── C. Попап «Система скидок»: lk-pop-gum ──");
  const opened = await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")];
    const b = btns.find((x) => /Скид/i.test(x.textContent || ""));
    if (!b) return false;
    b.click();
    return true;
  });
  opened ? ok("плитка скидок нашлась и кликнута") : bad("плитка скидок не найдена");
  await page.waitForTimeout(150);
  const panel = await animOf('[role="dialog"].lk-pop-panel');
  panel && /lk-pop-gum/.test(panel.anim) && parseFloat(panel.dur) > 0
    ? ok(`панель попапа анимируется ${panel.anim} (${panel.dur})`)
    : bad("анимации панели нет: " + JSON.stringify(panel));
  const backdrop = await animOf(".lk-pop-backdrop");
  backdrop && /lk-pop-fade-bg/.test(backdrop.anim)
    ? ok("фон попапа мягко проявляется (lk-pop-fade-bg)")
    : bad("фон не анимируется: " + JSON.stringify(backdrop));
  await page.evaluate(() => {
    const x = document.querySelector('[role="dialog"].lk-pop-panel button[aria-label="Закрыть"]');
    if (x) x.click();
  });
  await page.waitForTimeout(120);
  /* страница содержит и другие role=dialog (корзина-шторка смонтирована всегда,
     Task 141) — проверяем именно панель ui/Modal с lk-pop-panel */
  (await page.locator('[role="dialog"].lk-pop-panel').count()) === 0
    ? ok("попап закрывается крестиком")
    : bad("попап не закрылся");

  /* ── D. Админка: радио-выбор одного эффекта + превью ── */
  console.log("── D. Админка: «Появление попапов», превью до сохранения ──");
  const login = await api("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN_LOGIN, password: ADMIN_PASS }),
  });
  login.status === 200 ? ok("логин админа на стенде") : bad(`логин не удался (${login.status})`);
  await page.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1200);
  if (!(await page.locator('[data-testid="tab-shop"]').count())) {
    // редирект на логин — входим через форму и возвращаемся
    await page.goto(BASE + "/admin/login", { waitUntil: "load" });
    await page.fill('input[type="email"]', ADMIN_LOGIN);
    await page.fill('input[type="password"]', ADMIN_PASS);
    await page.click('button[type="submit"]');
    await page.waitForTimeout(1200);
    await page.goto(BASE + "/admin/settings", { waitUntil: "load" });
    await page.waitForTimeout(1200);
  }
  // Task 175: секция «Появление попапов» переехала во вкладку «Витрина»
  if (!(await page.locator('[data-testid="popup-effect-section"]').count())) {
    await page.click('[data-testid="tab-shop"]');
    await page.waitForTimeout(400);
  }
  const section = await page.locator('[data-testid="popup-effect-section"]').count();
  section === 1 ? ok("секция «Появление попапов» в настройках") : bad("секции нет");
  const radios = await page.locator('[data-testid="popup-effect-section"] input[type="radio"]').count();
  radios === 12
    ? ok("в секции ровно 12 радио (none + жвачка + 10 эффектов)")
    : bad(`радио ${radios} вместо 12`);
  const checked = await page.evaluate(() => {
    const r = document.querySelector('[data-testid="popup-effect-section"] input[type="radio"]:checked');
    return r ? r.value : null;
  });
  checked === "gum" ? ok("по умолчанию выбран «gum» (Жвачка)") : bad("выбран не gum: " + checked);
  // выбираем «Желе» и смотрим превью ДО сохранения
  await page.click('[data-testid="popup-effect-jelly"]');
  await page.click('text=Показать пример');
  await page.waitForTimeout(150);
  const preview = await animOf('[role="dialog"].lk-pop-panel');
  preview && /lk-pop-jelly/.test(preview.anim)
    ? ok("превью «Желе» анимируется lk-pop-jelly прямо в форме (live=false)")
    : bad("превью jelly не анимируется: " + JSON.stringify(preview));
  await page.evaluate(() => {
    const x = document.querySelector('[role="dialog"].lk-pop-panel button[aria-label="Закрыть"]');
    if (x) x.click();
  });
  // «Без анимации» — превью без анимации
  await page.click('[data-testid="popup-effect-none"]');
  await page.click('text=Показать пример');
  await page.waitForTimeout(120);
  const previewNone = await animOf('[role="dialog"].lk-pop-panel');
  previewNone && previewNone.anim === "none"
    ? ok("превью «Без анимации» — окно появляется мгновенно")
    : bad("у none всё ещё анимация: " + JSON.stringify(previewNone));
  await page.evaluate(() => {
    const x = document.querySelector('[role="dialog"].lk-pop-panel button[aria-label="Закрыть"]');
    if (x) x.click();
  });
  await page.click('[data-testid="popup-effect-gum"]');
  ok("в форме выбрана «Жвачка» обратно (ничего не сохраняли)");

  /* ── E. Живое обновление эффекта без пересборки ── */
  console.log("── E. Смена эффекта через API видна на витрине без пересборки ──");
  await restoreFx("swing");
  await page.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1800); // гидратация + живой refetch настроек
  const cls2 = await page.evaluate(() => document.documentElement.className);
  /fx-pop-swing/.test(cls2)
    ? ok("класс на <html> сменился на fx-pop-swing (живой PopupFx)")
    : bad("класс не обновился: " + cls2);
  await page.evaluate(() => {
    const btns = [...document.querySelectorAll("button")];
    const b = btns.find((x) => /Скид/i.test(x.textContent || ""));
    if (b) b.click();
  });
  await page.waitForTimeout(150);
  const panel2 = await animOf('[role="dialog"].lk-pop-panel');
  panel2 && /lk-pop-swing/.test(panel2.anim)
    ? ok("попап анимируется маятником после смены без пересборки")
    : bad("анимация не swing: " + JSON.stringify(panel2));
  await restoreFx("gum");
  await page.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  await page.waitForTimeout(1500);
  const cls3 = await page.evaluate(() => document.documentElement.className);
  /fx-pop-gum/.test(cls3) ? ok("возврат на gum подтверждён") : bad("возврат не удался: " + cls3);

  /* ── F. Консоль ── */
  console.log("── F. Консоль браузера ──");
  consoleErrors.length === 0
    ? ok("консоль чиста")
    : bad("ошибки консоли: " + consoleErrors.slice(0, 3).join(" | "));

  await browser.close();
  console.log("");
  console.log(`ИТОГО: PASS=${PASS} FAIL=${FAIL}`);
  process.exit(FAIL === 0 ? 0 : 1);
})().catch((e) => {
  console.error("E2E упал:", e);
  process.exit(1);
});
