/* Task 176: проверка оформления админки «Стекло» (Liquid Glass) / «Классика».
 * Сцены: логин → дашборд (стекло), переключатель → классика → обратно,
 * тёмная тема стекла, заказы/настройки в стекле, мобильное меню,
 * витрина без атрибута data-admin-ui. Скриншоты в /tmp/render/. */
const { chromium } = require("playwright");
const BASE = "http://127.0.0.1:3100";

let PASS = 0, FAIL = 0;
const ok = (s) => { PASS++; console.log("  OK  " + s); };
const bad = (s) => { FAIL++; console.log("  FAIL " + s); };

(async () => {
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));

  /* ── Логин (эндпоинт лимитирует частоту — ретраим с паузой) ── */
  await page.goto(BASE + "/admin/login", { waitUntil: "load" });
  let loggedIn = false;
  for (let i = 0; i < 5 && !loggedIn; i++) {
    if (i > 0) await page.waitForTimeout(16000);
    loggedIn = await page.evaluate(async () => {
      const r = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "admin@lakomka.local", password: "Lakomka2026!" }),
      });
      return r.ok;
    });
  }
  loggedIn ? ok("логин выполнен") : bad("логин не прошёл после ретраев");

  /* ── 1. Дашборд в «Стекле» (по умолчанию) ── */
  await page.goto(BASE + "/admin", { waitUntil: "load" });
  await page.waitForTimeout(3000);
  const uiAttr = await page.evaluate(() => document.documentElement.getAttribute("data-admin-ui"));
  uiAttr === "glass" ? ok("атрибут data-admin-ui=glass по умолчанию") : bad("атрибут = " + uiAttr);

  const backdropVisible = await page.evaluate(() => {
    const el = document.querySelector(".admin-glass-backdrop");
    return !!el && getComputedStyle(el).display !== "none";
  });
  backdropVisible ? ok("обои-градиент видны в стекле") : bad("обои не видны");

  const togglePresent = await page.locator('[data-testid="admin-ui-toggle"]').count();
  togglePresent === 1 ? ok("переключатель оформления в сайдбаре") : bad("переключателя нет");

  /* Переключатель ПОД всеми пунктами меню: ниже nav, выше карточки пользователя */
  const order = await page.evaluate(() => {
    const sidebar = document.querySelector('[data-testid="admin-sidebar"]');
    const nav = sidebar.querySelector("nav");
    const toggle = sidebar.querySelector('[data-testid="admin-ui-toggle"]');
    const section = toggle.closest("div.shrink-0"); // контейнер «Оформление»
    const userCard = section.nextElementSibling;
    return !!(nav && section && userCard &&
      nav.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING &&
      section.compareDocumentPosition(userCard) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  order ? ok("переключатель стоит после nav и перед карточкой пользователя") : bad("переключатель не в том месте");

  await page.screenshot({ path: "/tmp/render/t176-glass-light-dashboard.png" });

  /* Стеклянная кнопка «На сайт» в шапке */
  const glassSiteBtn = await page.locator('header a[data-glass-host]').count();
  glassSiteBtn >= 1 ? ok("«На сайт» — стеклянная кнопка (data-glass-host)") : bad("«На сайт» не стеклянная");

  /* ── 2. Переключение на «Классику» ── */
  await page.click('[data-testid="admin-ui-toggle"] label:has-text("Классика"), [data-testid="admin-ui-toggle"] [role="menuitemradio"]:has-text("Классика"), [data-testid="admin-ui-toggle"] button:has-text("Классика"), [data-testid="admin-ui-toggle"] label:has-text("Классика")').catch(async () => {
    /* UI SDK segmented control: клик по тексту внутри переключателя */
    await page.locator('[data-testid="admin-ui-toggle"]').getByText("Классика").click();
  });
  await page.waitForTimeout(900);
  const classicAttr = await page.evaluate(() => document.documentElement.getAttribute("data-admin-ui"));
  classicAttr === "classic" ? ok("переключение на «Классику» применилось") : bad("атрибут после клика = " + classicAttr);

  const classicStored = await page.evaluate(() => localStorage.getItem("admin_ui_theme"));
  classicStored === "classic" ? ok("выбор сохранён в localStorage") : bad("localStorage = " + classicStored);

  const backdropHidden = await page.evaluate(() => {
    const el = document.querySelector(".admin-glass-backdrop");
    return !el || getComputedStyle(el).display === "none";
  });
  backdropHidden ? ok("обои скрыты в «Классике»") : bad("обои видны в «Классике»");
  await page.screenshot({ path: "/tmp/render/t176-classic-dashboard.png" });

  /* ── 3. Перезагрузка: выбор переживает reload (no-flash скрипт) ── */
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(2000);
  const afterReload = await page.evaluate(() => document.documentElement.getAttribute("data-admin-ui"));
  afterReload === "classic" ? ok("после reload осталась «Классика»") : bad("после reload = " + afterReload);

  /* ── 4. Обратно на «Стекло» ── */
  await page.locator('[data-testid="admin-ui-toggle"]').getByText("Стекло").click();
  await page.waitForTimeout(900);
  const backAttr = await page.evaluate(() => document.documentElement.getAttribute("data-admin-ui"));
  backAttr === "glass" ? ok("возврат на «Стекло»") : bad("возврат = " + backAttr);

  /* ── 5. Стекло + тёмная тема ── */
  await page.evaluate(() => localStorage.setItem("admin_theme", "dark"));
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(2500);
  const darkAttr = await page.evaluate(() =>
    document.documentElement.getAttribute("data-admin-theme"),
  );
  darkAttr === "dark" ? ok("тёмная тема включена") : bad("data-admin-theme = " + darkAttr);
  await page.screenshot({ path: "/tmp/render/t176-glass-dark-dashboard.png" });

  /* ── 6. Разделы в стекле (таблицы/формы читаемы) ── */
  await page.evaluate(() => localStorage.setItem("admin_theme", "light"));
  await page.goto(BASE + "/admin/orders", { waitUntil: "load" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "/tmp/render/t176-glass-orders.png" });

  await page.goto(BASE + "/admin/settings", { waitUntil: "load" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "/tmp/render/t176-glass-settings.png" });

  /* ── 7. Мобильное меню: переключатель виден в выезжающем сайдбаре ── */
  const mob = await ctx.newPage();
  await mob.setViewportSize({ width: 390, height: 844 });
  await mob.goto(BASE + "/admin", { waitUntil: "load" });
  await mob.waitForTimeout(2500);
  await mob.screenshot({ path: "/tmp/render/t176-glass-mobile.png" });
  await mob.locator('header button[aria-label="Открыть меню"]').click();
  await mob.waitForTimeout(700);
  const mobToggle = await mob.locator('[data-testid="admin-ui-toggle"]').isVisible();
  mobToggle ? ok("переключатель виден в мобильном меню") : bad("в мобильном меню переключателя нет");
  await mob.screenshot({ path: "/tmp/render/t176-glass-mobile-menu.png" });

  /* ── 8. Витрина не затронута ── */
  await mob.goto(BASE + "/", { waitUntil: "load" });
  await mob.waitForTimeout(1500);
  const shopAttr = await mob.evaluate(() => document.documentElement.hasAttribute("data-admin-ui"));
  !shopAttr ? ok("витрина без data-admin-ui") : bad("на витрине есть data-admin-ui");

  /* ── Ошибки страницы ── */
  const realErrors = errors.filter((e) => !e.includes("ResizeObserver"));
  realErrors.length === 0 ? ok("ошибок страницы нет") : bad("ошибки: " + realErrors.slice(0, 3).join(" | "));

  await browser.close();
  console.log(`\nИТОГО: OK=${PASS} FAIL=${FAIL}`);
  if (FAIL > 0) process.exit(1);
})().catch((e) => { console.error("FATAL:", e.message); process.exit(1); });
