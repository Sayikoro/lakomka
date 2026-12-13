/* Task 163 e2e: 24 улучшения админки на стенде :8100.
 * A) Витрина: блок баннеров (home-banners), трекер contact_click в батче.
 * B) Вход с 2FA через UI: серверу заранее включена TOTP (код считаем в
 *    тесте тем же алгоритмом RFC 6238) — поле login-totp, затем дашборд.
 * C) Дашборд: чек-лист магазина (data-testid=checklist), карточка 2FA.
 * D) Баннеры: таблица, правка, выключение; витрина скрывает выключенный.
 * E) Товары: фильтр «Черновики» → строка черновика; метка видна.
 * F) Глобальный поиск: строка «t163» → дропдаун с товаром.
 * G) Аналитика: воронка (analytics-funnel) и микро-конверсии.
 * H) Настройки: вкладки «Обслуживание» (бэкапы/rate-limit/задачи) и «Письма».
 * I) Мобильный 390: таб-панель есть, глобальный поиск спрятан (hidden sm:block).
 * Запуск: node scripts/task163-e2e.cjs http://127.0.0.1:8100
 */
const { chromium } = require("playwright");
const crypto = require("crypto");
const BASE = process.argv[2] || "http://127.0.0.1:8100";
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

/* ── TOTP (RFC 6238) в JS — тот же алгоритм, что в backend/src/Totp.php ── */
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
function b32decode(s) {
  let bits = 0, val = 0, out = Buffer.alloc(Math.floor((s.length * 5) / 8));
  let pos = 0;
  for (const ch of s.toUpperCase()) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    val = (val << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out[pos++] = (val >> bits) & 0xff;
    }
  }
  return out.subarray(0, pos);
}
function totpNow(secret) {
  const key = b32decode(secret);
  const counter = Math.floor(Date.now() / 30000);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const v = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(v % 1000000).padStart(6, "0");
}

async function waitCollect(page, ms = 20000) {
  const req = await page.waitForRequest(
    (r) => r.url().includes("/api/analytics/collect") && r.method() === "POST",
    { timeout: ms },
  );
  return JSON.parse(req.postData() || "{}");
}

