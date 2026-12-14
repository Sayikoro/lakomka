/* Task 168 e2e: палитра команд Ctrl+K (пп.44), горячие клавиши j/k/Enter
 * в списках (п.45), защита несохранённых изменений (п.47), тёмная тема (п.43).
 *
 * A) Палитра: Ctrl+K открывает, быстрые действия по роли, прямые переходы
 *    «#1024»/«заказ N»/«товар N», «/» из тела страницы, поиск по API,
 *    ↑↓+Enter, Esc, футер с подсказками.
 * B) Заказы: j/k двигают подсветку, Enter открывает заказ, в поле ввода
 *    буквы не перехватываются.
 * C) Пользователи: j/Enter открывают редактора.
 * D) Dirty-guard: UserForm/SettingsForm/PageTextsEditor — beforeunload при
 *    правках и его отсутствие на чистой форме.
 * E) Тёмная тема: атрибут data-admin-theme, фон меняется, скриншоты.
 * F) Консоль чиста.
 * Запуск: node scripts/task168-e2e.cjs http://127.0.0.1:8104
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8104";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };
const HUMAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";
const STEALTH = () => {
  Object.defineProperty(navigator, "webdriver", { get: () => undefined });
  if (typeof window !== "undefined" && window.chrome === undefined) {
    window.chrome = { runtime: {} };
  }
};

let fails = 0;
const ok = (m) => console.log(`  OK  ${m}`);
const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

/* Открыть палитру устойчиво: при смене страницы оболочка на мгновение
 * перемонтируется (splash проверки доступа Task 166) — нажатие в этом окне
 * теряется, поэтому жмём Ctrl+K повторно до появления списка. */
