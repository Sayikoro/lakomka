"use client";

/* Глобальный поиск + палитра команд (Task 163 п.41 → Task 168 п.44).
 *
 * Раньше: поле в шапке с поиском по API (товары/заказы/пользователи/
 * категории) и фокусом по Ctrl/Cmd+K. Теперь это полноценная палитра:
 *  - Ctrl/Cmd+K или «/» открывают её из любого места (если фокус не в поле
 *    ввода — иначе печатаем символ, а не открываем палитру);
 *  - сразу видны быстрые действия: разделы админки (по роли) и создание
 *    товара/пользователя;
 *  - прямые переходы по номеру: «#1024», «заказ 1024», «товар 57», «57» —
 *    не нужен поиск по совпадению, когда известен id;
 *  - запрос от 2 символов — прежний поиск по API, результаты сгруппированы;
 *  - ↑/↓ по списку, Enter — открыть, Esc — закрыть; активная строка
 *    подсвечена и подскролливается.
 *
 * Разделы и их видимость по ролям зеркалят NAV_GROUPS из admin/layout —
 * при изменении меню синхронизировать вручную. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

type Role = "super_admin" | "editor" | "viewer";

interface SearchResults {
  products: { id: number; name: string; sku: string | null; slug: string; price_kopecks: number; type: string; is_published: number }[];
  orders: { id: number; order_number: string; customer_name: string; customer_phone: string; status: string; total_kopecks: number }[];
  users: { id: number; email: string; name: string | null; role: string }[];
  categories: { id: number; slug: string; name: string; is_hidden: number }[];
}

const EMPTY: SearchResults = { products: [], orders: [], users: [], categories: [] };

/* Быстрые действия: разделы (roles — кому видно) и создание сущностей.
 * Порядок = порядок сайдбара. */
interface PaletteItem {
  label: string;
  hint?: string;
  href: string;
  testid?: string;
  roles?: Role[];
  actionOnly?: boolean; // показывать только при пустом запросе
}

const PALETTE_ITEMS: PaletteItem[] = [
  { label: "Обзор", href: "/admin" },
  { label: "Заказы", href: "/admin/orders" },
  { label: "Аналитика", href: "/admin/analytics" },
  { label: "Товары", href: "/admin/products" },
  { label: "Новый товар", hint: "создать", href: "/admin/products/new", roles: ["super_admin", "editor"], actionOnly: true, testid: "palette-new-product" },
  { label: "Рецепты веса", href: "/admin/weight-recipes" },
  { label: "Конфеты", href: "/admin/candies" },
  { label: "PDF-подарки", href: "/admin/pdf", roles: ["super_admin", "editor"] },
  { label: "Файлы", href: "/admin/files", roles: ["super_admin", "editor"] },
  { label: "Баннеры", href: "/admin/banners", roles: ["super_admin", "editor"] },
  { label: "Текст на страницах", href: "/admin/page-texts", roles: ["super_admin", "editor"] },
  { label: "Пользователи", href: "/admin/users", roles: ["super_admin"] },
  { label: "Новый пользователь", hint: "создать", href: "/admin/users/new", roles: ["super_admin"], actionOnly: true, testid: "palette-new-user" },
  { label: "Настройки", href: "/admin/settings", roles: ["super_admin"] },
];

/* Прямые переходы по номеру: «#1024», «заказ 1024», «товар 57», «57» */
function directJumps(q: string): PaletteItem[] {
  const s = q.trim().toLowerCase();
  const jumps: PaletteItem[] = [];
  const addOrder = (n: string) =>
    jumps.push({ label: `Заказ №${n} — открыть карточку`, href: `/admin/orders/view?id=${n}`, testid: "palette-jump-order" });
  const addProduct = (n: string) =>
    jumps.push({ label: `Товар №${n} — открыть редактор`, href: `/admin/products/edit?id=${n}`, testid: "palette-jump-product" });
  const mHash = /^#(\d{1,10})$/.exec(s);
  const mOrder = /^(заказ|order|ордер)\s*№?\s*(\d{1,10})$/.exec(s);
  const mProduct = /^(товар|product|продукт)\s*№?\s*(\d{1,10})$/.exec(s);
  const mNum = /^(\d{1,10})$/.exec(s);
  if (mHash) {
    addOrder(mHash[1]);
    addProduct(mHash[1]);
  } else if (mOrder) {
    addOrder(mOrder[2]);
  } else if (mProduct) {
    addProduct(mProduct[2]);
  } else if (mNum) {
    /* Голый номер — вероятно заказ (самый частый поиск), предложим и товар */
    addOrder(mNum[1]);
    addProduct(mNum[1]);
  }
  return jumps;
}

