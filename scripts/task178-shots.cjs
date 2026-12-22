/* Task 178: визуальные и функциональные пробы стеклянных Switch /
 * ButtonGroup / DropdownMenu (и классических аналогов) в админке.
 * Стенд: next dev :3100 + PHP API :8000 (как task177-shots).
 * Запуск: node scripts/task178-shots.cjs
 */
const { chromium } = require("playwright");

(async () => {
  const BASE = "http://127.0.0.1:3100";
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));

  let fails = 0;
  const ok = (m) => console.log(`  OK  ${m}`);
  const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

  // Логин через API (обход формы)
  await page.goto(BASE + "/admin/login", { waitUntil: "load" });
  let logged = false;
  for (let i = 0; i < 3; i++) {
    logged = await page.evaluate(async () => {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@lakomka.local", password: "Lakomka2026!" }) });
      return r.ok;
    });
    if (logged) break;
    await page.waitForTimeout(8000);
  }
  logged ? ok("логин сид-админа") : bad("логин не удался");

  await page.evaluate(() => { localStorage.setItem("admin_ui_theme", "glass"); localStorage.setItem("admin_theme", "light"); });

  /* ── А. Товары (стекло): тулбар-группа, выпадающее меню колонок ── */
  await page.goto(BASE + "/admin/products", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: "/tmp/render/t178-products-glass.png" });

  // плотность: клик по пункту группы
  const tdCls = () => page.evaluate(() => document.querySelector("tbody td")?.className ?? "");
  const before = await tdCls();
  await page.locator('[data-testid="density-toggle"]').click({ force: true });
  await page.waitForTimeout(400);
  const after = await tdCls();
  (before !== after) ? ok("стекло: density-toggle переключил плотность") : bad("стекло: density не сработал");

  // меню колонок: открытие, скрытие «Тип», persist, сброс
  // force: стеклянное тело непрерывно дышит (движок стекла), Playwright
  // не дождётся стабильности бокса — кликуем как живой пользователь
  await page.locator('[data-testid="cols-toggle"]').click({ force: true });
  await page.locator('[data-testid="cols-menu"]').waitFor({ state: "visible", timeout: 5000 });
  await page.waitForTimeout(600); // анимация «жидкой шеи»
  await page.screenshot({ path: "/tmp/render/t178-cols-menu-glass.png" });
  ok("стекло: cols-menu открылось");
  const typBefore = await page.locator('thead th:has-text("Тип")').count();
  await page.locator('[data-testid="cols-menu"] label:has-text("Тип")').click({ force: true });
  await page.waitForTimeout(500);
  const typAfter = await page.locator('thead th:has-text("Тип")').count();
  (typBefore === 1 && typAfter === 0) ? ok("стекло: клик по label скрыл колонку «Тип»") : bad(`стекло: «Тип» не скрылась (${typBefore}->${typAfter})`);
  // меню осталось открытым (не закрывается по клику) — вторая колонка
  const menuStill = await page.locator('[data-testid="cols-menu"]').count();
  (menuStill === 1) ? ok("стекло: меню не закрылось после клика") : bad("стекло: меню закрылось по клику");
  await page.locator('[data-testid="cols-reset"]').click({ force: true });
  await page.waitForTimeout(400);
  const typBack = await page.locator('thead th:has-text("Тип")').count();
  (typBack === 1) ? ok("стекло: cols-reset вернул колонку") : bad("стекло: сброс не сработал");
  // возврат плотности
  await page.locator('[data-testid="density-toggle"]').click({ force: true });

  /* ── Б. Bulk-панель (стекло): выделяем две строки.
   * Локатор — как в task167-e2e: чекбокс первой ячейки строки (в строках
   * есть ещё стеклянные чекбоксы «В кат.»/«Опубл.» со скрытыми SDK-input). */
  await page.locator("tbody tr").nth(0).locator("td").first().locator('input[type="checkbox"]').check();
  await page.locator("tbody tr").nth(1).locator("td").first().locator('input[type="checkbox"]').check();
  await page.locator('[data-testid="bulk-bar"]').waitFor({ state: "visible", timeout: 5000 });
  const selText = await page.locator('[data-testid="bulk-bar"]').textContent();
  (selText || "").includes("Выбрано: 2") ? ok("стекло: bulk-bar показал «Выбрано: 2»") : bad(`стекло: bulk-bar «${(selText || "").slice(0, 40)}»`);
  await page.waitForTimeout(400);
  await page.screenshot({ path: "/tmp/render/t178-bulkbar-glass.png" });
  // группа видимости: одна стеклянная группа из 4 пунктов
  const groupItems = await page.locator('[data-testid="bulk-bar"] [data-glass-host] button, [data-testid="bulk-bar"] [role="toolbar"] button').count();
  (groupItems >= 4) ? ok(`стекло: группа видимости отрисована (${groupItems} пунктов)`) : bad(`стекло: пункты группы не найдены (${groupItems})`);
  await page.getByText("Снять выделение").click();

  /* ── В. Настройки (стекло): ASwitch дублей на email ── */
  await page.goto(BASE + "/admin/settings", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2600);
  await page.screenshot({ path: "/tmp/render/t178-settings-switch-glass.png" });
  const sw = await page.locator('[data-testid="notify-admin-toggle"]').count();
  const swBtn = await page.locator('span:has([data-testid="notify-admin-toggle"]) button[role="switch"], label:has([data-testid="notify-admin-toggle"]) button[role="switch"]').count();
  (sw === 1) ? ok("стекло: input-мост notify-admin-toggle на месте") : bad("стекло: notify-admin-toggle нет");
  (swBtn >= 1) ? ok("стекло: стеклянная кнопка role=switch есть") : bad("стекло: role=switch не найден");

  /* ── Г. Классика: всё в прежнем виде ── */
  await page.evaluate(() => { localStorage.setItem("admin_ui_theme", "classic"); });
  await page.goto(BASE + "/admin/products", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: "/tmp/render/t178-products-classic.png" });
  const clDensity = await page.locator('button[data-testid="density-toggle"]').count();
  (clDensity === 1) ? ok("классика: density-toggle прежняя кнопка") : bad("классика: density-toggle сломан");
  await page.locator('[data-testid="cols-toggle"]').click({ force: true });
  await page.locator('[data-testid="cols-menu"]').waitFor({ state: "visible", timeout: 5000 });
  ok("классика: панель колонок открылась");
  await page.locator('[data-testid="cols-menu"] label:has-text("Тип")').click({ force: true });
  await page.waitForTimeout(300);
  const clTyp = await page.locator('thead th:has-text("Тип")').count();
  (clTyp === 0) ? ok("классика: label-клик скрыл «Тип»") : bad("классика: скрытие не сработало");
  await page.locator('[data-testid="cols-reset"]').click({ force: true });

  await page.goto(BASE + "/admin/settings", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: "/tmp/render/t178-settings-classic.png" });
  const clCheckbox = await page.locator('input[type="checkbox"][data-testid="notify-admin-toggle"]').count();
  (clCheckbox === 1) ? ok("классика: прежний чекбокс дублей") : bad("классика: чекбокс не найден");

  await page.evaluate(() => { localStorage.setItem("admin_ui_theme", "glass"); });

  (errors.length === 0) ? ok("консоль браузера чиста") : bad(`ошибки страницы: ${errors.join(" | ")}`);
  console.log(fails === 0 ? "TASK178-SMOKE: ALL OK" : `TASK178-SMOKE: ${fails} FAIL`);
  await browser.close();
  process.exit(fails === 0 ? 0 : 1);
})();