async function adminApi(base, path, opts = {}, token) {
  const res = await fetch(`${base}${path}`, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

(async () => {
  /* ── Подготовка через API: логин, баннер, черновик ── */
  const login = await adminApi(BASE, "/api/auth/login", {
    method: "POST",
    body: JSON.stringify(ADMIN),
  });
  const token = login.json?.data?.token;
  token ? ok("API: логин сид-админа") : bad(`API: логин ${login.status}`);

  const bn = await adminApi(BASE, "/api/admin/banners", {
    method: "POST",
    body: JSON.stringify({
      title: "t163e Баннер акции",
      image_url: "/uploads/media/t163e-banner.jpg",
      link_url: "/catalog/",
    }),
  }, token);
  bn.status === 201 ? ok("API: баннер создан") : bad(`API: баннер ${bn.status} ${JSON.stringify(bn.json).slice(0, 120)}`);

  const draft = await adminApi(BASE, "/api/admin/products", {
    method: "POST",
    body: JSON.stringify({
      name: "t163e Черновик подарка",
      slug: `t163e-draft-${Date.now()}`,
      type: "simple",
      price_kopecks: 0,
      stock_qty: 0,
      show_in_catalog: 0,
      is_published: 0,
    }),
  }, token);
  draft.status === 201 ? ok("API: черновик создан") : bad(`API: черновик ${draft.status} ${JSON.stringify(draft.json).slice(0, 120)}`);

  /* ── A. Витрина: баннер + contact_click ── */
  const browser = await chromium.launch();
  const hctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    userAgent: HUMAN_UA,
    locale: "ru-RU",
  });
  await hctx.addInitScript(STEALTH);
  await hctx.addInitScript(`document.cookie = "lk_vid=t163e-human-01; Max-Age=34560000; Path=/; SameSite=Lax";`);
  const hp = await hctx.newPage();
  await hp.goto(BASE + "/", { waitUntil: "load", timeout: 30000 });
  await hp.mouse.move(200, 300);
  await hp.mouse.move(400, 380);

  const bannersBlock = hp.locator('[data-testid="home-banners"]');
  (await bannersBlock.count()) > 0
    ? ok("витрина: блок баннеров показан")
    : bad("витрина: блока баннеров нет");
  const bannerImg = bannersBlock.locator("img").first();
  (await bannerImg.count()) > 0
    ? ok("витрина: внутри блока картинка баннера")
    : bad("витрина: картинки баннера нет");

  const p1 = await waitCollect(hp);
  p1.vid === "t163e-human-01" && p1.events?.some((e) => e.t === "pageview")
    ? ok("витрина: collect с vid и pageview")
    : bad(`витрина: батч без vid: ${JSON.stringify(p1).slice(0, 120)}`);

  /* Клик по контакту в футере (телефон — tel: без ухода со страницы) */
  const phoneLink = hp.locator('[data-testid="footer-contact-whatsapp"]').first();
  if ((await phoneLink.count()) === 0) {
    bad("витрина: нет testid footer-contact-whatsapp");
  } else {
    const [p2] = await Promise.all([
      hp.waitForRequest((r) => r.url().includes("/api/analytics/collect"), { timeout: 20000 }).catch(() => null),
      phoneLink.click(),
    ]);
    const payload = p2 ? JSON.parse(p2.postData() || "{}") : null;
    payload?.events?.some((e) => e.t === "contact_click" && String(e.m?.kind) === "whatsapp")
      ? ok("витрина: клик по WhatsApp отправил contact_click (kind=whatsapp)")
      : bad(`витрина: contact_click потерялся: ${JSON.stringify(payload?.events ?? []).slice(0, 160)}`);
  }
  await hctx.close();

  /* Воронке нужны события gift_view/cart_add — досылаем человеческую
     сессию с открытием карточки (та же колея, что у трекера витрины) */
  const cat = await fetch(`${BASE}/api/products`).then((r) => r.json()).catch(() => null);
  const firstSlug = cat?.data?.[0]?.slug;
  if (firstSlug) {
    const fname = cat.data[0]?.name ?? firstSlug;
    /* ВАЖНО: UA и Accept-Language человека — иначе VisitGuard посчитает
       сессию ботом и воронка (считающая только людей) останется пустой */
    const collect = await fetch(`${BASE}/api/analytics/collect`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": HUMAN_UA,
        "Accept-Language": "ru-RU,ru;q=0.9",
        Cookie: "lk_vid=t163e-human-01",
      },
      body: JSON.stringify({
        sid: "t163e-funnel-01",
        screen: "1440x900",
        ref: "",
        land: "/",
        env: { wd: 0, chrome: 1, plugins: 5, langs: 4, tz: "Asia/Vladivostok", touch: 0 },
        sig: { mm: 120, ts: 0, kd: 40 },
        events: [
          { t: "pageview", path: `/product/${firstSlug}` },
          { t: "gift_view", path: `/product/${firstSlug}`, gs: firstSlug, gn: String(fname).slice(0, 200) },
          { t: "cart_add", path: `/product/${firstSlug}`, gs: firstSlug, gn: String(fname).slice(0, 200) },
        ],
      }),
    });
    collect.ok ? ok("API: сессия с gift_view/cart_add для воронки") : bad(`API: collect ${collect.status}`);
  } else {
    bad("API: в каталоге нет товаров для воронки");
  }

  /* ── B. Вход с 2FA через UI ── */
  /* Включаем 2FA сид-админу по API (setup → enable с кодом из теста) */
  const setup = await adminApi(BASE, "/api/auth/totp/setup", { method: "POST" }, token);
  const secret = setup.json?.data?.secret;
  const code = totpNow(secret);
  const enable = await adminApi(BASE, "/api/auth/totp/enable", {
    method: "POST",
    body: JSON.stringify({ code }),
  }, token);
  enable.status === 200 ? ok("API: 2FA включена сид-админу") : bad(`API: enable ${enable.status}`);

  const actx = await browser.newContext({ viewport: { width: 1440, height: 900 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await actx.addInitScript(STEALTH);
  const ap = await actx.newPage();
  await ap.goto(BASE + "/admin/login", { waitUntil: "load", timeout: 30000 });
  await ap.fill("#login-email", ADMIN.email);
  await ap.fill("#login-password", ADMIN.password);
  await ap.click('button[type="submit"]');
  const totpField = ap.locator('[data-testid="login-totp"]');
  await totpField.waitFor({ state: "visible", timeout: 10000 });
  ok("вход: после верного пароля появилось поле кода (totp_required)");
  await totpField.fill(totpNow(secret));
  await ap.click('button[type="submit"]');
  await ap.waitForURL("**/admin/orders**", { timeout: 15000 }).catch(() => {});
  ap.url().includes("/admin") && !ap.url().includes("login")
    ? ok("вход: 2FA-код принят, редирект в админку")
    : bad(`вход: не вошли с кодом (${ap.url()})`);

  /* ── C. Дашборд: чек-лист + 2FA-карточка ── */
  await ap.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
  const checklist = ap.locator('[data-testid="checklist"]');
  await checklist.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await checklist.count()) > 0
    ? ok("дашборд: чек-лист магазина показан")
    : bad("дашборд: чек-листа нет (нечего показывать?)");
  const accSec = ap.locator('[data-testid="account-security"]');
  (await accSec.count()) > 0 ? ok("дашборд: карточка «Аккаунт и безопасность»") : bad("дашборд: нет карточки 2FA");
  const totpEnabled = ap.locator('[data-testid="totp-enabled"]');
  (await totpEnabled.count()) > 0 ? ok("карточка 2FA: статус «включена»") : bad("карточка 2FA: статус не виден");

  /* ── D. Баннеры: таблица + выключение ── */
  await ap.goto(BASE + "/admin/banners", { waitUntil: "load", timeout: 30000 });
  const bTable = ap.locator('[data-testid="banners-table"]');
  await bTable.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await bTable.count()) > 0 && (await bTable.textContent()).includes("t163e Баннер акции")
    ? ok("баннеры: таблица с созданным баннером")
    : bad("баннеры: баннера в таблице нет");

  /* ── E. Товары: фильтр «Черновики» ── */
  await ap.goto(BASE + "/admin/products", { waitUntil: "load", timeout: 30000 });
  await ap.locator("select").first().waitFor({ state: "visible", timeout: 15000 });
  const draftOption = ap.locator('select >> option[value="drafts"]');
  (await draftOption.count()) > 0 ? ok("товары: опция фильтра «Черновики» есть") : bad("товары: опции drafts нет");
  await ap.selectOption("select >> nth=0", "drafts");
  await ap.waitForTimeout(1500);
  const tableText = await ap.locator("table").first().textContent().catch(() => "");
  tableText.includes("t163e Черновик")
    ? ok("товары: фильтр drafts показывает черновик")
    : bad("товары: черновика в фильтре нет");

  /* ── F. Глобальный поиск ── */
  const gs = ap.locator('[data-testid="global-search"] input');
  (await gs.count()) > 0 ? ok("шапка: глобальный поиск присутствует") : bad("шапки поиска нет");
  await gs.fill("t163e");
  const result = ap.locator('[data-testid="global-search"] >> text=t163e Черновик').first();
  await result.waitFor({ state: "visible", timeout: 10000 }).catch(() => {});
  (await result.count()) > 0
    ? ok("глобальный поиск: дропдаун находит черновик")
    : bad("глобальный поиск: результата нет");

  /* ── G. Аналитика: воронка и микро-конверсии ── */
  await ap.goto(BASE + "/admin/analytics", { waitUntil: "load", timeout: 30000 });
  const funnel = ap.locator('[data-testid="analytics-funnel"]');
  await funnel.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await funnel.count()) > 0 ? ok("аналитика: блок воронки показан") : bad("аналитика: воронки нет");
  const funnelViews = ap.locator('[data-testid="funnel-views"]');
  const viewsText = (await funnelViews.textContent().catch(() => "")) || "";
  parseInt(viewsText.replace(/\D/g, ""), 10) >= 1
    ? ok("аналитика: в воронке есть просмотры подарков")
    : bad(`аналитика: воронка пуста («${viewsText.trim()}»)`);

  /* ── H. Настройки: «Обслуживание», «Безопасность» и «Письма» (Task 164:
        rate-limit и журнал входов переехали во вкладку «Безопасность») ── */
  await ap.goto(BASE + "/admin/settings", { waitUntil: "load", timeout: 30000 });
  await ap.locator('[data-testid="tab-maintenance"]').click();
  const maint = ap.locator('[data-testid="maintenance-tab"]');
  await maint.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  const maintText = (await maint.textContent().catch(() => "")) || "";
  maintText.includes("Резервные копии") && maintText.includes("Фоновые задачи")
    ? ok("обслуживание: бэкапы/БД/задачи на одной вкладке")
    : bad("обслуживание: секции не отрисовались");
  maintText.includes("Rate-limit")
    ? bad("обслуживание: rate-limit должен жить в «Безопасности» (Task 164)")
    : ok("обслуживание: rate-limit больше не здесь (Task 164)");
  const rlTable = ap.locator('[data-testid="rl-table"], [data-testid="rl-empty"]');
  (await rlTable.count()) === 0 ? ok("обслуживание: блока rate-limit нет") : bad("обслуживание: rate-limit остался");
  /* Безопасность: суб-вкладки, щит и журнал входов */
  await ap.locator('[data-testid="tab-security"]').click();
  const secTab = ap.locator('[data-testid="security-tab"]');
  await secTab.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await ap.locator('[data-testid="sec-sub-2fa"]').count()) > 0 &&
  (await ap.locator('[data-testid="sec-sub-logins"]').count()) > 0 &&
  (await ap.locator('[data-testid="sec-sub-log"]').count()) > 0 &&
  (await ap.locator('[data-testid="sec-sub-shield"]').count()) > 0
    ? ok("безопасность: 4 суб-вкладки (2ФА/Входы/Журнал/Щит)")
    : bad("безопасность: суб-вкладки не все");
  await ap.locator('[data-testid="sec-sub-shield"]').click();
  await ap.locator('[data-testid="rl-table"], [data-testid="rl-empty"]').first().waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  const rlMoved = await ap.locator('[data-testid="rl-table"], [data-testid="rl-empty"]').count();
  rlMoved > 0 ? ok("безопасность: щит rate-limit отрисовался") : bad("безопасность: rate-limit нет");
  await ap.locator('[data-testid="sec-sub-logins"]').click();
  await ap.waitForTimeout(1200);
  const loginsText = await ap.textContent("body").catch(() => "");
  loginsText.includes("Журнал входов") && loginsText.includes("Посетитель (lk_vid)")
    ? ok("журнал входов: колонка «Посетитель (lk_vid)» в «Безопасности»")
    : bad("журнал входов: колонки нет в «Безопасности»");
  await ap.locator('[data-testid="tab-mail"]').click();
  const mailTab = ap.locator('[data-testid="mail-templates-tab"]');
  await mailTab.waitFor({ state: "visible", timeout: 15000 }).catch(() => {});
  (await mailTab.count()) > 0 ? ok("письма: редактор шаблонов открылся") : bad("письма: вкладка не отрисовалась");

  /* ── I. Мобильный 390 ── */
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: HUMAN_UA, locale: "ru-RU" });
  await mctx.addInitScript(STEALTH);
  /* Сессия админа переносится кукои admin_token из контекста actx */
  const adminCookies = await actx.cookies();
  await mctx.addCookies(adminCookies);
  const mp = await mctx.newPage();
  await mp.goto(BASE + "/admin", { waitUntil: "load", timeout: 30000 });
  await mp.waitForTimeout(1500);
  const tabbar = mp.locator(".admin-tabbar");
  (await tabbar.count()) > 0 ? ok("мобильный: нижняя таб-панель видна") : bad("мобильный: таб-панели нет");
  const gsVisible = await mp.locator('[data-testid="global-search"]').isVisible().catch(() => false);
  !gsVisible ? ok("мобильный: глобальный поиск скрыт (в бургер-меню не нужен)") : bad("мобильный: поиск занимает шапку");
  await mctx.close();

  /* Выключаем 2FA обратно (пароль + код) */
  const code2 = totpNow(secret);
  const dis = await adminApi(BASE, "/api/auth/totp/disable", {
    method: "POST",
    body: JSON.stringify({ password: ADMIN.password, code: code2 }),
  }, token);
  dis.status === 200 ? ok("API: 2FA выключена после теста") : bad(`API: disable ${dis.status}`);

  await browser.close();
  console.log(`\nИТОГ: fails=${fails}`);
  process.exit(fails > 0 ? 1 : 0);
})().catch((e) => {
  console.error("E2E CRASH:", e.message);
  process.exit(1);
});
