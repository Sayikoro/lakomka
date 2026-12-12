/* Task 161 e2e: скрытие категории тумблером и его следы на витрине (:8099).
 * A) Логин админом (сид task153-e2e-seed.php).
 * B) Админка → «SEO категорий»: бейдж «нет подарков» у пустой «Тубы»,
 *    тумблер «скрыть» у «Жести».
 * C) Клик «скрыть» → бейдж «скрыта» + кнопка «показать» (список перечитан).
 * D) Витрина каталога: после монтирования живой справочник без «Жести» —
 *    плитка исчезла из фильтров; «Тубы» на месте (регресс Task 159).
 * E) Лендинг /catalog/zhest/ — честное «раздел недоступен» + 0 карточек
 *    (НЕ весь каталог, грабля Task 159).
 * F) Главная: плитка категории с category=zhest исчезла после монтирования.
 * G) Товары скрытой категории продолжают приходить в /api/products
 *    (скрывается навигация, не товары).
 * H) Возврат «показать» → «Жесть» вернулась в фильтры, лендинг снова с товарами.
 * I) Заглушка /brand/category-placeholder.svg отдаётся статикой (200, SVG).
 * Запуск: node scripts/task161-e2e.cjs http://127.0.0.1:8099
 */
const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8099";
const ADMIN = { email: "t153e-admin@lakomka.local", password: "T153e-Admin-2026!" };

