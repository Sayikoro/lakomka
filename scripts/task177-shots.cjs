/* Task 177: визуальные пробы стекла/классики по разделам админки */
const { chromium } = require("playwright");

(async () => {
  const BASE = "http://127.0.0.1:3100";
  const browser = await chromium.launch({ args: ["--use-gl=swiftshader"] });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e.message).slice(0, 160)));

  // Логин через API (обход формы)
  await page.goto(BASE + "/admin/login", { waitUntil: "load" });
  for (let i = 0; i < 5; i++) {
    const ok = await page.evaluate(async () => {
      const r = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: "admin@lakomka.local", password: "Lakomka2026!" }) });
      return r.ok;
    });
    if (ok) break;
    await page.waitForTimeout(16000);
  }

  const shots = [
    ["login-glass", "/admin/login", null],
    ["orders-glass", "/admin/orders", null],
    ["products-glass", "/admin/products", null],
    ["settings-glass", "/admin/settings", null],
    ["settings-shop-glass", "/admin/settings?tab=shop", null],
    ["users-glass", "/admin/users", null],
    ["analytics-glass", "/admin/analytics", null],
    ["files-glass", "/admin/files", null],
    ["security-glass", "/admin/settings?tab=security", null],
    ["candies-glass", "/admin/candies", null],
  ];

  for (const [name, path] of shots) {
    await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: `/tmp/render/t177-${name}.png` });
    console.log("shot", name);
  }

  // Классика: переключаем через localStorage и reload
  await page.evaluate(() => { localStorage.setItem("admin_ui_theme", "classic"); });
  await page.goto(BASE + "/admin/orders", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: "/tmp/render/t177-orders-classic.png" });
  await page.goto(BASE + "/admin/settings?tab=shop", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2000);
  await page.screenshot({ path: "/tmp/render/t177-settings-shop-classic.png" });

  // Тёмное стекло
  await page.evaluate(() => { localStorage.setItem("admin_ui_theme", "glass"); localStorage.setItem("admin_theme", "dark"); });
  await page.goto(BASE + "/admin/products", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: "/tmp/render/t177-products-glass-dark.png" });

  // Открыть стеклянный селект (статус заказа) — попап списка
  await page.evaluate(() => { localStorage.setItem("admin_theme", "light"); });
  await page.goto(BASE + "/admin/orders", { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(1800);
  const sel = page.locator('[role="combobox"]').first();
  if (await sel.count()) {
    await sel.click();
    await page.waitForTimeout(1200);
    await page.screenshot({ path: "/tmp/render/t177-select-open.png" });
    console.log("select opened");
  } else {
    console.log("WARN no combobox on orders");
  }

  console.log("pageerrors:", errors.length ? errors : "none");
  await browser.close();
})().catch((e) => { console.error("FATAL", e); process.exit(1); });