function isTypingTarget(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  const tag = t.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    t.isContentEditable
  );
}

export function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [role, setRole] = useState<Role | null>(null);
  const [cursor, setCursor] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  /* Роль — для фильтра быстрых действий (viewer не должен видеть
   * «Пользователи»/«Настройки»: guard всё равно уведёт на вход) */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/auth/me`, { credentials: "include", cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (alive && res.ok && json.data?.role) setRole(json.data.role as Role);
      } catch {
        /* палитра без быстрых действий всё равно ищет */
      }
    })();
    return () => {
      alive = false;
    };
  }, [apiUrl]);

  const openPalette = useCallback(() => {
    setOpen(true);
    inputRef.current?.focus();
  }, []);

  /* Ctrl/Cmd+K — открыть палитру из любого места; «/» — то же, но только
   * когда фокус не в поле ввода (иначе просто печатаем слэш). Esc — закрыть. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.key === "/" && !isTypingTarget(e.target)) {
        e.preventDefault();
        openPalette();
        return;
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openPalette]);

  /* Клик мимо — закрыть дропдаун */
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  const doSearch = useCallback(
    async (query: string) => {
      if (query.trim().length < 2) {
        setResults(null);
        return;
      }
      setLoading(true);
      try {
        const res = await fetch(`${apiUrl}/admin/search?q=${encodeURIComponent(query.trim())}`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (res.ok) setResults({ ...EMPTY, ...(json.data as SearchResults) });
        else setResults(EMPTY);
      } catch {
        setResults(EMPTY);
      } finally {
        setLoading(false);
      }
    },
    [apiUrl],
  );

  /* Debounce 300 мс на ввод */
  useEffect(() => {
    const t = setTimeout(() => void doSearch(q), 300);
    return () => clearTimeout(t);
  }, [q, doSearch]);

  /* ── Сборка плоского списка строк палитры (для ↑/↓/Enter) ── */
  const query = q.trim();
  const searchMode = query.length >= 2;
  const jumps = searchMode ? directJumps(query) : [];

  const quickItems = PALETTE_ITEMS.filter((item) => {
    if (item.roles && (role === null || !item.roles.includes(role))) return false;
    if (searchMode && !item.label.toLowerCase().includes(query)) return false;
    return true;
  });
  const actionItems = searchMode ? [] : quickItems.filter((i) => i.actionOnly);
  /* Стабильные testid разделов — для e2e: /admin/orders → palette-sec-orders */
  const secSlug = (href: string) =>
    "sec-" + (href === "/admin" ? "home" : href.replace("/admin/", "").replace(/\//g, "-"));
  const sectionItems = searchMode ? quickItems.filter((i) => !i.actionOnly) : quickItems.filter((i) => !i.actionOnly);

  interface FlatItem {
    key: string;
    label: string;
    hint?: string;
    href: string;
    testid?: string;
  }
  const flat: FlatItem[] = [
    ...sectionItems.map((i) => ({ key: `sec:${i.href}`, label: i.label, hint: "раздел", href: i.href, testid: `palette-${secSlug(i.href)}` })),
    ...actionItems.map((i) => ({ key: `act:${i.href}`, label: i.label, hint: i.hint, href: i.href, testid: i.testid })),
    ...jumps.map((i) => ({ key: `jump:${i.href}`, label: i.label, hint: "перейти", href: i.href, testid: i.testid })),
  ];
  if (results !== null && results.products.length > 0) {
    for (const p of results.products) {
      flat.push({
        key: `p${p.id}`,
        label: `${p.name}${p.sku ? ` · ${p.sku}` : ""}`,
        hint: "товар",
        href: `/admin/products/edit?id=${p.id}`,
        testid: "palette-result-product",
      });
    }
  }
  if (results !== null && results.orders.length > 0) {
    for (const o of results.orders) {
      flat.push({
        key: `o${o.id}`,
        label: `${o.order_number} · ${o.customer_name || ""} · ${o.customer_phone || ""}`,
        hint: "заказ",
        href: `/admin/orders/view?id=${o.id}`,
        testid: "palette-result-order",
      });
    }
  }
  if (results !== null && results.categories.length > 0) {
    for (const c of results.categories) {
      flat.push({ key: `c${c.id}`, label: c.name, hint: "категория", href: `/admin/products`, testid: "palette-result-category" });
    }
  }
  if (results !== null && results.users.length > 0) {
    for (const u of results.users) {
      flat.push({ key: `u${u.id}`, label: `${u.email} · ${u.role}`, hint: "пользователь", href: `/admin/users`, testid: "palette-result-user" });
    }
  }

  /* Курсор не выходит за пределы списка (список пересобирается на каждый ввод) */
  const activeIdx = flat.length === 0 ? -1 : Math.min(cursor, flat.length - 1);

  /* Активная строка видна: подскролл к подсвеченной кнопке */
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector('[data-palette-active="true"]');
    el?.scrollIntoView({ block: "nearest" });
  }, [cursor, open, results, q]);

  function go(href: string) {
    setOpen(false);
    setQ("");
    setResults(null);
    setCursor(0);
    router.push(href);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    /* Escape — ЗАКРЫТЬ палитру. Важно: preventDefault обязателен, иначе
     * нативное поведение <input type="search"> в Chrome очистит поле и
     * вызовет onChange → setOpen(true), и палитра тут же переоткроется
     * (поймано e2e: Esc не закрывал палитру с результатами поиска). */
    if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (flat.length > 0) setCursor((c) => Math.min(c + 1, flat.length - 1));
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setCursor((c) => Math.max(c - 1, 0));
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (activeIdx >= 0 && flat[activeIdx]) go(flat[activeIdx].href);
      return;
    }
  }

  const showDrop =
    open && (searchMode || (!searchMode && flat.length > 0));

  return (
    <div ref={boxRef} className="relative hidden sm:block md:w-56 lg:w-72" data-testid="global-search">
      <input
        ref={inputRef}
        type="search"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
          setCursor(0);
        }}
        onKeyDown={onKeyDown}
        placeholder="Поиск или команда: Ctrl+K / «/»"
        className="w-full rounded-full border border-[var(--color-border)] bg-[var(--color-bg-soft)] px-4 py-1.5 text-xs focus:border-[var(--color-primary)] focus:outline-none"
        aria-label="Поиск или палитра команд"
        role="combobox"
        aria-expanded={showDrop}
        aria-controls="palette-list"
        data-testid="palette-input"
      />
      {showDrop && (
        <div
          className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-2 shadow-xl"
          data-testid="palette-list"
          id="palette-list"
          role="listbox"
          ref={listRef}
        >
          {loading && <p className="px-2 py-1.5 text-xs text-[var(--color-muted)]">Ищем…</p>}
          {!loading && flat.length === 0 && (
            <p className="px-2 py-1.5 text-xs text-[var(--color-muted)]" data-testid="search-empty">
              Ничего не найдено
            </p>
          )}
          {flat.map((item, idx) => (
            <button
              key={item.key}
              type="button"
              data-testid={item.testid}
              data-palette-active={idx === activeIdx ? "true" : undefined}
              onMouseMove={() => setCursor(idx)}
              onClick={() => go(item.href)}
              className={`flex w-full items-baseline justify-between gap-2 truncate rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                idx === activeIdx ? "bg-[var(--color-bg-soft)]" : ""
              }`}
            >
              <span className="truncate">{item.label}</span>
              {item.hint && (
                <span className="shrink-0 text-[10px] uppercase tracking-wide text-[var(--color-muted)]">{item.hint}</span>
              )}
            </button>
          ))}
          <p
            className="mt-1 border-t border-[var(--color-border)] px-2 pt-1.5 text-[10px] leading-4 text-[var(--color-muted)]"
            data-testid="palette-footer"
          >
            ↑↓ — по списку, Enter — открыть, Esc — закрыть · «#1024»/«заказ 1024» — карточка заказа, «товар 57» — редактор · в списках j/k и Enter
          </p>
        </div>
      )}
    </div>
  );
}