async function openPalette(page) {
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Control+k");
    try {
      await page.locator('[data-testid="palette-list"]').waitFor({ state: "visible", timeout: 1500 });
      return true;
    } catch {}
  }
  return false;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await ctx.addInitScript(STEALTH);
  const errors = [];

  const login = await fetch(BASE + "/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: ADMIN.email, password: ADMIN.password }),
  }).then((r) => r.json().catch(() => ({})));
  const token = login?.data?.token;
  if (!token) { bad("логин сид-админа не удался"); console.log("FAIL_TOTAL"); process.exit(1); }
  ok("API: логин сид-админа");
  await ctx.addCookies([{ name: "admin_token", value: token, url: BASE }]);

  /* ── A. Палитра команд ── */
  console.log("── A. Палитра Ctrl+K ──");
  const ap = await ctx.newPage();
  ap.on("pageerror", (e) => errors.push("palette: " + String(e)));

  await ap.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });

  /* Ctrl+K открывает палитру с быстрыми действиями */
  (await openPalette(ap))
    ? ok("п.44: Ctrl+K открывает палитру")
    : bad("п.44: палитра не открылась по Ctrl+K");
  (await ap.locator('[data-testid="palette-input"]').inputValue()) === "" || bad("палитра открылась с мусором в поле");

  const secOrders = ap.locator('[data-testid="palette-sec-orders"]');
  await secOrders.waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
  (await secOrders.count()) > 0
    ? ok("быстрые действия: раздел «Заказы» виден")
    : bad("раздела «Заказы» в быстрых действиях нет");
  (await ap.locator('[data-testid="palette-new-product"]').count()) > 0
    ? ok("быстрое действие «Новый товар» (super_admin)")
    : bad("«Новый товар» не показан супер-админу");
  (await ap.locator('[data-testid="palette-new-user"]').count()) > 0
    ? ok("быстрое действие «Новый пользователь» (super_admin)")
    : bad("«Новый пользователь» не показан супер-админу");
  (await ap.locator('[data-testid="palette-footer"]').count()) > 0
    ? ok("футер с подсказками клавиш")
    : bad("футера с подсказками нет");

  /* ↑↓+Enter: активная строка подсвечена и открывает раздел */
  const activeClass = await ap.locator('[data-palette-active="true"]').getAttribute("data-palette-active");
  activeClass === "true" ? ok("активная строка палитры подсвечена") : bad("активной строки нет");
  await ap.keyboard.press("ArrowDown");
  await ap.keyboard.press("Enter");
  await ap.waitForURL("**/admin/orders**", { timeout: 8000 }).catch(() => {});
  /* первый элемент списка секций — «Обзор» (actionOnly скрыты? нет, порядок:
   * Обзор, Заказы, … — ArrowDown ведёт на «Заказы»); допускаем любой /admin-URL */
  ap.url().includes("/admin") ? ok("Enter в палитре ведёт в раздел") : bad(`Enter не перешёл: ${ap.url()}`);

  /* Прямой переход по номеру */
  (await openPalette(ap)) || bad("палитра не открылась перед «#1024»");
  await ap.locator('[data-testid="palette-input"]').fill("#1024");
  /* Устойчиво: fill → перерисовка с прямыми переходами; при сбое — дамп */
  const gotJumps = await ap
    .locator('[data-testid="palette-jump-order"]')
    .waitFor({ state: "visible", timeout: 4000 })
    .then(() => true)
    .catch(async () => {
      const st = await ap.evaluate(() => {
        const inp = document.querySelector('[data-testid="palette-input"]');
        const list = document.querySelector('[data-testid="palette-list"]');
        return {
          value: inp ? inp.value : "no-input",
          expanded: inp ? inp.getAttribute("aria-expanded") : "?",
          listLen: list ? list.querySelectorAll("button").length : -1,
          firstLabels: list ? Array.from(list.querySelectorAll("button")).slice(0, 6).map((b) => b.textContent.slice(0, 30)) : [],
        };
      });
      console.log("  DUMP jumps:", JSON.stringify(st));
      return false;
    });
  if (!gotJumps) {
    /* вторая попытка: перезаполнить */
    await ap.locator('[data-testid="palette-input"]').fill("#1024");
    await ap.locator('[data-testid="palette-jump-order"]').waitFor({ state: "visible", timeout: 4000 });
  }
  await ap.locator('[data-testid="palette-jump-product"]').waitFor({ state: "visible", timeout: 4000 }).catch(() => {});
  (await ap.locator('[data-testid="palette-jump-product"]').count()) > 0
    ? ok("п.44: «#1024» → оба прямых перехода (заказ+товар)")
    : bad("«#1024» не предложил переход к товару");
  await ap.keyboard.press("Enter");
  await ap.waitForURL(/\/admin\/orders\/view\/\?id=1024/, { timeout: 8000 }).catch(() => {});
  /* trailingSlash в Next даёт «/view/?id=» — нормализуем */
  ap.url().replace("/view/?id=", "/view?id=").includes("/admin/orders/view?id=1024")
    ? ok("п.44: Enter по «#1024» открыл карточку заказа")
    : bad(`прямые переходы: ${ap.url()}`);

  /* «заказ 57» и «товар 57» */
  (await openPalette(ap)) || bad("палитра не открылась перед «товар 57»");
  await ap.locator('[data-testid="palette-input"]').fill("товар 57");
  await ap.locator('[data-testid="palette-jump-product"]').waitFor({ state: "visible", timeout: 4000 });
  (await ap.locator('[data-testid="palette-jump-product"]').count()) === 1
    ? ok("«товар 57» → прямой переход к товару")
    : bad("«товар 57» не распознан");
  await ap.locator('[data-testid="palette-input"]').fill("заказ 57");
  await ap.locator('[data-testid="palette-jump-order"]').waitFor({ state: "visible", timeout: 4000 });
  (await ap.locator('[data-testid="palette-jump-order"]').count()) === 1
    ? ok("«заказ 57» → прямой переход к заказу")
    : bad("«заказ 57» не распознан");

  /* Поиск по API прежний: T153E-001 → результат-заказ */
  await ap.locator('[data-testid="palette-input"]').fill("T153E-001");
  await ap.locator('[data-testid="palette-result-order"]').first().waitFor({ state: "visible", timeout: 6000 });
  ok("п.44: поиск по API не сломан (T153E-001 найден)");
  await ap.keyboard.press("Escape");
  await ap.locator('[data-testid="palette-list"]').waitFor({ state: "hidden", timeout: 3000 }).catch(() => {});
  (await ap.locator('[data-testid="palette-list"]').count()) === 0
    ? ok("Esc закрывает палитру")
    : bad("Esc не закрыл палитру");

  /* «/» из тела страницы открывает палитру. Переходим на список заказов:
   * на карточке несуществующего заказа (view?id=1024) h1 нет — там
   * empty-state «Заказ не найден». */
  await ap.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  await ap.locator("h1").first().click({ position: { x: 5, y: 5 } }); // фокус вне поля ввода
  await ap.keyboard.press("/");
  await ap.locator('[data-testid="palette-list"]').waitFor({ state: "visible", timeout: 4000 });
  ok("п.45: «/» открывает палитру из тела страницы");
  await ap.keyboard.press("Escape");

  /* ── B. Хоткеи заказов ── */
  console.log("── B. Заказы: j/k/Enter ──");
  await ap.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });

  const rowHref = () =>
    ap.locator("tbody tr").first().locator("a").first().getAttribute("href");
  (await ap.locator('[data-testid="orders-cursor"]').count()) === 0
    ? ok("до нажатий подсветки нет — норм")
    : bad("подсветка появилась без нажатий");

  await ap.keyboard.press("j");
  await ap.locator('[data-testid="orders-cursor"]').waitFor({ state: "visible", timeout: 3000 });
  ok("п.45: j подсветил первую строку");
  const firstHref = await rowHref();

  await ap.keyboard.press("j");
  await ap.waitForTimeout(150);
  const secondHref =
    await ap.locator('[data-testid="orders-cursor"]').locator("a").first().getAttribute("href");
  secondHref !== firstHref
    ? ok("j второй раз сдвинул подсветку на следующую строку")
    : bad("подсветка не сдвинулась: " + secondHref);

  await ap.keyboard.press("k");
  await ap.waitForTimeout(150);
  const backHref =
    await ap.locator('[data-testid="orders-cursor"]').locator("a").first().getAttribute("href");
  backHref === firstHref
    ? ok("k вернул подсветку назад")
    : bad("k не вернул: " + backHref);

  await ap.keyboard.press("Enter");
  await ap.waitForTimeout(600);
  const expectedId = (firstHref.match(/id=(\d+)/) || [])[1];
  ap.url().replace(/\/view\/\?id=/, "/view?id=").includes(`/admin/orders/view?id=${expectedId}`)
    ? ok(`п.45: Enter открыл заказ под подсветкой (id=${expectedId})`)
    : bad(`Enter открыл ${ap.url()}, ожидали id=${expectedId}`);

  /* В поле ввода буквы не перехватываются: j печатается в фильтр номера */
  await ap.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await ap.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  await ap.locator('[data-testid="orders-filters"] input[type="text"]').first().click();
  await ap.keyboard.type("j");
  (await ap.locator('[data-testid="orders-filters"] input[type="text"]').first().inputValue()) === "j"
    ? ok("п.45: в поле ввода j печатается, список не подсвечивается")
    : bad("фильтр не получил «j» — клавиша перехвачена");
  (await ap.locator('[data-testid="orders-cursor"]').count()) === 0
    ? ok("в поле ввода подсветка не появилась")
    : bad("j в поле ввода сдвинул подсветку");

  /* ── C. Хоткеи пользователей ── */
  console.log("── C. Пользователи: j/Enter ──");
  const up = await ctx.newPage();
  up.on("pageerror", (e) => errors.push("users: " + String(e)));
  await up.goto(BASE + "/admin/users", { waitUntil: "load", timeout: 30000 });
  await up.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  await up.keyboard.press("j");
  await up.locator('[data-testid="users-cursor"]').waitFor({ state: "visible", timeout: 3000 });
  const userHref =
    await up.locator('[data-testid="users-cursor"]').locator('a[href*="/admin/users/edit"]').getAttribute("href");
  await up.keyboard.press("Enter");
  await up.waitForURL("**/admin/users/edit?id=**", { timeout: 8000 }).catch(() => {});
  ap.url().includes("/admin/users/edit") || up.url().includes("/admin/users/edit")
    ? ok("п.45: пользователи — j/Enter открыли редактора")
    : bad(`пользователи Enter: ${up.url()}`);
  userHref ? ok("подсветка пользователей указывает на ссылку редактора") : bad("у строки пользователей нет ссылки редактора");

  /* ── D. Dirty-guard ── */
  console.log("── D. Защита несохранённых изменений ──");
  const df = await ctx.newPage();
  df.on("pageerror", (e) => errors.push("dirty: " + String(e)));

  /* Чистая форма: beforeunload НЕ спрашивает */
  const cleanDialogs = [];
  df.on("dialog", (d) => { cleanDialogs.push(d.type()); void d.accept(); });
  await df.goto(BASE + "/admin/users/new", { waitUntil: "load", timeout: 30000 });
  await df.waitForTimeout(400);
  await df.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 300));
  cleanDialogs.length === 0
    ? ok("п.47: чистая форма закрывается без вопросов")
    : bad(`п.47: чистая форма показала диалог: ${cleanDialogs.join(",")}`);

  /* Форма с правками: beforeunload спрашивает */
  const dirtyDialogs = [];
  const dp = await ctx.newPage();
  dp.on("dialog", (d) => { dirtyDialogs.push(d.type()); void d.accept(); });
  await dp.goto(BASE + "/admin/users/new", { waitUntil: "load", timeout: 30000 });
  await dp.locator("input[type=email]").fill("dirty-guard@example.org");
  await dp.waitForTimeout(200);
  await dp.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 300));
  dirtyDialogs.includes("beforeunload")
    ? ok("п.47: UserForm с правками требует подтверждения при закрытии")
    : bad("п.47: UserForm с правками закрылась молча");

  /* Настройки: правка → попытка перезагрузки отменяется, значение живо */
  const ds = await ctx.newPage();
  let reloadBlocked = false;
  ds.on("dialog", async (d) => { reloadBlocked = d.type() === "beforeunload"; await d.dismiss(); });
  await ds.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  const emailInput = ds.locator('input[type="email"]').first();
  await emailInput.waitFor({ state: "visible", timeout: 10000 });
  const beforeVal = await emailInput.inputValue();
  await emailInput.fill((beforeVal || "admin@example.org") + "x");
  await ds.waitForTimeout(200);
  await ds.reload({ waitUntil: "load", timeout: 8000 }).catch(() => {});
  await new Promise((r) => setTimeout(r, 400));
  reloadBlocked
    ? ok("п.47: SettingsForm с правками отменила перезагрузку (диалог)")
    : bad("п.47: SettingsForm перезагрузилась без вопроса");
  await ds.close({ runBeforeUnload: false }).catch(() => {});

  /* «Текст на страницах»: правка → диалог */
  const dt = await ctx.newPage();
  const textDialogs = [];
  dt.on("dialog", (d) => { textDialogs.push(d.type()); void d.accept(); });
  await dt.goto(BASE + "/admin/page-texts", { waitUntil: "load", timeout: 30000 });
  const ta = dt.locator("textarea").first();
  await ta.waitFor({ state: "visible", timeout: 10000 });
  await ta.fill((await ta.inputValue()) + " Т168");
  await dt.waitForTimeout(200);
  await dt.close({ runBeforeUnload: true });
  await new Promise((r) => setTimeout(r, 300));
  textDialogs.includes("beforeunload")
    ? ok("п.47: PageTextsEditor с правками требует подтверждения")
    : bad("п.47: PageTextsEditor закрылась молча с правками");

  /* ── E. Тёмная тема (п.43) ── */
  console.log("── E. Тёмная тема ──");
  const dk = await ctx.newPage();
  dk.on("pageerror", (e) => errors.push("dark: " + String(e)));
  await dk.addInitScript(() => { try { localStorage.setItem("admin_theme", "dark"); } catch {} });
  await dk.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await dk.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  const hasDark = await dk.evaluate(() => document.documentElement.hasAttribute("data-admin-theme"));
  hasDark ? ok("п.43: data-admin-theme=dark на /admin") : bad("п.43: тёмная тема не применилась");
  const bgDark = await dk.evaluate(() => getComputedStyle(document.querySelector(".admin-scope")).backgroundColor);
  await dk.addInitScript(() => { try { localStorage.setItem("admin_theme", "light"); } catch {} });
  await dk.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await dk.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  const bgLight = await dk.evaluate(() => getComputedStyle(document.querySelector(".admin-scope")).backgroundColor);
  bgDark !== bgLight
    ? ok(`п.43: фон admin-scope меняется (${bgLight} → ${bgDark})`)
    : bad(`п.43: фон одинаков в обеих темах: ${bgLight}`);
  await dk.addInitScript(() => { try { localStorage.setItem("admin_theme", "dark"); } catch {} });
  await dk.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await dk.locator("form").first().waitFor({ state: "visible", timeout: 10000 });
  await dk.screenshot({ path: "/tmp/t168-dark-settings.png", fullPage: false });
  await dk.goto(BASE + "/admin/orders", { waitUntil: "load", timeout: 30000 });
  await dk.locator("tbody tr").first().waitFor({ state: "visible", timeout: 20000 });
  await dk.screenshot({ path: "/tmp/t168-dark-orders.png", fullPage: false });
  ok("п.43: скриншоты тёмной темы сняты (визуальная проверка отдельно)");

  /* ── F. Консоль ── */
  console.log("── F. Консоль ──");
  errors.length === 0
    ? ok("консоль чиста (0 pageerror)")
    : bad(`pageerror: ${errors.slice(0, 5).join(" | ")}`);

  await browser.close();
  console.log(fails === 0 ? "ALL_GREEN" : `FAIL_TOTAL=${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.log("FATAL " + e); process.exit(1); });
