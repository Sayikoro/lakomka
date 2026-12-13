"use client";

/* Глобальный поиск по админке (Task 163 п.41): одно поле в шапке —
 * товары, заказы, пользователи, категории. Результаты сгруппированы,
 * клик ведёт в нужный раздел. Фокус по Ctrl/Cmd+K. Поиск стартует
 * с 2 символов, debounce 300 мс, Esc — закрыть. */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface SearchResults {
  products: { id: number; name: string; sku: string | null; slug: string; price_kopecks: number; type: string; is_published: number }[];
  orders: { id: number; order_number: string; customer_name: string; customer_phone: string; status: string; total_kopecks: number }[];
  users: { id: number; email: string; name: string | null; role: string }[];
  categories: { id: number; slug: string; name: string; is_hidden: number }[];
}

const EMPTY: SearchResults = { products: [], orders: [], users: [], categories: [] };

export function GlobalSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [results, setResults] = useState<SearchResults | null>(null);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  /* Ctrl/Cmd+K — фокус на поиск */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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

  const total =
    (results?.products.length ?? 0) + (results?.orders.length ?? 0) + (results?.users.length ?? 0) + (results?.categories.length ?? 0);

  function go(href: string) {
    setOpen(false);
    setQ("");
    setResults(null);
    router.push(href);
  }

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
        }}
        placeholder="Поиск: товар, заказ, клиент… (Ctrl+K)"
        className="w-full rounded-full border border-[var(--color-border)] bg-[var(--color-bg-soft)] px-4 py-1.5 text-xs focus:border-[var(--color-primary)] focus:outline-none"
      />
      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-80 overflow-y-auto rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-2 shadow-xl">
          {loading && <p className="px-2 py-1.5 text-xs text-[var(--color-muted)]">Ищем…</p>}
          {!loading && total === 0 && (
            <p className="px-2 py-1.5 text-xs text-[var(--color-muted)]" data-testid="search-empty">
              Ничего не найдено
            </p>
          )}
          {results !== null && results.products.length > 0 && (
            <div className="mb-1">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--color-muted)]">Товары</p>
              {results.products.map((p) => (
                <button
                  key={`p${p.id}`}
                  type="button"
                  onClick={() => go(`/admin/products/edit?id=${p.id}`)}
                  className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--color-bg-soft)]"
                >
                  {p.name}
                  {p.sku && <span className="ml-1 text-[10px] text-[var(--color-muted)]">· {p.sku}</span>}
                </button>
              ))}
            </div>
          )}
          {results !== null && results.orders.length > 0 && (
            <div className="mb-1">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--color-muted)]">Заказы</p>
              {results.orders.map((o) => (
                <button
                  key={`o${o.id}`}
                  type="button"
                  onClick={() => go(`/admin/orders/view?id=${o.id}`)}
                  className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--color-bg-soft)]"
                >
                  {o.order_number} · {o.customer_name || ""} · {o.customer_phone || ""}
                </button>
              ))}
            </div>
          )}
          {results !== null && results.categories.length > 0 && (
            <div className="mb-1">
              <p className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--color-muted)]">Категории</p>
              {results.categories.map((c) => (
                <button
                  key={`c${c.id}`}
                  type="button"
                  onClick={() => go(`/admin/products`)}
                  className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--color-bg-soft)]"
                >
                  {c.name}
                </button>
              ))}
            </div>
          )}
          {results !== null && results.users.length > 0 && (
            <div>
              <p className="px-2 py-1 text-[10px] font-semibold uppercase text-[var(--color-muted)]">Пользователи</p>
              {results.users.map((u) => (
                <button
                  key={`u${u.id}`}
                  type="button"
                  onClick={() => go(`/admin/users`)}
                  className="block w-full truncate rounded-lg px-2 py-1.5 text-left text-xs hover:bg-[var(--color-bg-soft)]"
                >
                  {u.email} · {u.role}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