let fails = 0;
const ok = (m) => console.log(`  OK  ${m}`);
const bad = (m) => { fails++; console.log(`  FAIL ${m}`); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const p = await ctx.newPage();

  // ── A. Логин ──
  await p.goto(BASE + "/admin/login/", { waitUntil: "load", timeout: 30000 });
  const logged = await p.evaluate(async (creds) => {
    const r = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(creds),
    });
    return r.ok;
  }, ADMIN);
  logged ? ok("логин супер-админом") : bad("логин не прошёл");

  // ── B. Панель «SEO категорий» ──
  await p.goto(BASE + "/admin/products/", { waitUntil: "load", timeout: 30000 });
  await p.click('[data-testid="categories-seo-panel-toggle"]');
  await p.waitForSelector('[data-testid="categories-seo-list"]', { timeout: 15000 })
    .then(() => ok("панель «SEO категорий» раскрыта"))
    .catch(() => bad("панель «SEO категорий» не раскрылась"));
  (await p.locator('[data-testid="cat-empty-badge-tuby"]').count()) > 0
    ? ok("у пустой «Тубы» бейдж «нет подарков»")
    : bad("нет бейджа «нет подарков» у «Тубы»");
  const zhestBtn = p.locator('[data-testid="cat-visibility-zhest"]');
  (await zhestBtn.count()) > 0 && (await zhestBtn.textContent())?.trim() === "скрыть"
    ? ok("у «Жести» тумблер в состоянии «скрыть»")
    : bad("тумблер «Жести» отсутствует или в неверном состоянии");

  // ── C. Скрываем «Жесть» ──
  await zhestBtn.click();
  await p.waitForSelector('[data-testid="cat-hidden-badge-zhest"]', { timeout: 15000 })
    .then(() => ok("после клика: бейдж «скрыта» появился (список перечитан)"))
    .catch(() => bad("бейдж «скрыта» не появился"));
  (await zhestBtn.textContent())?.trim() === "показать"
    ? ok("кнопка переключилась на «показать»")
    : bad("кнопка не переключилась на «показать»");

  // ── D. Витрина: фильтры каталога без «Жести» ──
  await p.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 30000 });
  await p.waitForFunction(
    () => ![...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Жесть"),
    { timeout: 20000 }
  ).then(() => ok("скрытая «Жесть» исчезла из плиток фильтров каталога (живой справочник)"))
    .catch(() => bad("«Жесть» всё ещё в фильтрах каталога"));
  const tubyInFilters = await p.locator('button:has-text("Тубы")').count();
  tubyInFilters >= 1 ? ok("«Тубы» на месте в фильтрах (регресс Task 159)") : bad("«Тубы» пропала из фильтров");

  // ── E. Лендинг скрытой категории — честное недоступное состояние ──
  await p.goto(BASE + "/catalog/zhest/", { waitUntil: "load", timeout: 30000 });
  await p.waitForSelector('[data-testid="catalog-empty"]', { timeout: 15000 })
    .then(() => ok("лендинг /catalog/zhest: пустое состояние показано"))
    .catch(() => bad("лендинг скрытой категории без пустого состояния"));
  const missingText = await p.locator('[data-testid="catalog-empty"]').textContent();
  (missingText || "").includes("недоступен")
    ? ok("текст «раздел сейчас недоступен» (catalog_category_missing)")
    : bad(`неожиданный текст пустого состояния: ${(missingText || "").slice(0, 80)}`);
  const prodLinks = await p.locator('a[href^="/product/"]').count();
  prodLinks === 0 ? ok("0 карточек товаров на лендинге скрытой категории") : bad(`на лендинге скрытой категории ${prodLinks} товаров (протекает каталог)`);

  // ── F. Главная: плитка скрытой категории исчезла после монтирования ──
  await p.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  await p.waitForFunction(
    () => document.querySelectorAll('a[href*="category=zhest"]').length === 0,
    { timeout: 20000 }
  ).then(() => ok("на главной плитка «Жесть» исчезла (живой справочник)"))
    .catch(() => bad("на главной плитка «Жесть» осталась"));

  // ── G. Товары скрытой категории живут в /api/products ──
  const zhestProducts = await p.evaluate(async () => {
    const r = await fetch("/api/products", { cache: "no-store" });
    const j = await r.json();
    return (j.data || []).filter((x) => x.category_id === 3).length;
  });
  zhestProducts > 0
    ? ok(`товары «Жести» (${zhestProducts} шт) продолжают приходить в /api/products`)
    : bad("товары скрытой категории пропали из /api/products");

  // ── I. Заглушка категории отдаётся статикой ──
  const ph = await p.evaluate(async () => {
    const r = await fetch("/brand/category-placeholder.svg", { cache: "no-store" });
    const txt = await r.text();
    return { status: r.status, svg: txt.startsWith("<svg") || txt.includes("<svg") };
  });
  ph.status === 200 && ph.svg ? ok("заглушка category-placeholder.svg: 200 и валидный SVG") : bad(`заглушка: ${JSON.stringify(ph)}`);

  // ── H. Возврат: «показать» → всё на месте ──
  await p.goto(BASE + "/admin/products/", { waitUntil: "load", timeout: 30000 });
  await p.click('[data-testid="categories-seo-panel-toggle"]');
  await p.waitForSelector('[data-testid="cat-visibility-zhest"]', { timeout: 15000 });
  await p.locator('[data-testid="cat-visibility-zhest"]').click();
  await p.waitForFunction(
    () => ![...document.querySelectorAll('[data-testid^="cat-hidden-badge-"]')].some((el) => el.getAttribute("data-testid") === "cat-hidden-badge-zhest"),
    { timeout: 15000 }
  ).then(() => ok("после «показать»: бейдж «скрыта» исчез"))
    .catch(() => bad("бейдж «скрыта» не исчез после возврата"));

  await p.goto(BASE + "/catalog/", { waitUntil: "load", timeout: 30000 });
  await p.waitForFunction(
    () => [...document.querySelectorAll("button")].some((b) => b.textContent.trim() === "Жесть"),
    { timeout: 20000 }
  ).then(() => ok("«Жесть» вернулась в фильтры каталога"))
    .catch(() => bad("«Жесть» не вернулась в фильтры"));

  await p.goto(BASE + "/catalog/zhest/", { waitUntil: "load", timeout: 30000 });
  await p.waitForFunction(
    () => document.querySelectorAll('a[href^="/product/"]').length > 0,
    { timeout: 20000 }
  ).then(() => ok("лендинг /catalog/zhest снова показывает товары"))
    .catch(() => bad("лендинг «Жести» пуст после возврата"));

  await browser.close();
  console.log(fails === 0 ? "  ИТОГО: всё зелёное" : `  ИТОГО: провалов: ${fails}`);
  process.exit(fails === 0 ? 0 : 1);
})().catch((e) => { console.log("  FAIL скрипт упал:", e.message); process.exit(1); });
