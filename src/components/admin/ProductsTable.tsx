"use client";

/* Список товаров админки с фильтрами как в клиентском каталоге (Task 90):
 * плитки категорий с иконками, двойные ползунки цены и веса (общий
 * DualSlider из ui/DualSlider), сортировка «название/цена» и сброс.
 * Админ-специфичные фильтры: поиск по названию/SKU и статусный select.
 *
 * Task 121: ВСЕ ФИЛЬТРЫ СЕРВЕРНЫЕ — список приходит страницами
 * (page/per_page, поиск и диапазоны считаются в SQL), в ответе — total,
 * pages и фасеты (границы цены, ступени веса, категории набора).
 * Сотни товаров больше не грузятся целиком: LIMIT 500 легаси-режима
 * остался для остальных вкладок (рецепты, состав, корзина).
 *
 * Task 97-106 добавили:
 *  - дублирование товара в один клик (черновик с теми же картинками);
 *  - массовые операции: чекбоксы → статус/категория/цена ±%/удаление;
 *  - мягкое удаление с «Отменить» вместо подтверждающих окон
 *    (удалённое живёт в «Корзине», восстановление в один клик);
 *  - метки медиа в строке: «нет фото» и «видео: N».
 *
 * Task 158: быстрое отключение подарка одним кликом — кнопка «скрыть»
 * гасит show_in_catalog и is_published (витрина требует оба =1),
 * «в каталог» возвращает оба; у скрытого товара метка «скрыт».
 *
 * Task 160: плитки категорий — весь справочник (включая пустые, например
 * «Тубы»: раньше категория без товаров исчезала из фильтра и её нельзя
 * было ни выбрать, ни наполнить); новая плитка «Без категории» — товары
 * с пустым category_id, на сервер уходит category=none. */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { DualSlider, SORT_OPTIONS, priceLabel, weightLabel } from "@/components/ui/DualSlider";
import type { SortKey } from "@/components/ui/DualSlider";
import { SmartImg } from "@/components/ui/SmartImg";
import { parseStamp } from "@/lib/stamps";
import { useConfirm } from "@/components/admin/Feedback";
import { mockCategories } from "@/lib/mock-data";
import type { AdminProduct } from "@/app/admin/products/page";
/* Task 167 (пп. 3, 7, 9, 11, 13, 15): скелетоны, empty-states,
 * настройки колонок/плотности в localStorage */
import { EmptyState, TableSkeleton } from "@/components/admin/TableStates";
import { useTablePrefs } from "@/components/admin/useTablePrefs";
/* Task 177: контролы — адаптеры стеклянной темы; Task 178: группы кнопок */
import { AButton, ACheckbox, AInput, ASelect, AButtonGroup, AButtonGroupSeparator } from "./glass-kit";
import { useAdminUi } from "./AdminUiTheme";
/* Task 178: стеклянные группы и выпадающее меню — по докам библиотеки
 * (docs/button-group, docs/dropdown-menu); в «Классике» не используются */
import { GlassButtonGroup, GlassButtonGroupItem } from "@/components/liquid-glass/glass-button-group";
import { GlassDropdownMenu, GlassDropdownMenuTrigger, GlassDropdownMenuContent, GlassDropdownMenuItem } from "@/components/liquid-glass/glass-dropdown-menu";

interface AdminCategory {
  id: number;
  slug: string;
  name: string;
  is_hidden?: number;      // Task 161: 1 = скрыта с витрины
  products_count?: number; // Task 161: активных товаров (бейдж в SEO-панели)
}

interface Props {
  initialProducts: AdminProduct[];
  /** Перезагрузить список с сервера (после bulk/дублирования/восстановления) */
  reload?: () => void | Promise<void>;
}

type Filter = "all" | "catalog" | "hidden" | "drafts" | "no_photo" | "no_price" | "bundles" | "simple" | "recipe" | "deleted" | "low_stock";

const TYPE_LABEL: Record<string, string> = {
  simple: "Товар",
  bundle: "Набор",
  recipe: "Часть набора",
};

const TYPE_BADGE: Record<string, string> = {
  simple: "bg-blue-100 text-blue-800",
  bundle: "bg-amber-100 text-amber-800",
  recipe: "bg-pink-100 text-pink-800",
};

/** Фолбэк-миниатюры для категорий без товаров — как в клиентском каталоге */
const CATEGORY_ICONS: Record<string, string> = Object.fromEntries(
  mockCategories.map((c) => [c.slug, c.imageUrl])
);

/** Окно номеров страниц для пагинации: 1 … (текущая ±2) … последняя */
function pageNumbers(current: number, total: number): number[] {
  const out = new Set<number>([1, total]);
  for (let n = current - 2; n <= current + 2; n++) {
    if (n >= 1 && n <= total) out.add(n);
  }
  return [...out].sort((a, b) => a - b);
}

/* Task 167 (п.9): скрываемые колонки — «Название» и чекбокс всегда на месте.
 * Список синхронизирован с рендером thead/tbody ниже. */
const HIDEABLE_COLUMNS: { key: string; label: string }[] = [
  { key: "type", label: "Тип" },
  { key: "price", label: "Цена" },
  { key: "stock", label: "Остаток" },
  { key: "catalog", label: "В кат." },
  { key: "published", label: "Опубл." },
  { key: "actions", label: "Действия" },
];

export function ProductsTable({ initialProducts, reload }: Props) {
  /* Task 163 (п.45): контекстные подтверждения (тосты/диалоги Task 152) */
  const { confirm } = useConfirm();
  /* Task 178: оформление («стекло»/«классика») — для высот ряда и ветки тулбара */
  const { uiTheme } = useAdminUi();
  /* Task 121: данные — С СЕРВЕРА страницами. initialProducts (легаси-
   * ответ родителя) используется только для первой отрисовки, пока не
   * отработал собственный запрос (ownDataRef). */
  const [products, setProducts] = useState(initialProducts);
  const ownDataRef = useRef(false);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState(""); // применённый поиск (после дебаунса)
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  /* Task 152: плитка-тревога ведёт на /admin/products?filter=low_stock —
   * начальный фильтр читаем из URL ПОСЛЕ гидрации (в useEffect, чтобы не
   * расходиться с prerender). */
  const filterFromUrlRef = useRef(false);
  useEffect(() => {
    if (filterFromUrlRef.current) return;
    filterFromUrlRef.current = true;
    const f = new URLSearchParams(window.location.search).get("filter");
    /* Task 163: чек-лист здоровья ведёт на /admin/products?filter=… —
       принимаем любой валидный фильтр, не только low_stock */
    const valid: Filter[] = ["all", "catalog", "hidden", "drafts", "no_photo", "no_price", "simple", "bundles", "recipe", "low_stock", "deleted"];
    if (f && (valid as string[]).includes(f)) {
      /* Миктотаск: синхронный setState в эффекте — react-hooks/set-state-in-effect. */
      void Promise.resolve().then(() => {
        setFilter(f as Filter);
        setPage(1);
      });
    }
  }, []);
  /* Task 130: 20 товаров на страницу (просил владелец) */
  const [perPage, setPerPage] = useState(20);
  const [total, setTotal] = useState<number | null>(null);
  const [pages, setPages] = useState(1);
  const [fetching, setFetching] = useState(false);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  /* ── Task 97-106: выбор, bulk, дублирование, undo-удаление ── */
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [duplicatingId, setDuplicatingId] = useState<number | null>(null);
  const [bulkPricePercent, setBulkPricePercent] = useState("");
  const [bulkCategoryId, setBulkCategoryId] = useState("");
  /* Тост «удалено — отменить»: мягкое удаление без подтверждающих окон */
  const [undo, setUndo] = useState<{ ids: number[]; label: string; timer: number } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  /* ── Task 167 (пп. 9, 15): настройки таблицы в localStorage ── */
  const tablePrefs = useTablePrefs("products");
  const [colsOpen, setColsOpen] = useState(false);
  const colsWrapRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!colsOpen) return;
    const onDoc = (e: MouseEvent) => {
      if (colsWrapRef.current && !colsWrapRef.current.contains(e.target as Node)) {
        setColsOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setColsOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [colsOpen]);
  const hiddenCols = useMemo(() => new Set(tablePrefs.hidden), [tablePrefs.hidden]);
  const compact = tablePrefs.density === "compact";
  /* один класс отступов для всех ячеек — иначе колонки «пляшут» между строками */
  const cellCls = compact ? "px-2.5 py-1.5" : "px-3 py-3";

  /* Task 167 (п.11): Shift-клик по чекбоксу выделяет ДИАПАЗОН строк
   * от последнего отмеченного до текущего (стандарт почт и таблиц).
   * Shift ловим в onMouseDown: React отдаёт onChange чекбокса из
   * ТОГО ЖЕ click-диспетча, что и onClick (порядок плагинов не гарантирован),
   * а у change-события shiftKey и вовсе нет (поймано e2e и мини-тестом). */
  const lastCheckedIdRef = useRef<number | null>(null);
  const shiftDownRef = useRef(false);
  const onRowCheckbox = (p: AdminProduct, checked: boolean, shift: boolean) => {
    /* Якорь диапазона фиксируем ДО setSelected: updater React выполняет
     * ОТЛОЖЕННО (на рендере), а присваивание lastCheckedIdRef.current = p.id
     * ниже — синхронно, поэтому чтение ref ВНУТРИ updater'а давало уже
     * НОВОЕ значение (диапазон схлопывался в одну строку — поймано
     * диагностикой e2e: a===b===indexOf(p.id)). */
    const anchor = lastCheckedIdRef.current;
    setSelected((prev) => {
      const next = new Set(prev);
      if (shift && anchor !== null) {
        const ids = products.map((x) => x.id);
        const a = ids.indexOf(anchor);
        const b = ids.indexOf(p.id);
        if (a !== -1 && b !== -1) {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) next.add(ids[i]);
          return next;
        }
      }
      if (checked) next.add(p.id);
      else next.delete(p.id);
      return next;
    });
    lastCheckedIdRef.current = p.id;
  };

  /* Task 167 (п.3): скелетон вместо пустой таблицы, пока идёт первый
   * собственный запрос (легаси-данные родителя не показываем — они
   * обманчиво полные, а фильтры уже серверные). */
  const [firstLoaded, setFirstLoaded] = useState(false);

  /* ── Фильтры каталога (Task 90) ── */
  const [categories, setCategories] = useState<AdminCategory[] | null>(null);
  const [category, setCategory] = useState<string>("all"); // slug | "all" | "none" (Task 160)
  const [sort, setSort] = useState<SortKey>("default");
  // Ползунки: пока пользователь их не трогал — следуют за границами данных
  // («прикоснулся» = touched, сброс = touched=false)
  const [priceRange, setPriceRange] = useState<[number, number]>([0, 0]);
  const [priceTouched, setPriceTouched] = useState(false);
  const [weightIdx, setWeightIdx] = useState<[number, number]>([0, 0]);
  const [weightTouched, setWeightTouched] = useState(false);

  /* Фасеты с сервера (Task 121): границы цены, ступени веса, категории
     набора и иконки плиток — считаются по ВСЕМУ набору, не по странице */
  const [facets, setFacets] = useState<{
    priceMin: number;
    priceMax: number;
    weightSteps: number[];
    categoriesPresent: number[];
    categoryThumbs: { id: number; url: string }[];
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    /* Task 161: ПОЛНЫЙ справочник — из админ-эндпоинта (публичный
     * /api/categories отныне не отдаёт скрытые категории, а админке
     * они нужны: фильтр по скрытой категории и её возврат). */
    fetch(`${apiUrl}/admin/categories`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (!cancelled) setCategories((json?.data as AdminCategory[]) ?? []);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [apiUrl]);

  /* router.refresh() приносит новые props — синхронизируем state, только
   * пока таблица ещё не перешла на собственные серверные данные.
   * set в микротаске — react-hooks/set-state-in-effect запрещает синхрон. */
  useEffect(() => {
    if (ownDataRef.current) return;
    Promise.resolve().then(() => {
      if (!ownDataRef.current) setProducts(initialProducts);
    });
  }, [initialProducts]);

  const showUndoToast = (ids: number[], label: string) => {
    if (undoTimerRef.current) window.clearTimeout(undoTimerRef.current);
    const timer = window.setTimeout(() => setUndo(null), 10000);
    undoTimerRef.current = timer;
    setUndo({ ids, label, timer });
  };

  /* ── Серверная пагинация (Task 121) ──
   * Границы цены/ступени веса приходят фасетами; ползунки шлют свои
   * значения в SQL. Дебаунс 250 мс: перетаскивание ползунка и набор
   * поиска дают ОДИН запрос после паузы. refreshTick — ручной «перечитать
   * текущую страницу» после bulk/дублирования/восстановления. */
  const fetchToken = useRef(0);
  const [refreshTick, setRefreshTick] = useState(0);
  const reloadSelf = useCallback(() => {
    setRefreshTick((t) => t + 1);
    void reload?.(); // родитель перечитает легаси-список (счётчик в шапке)
  }, [reload]);

  const priceBounds = useMemo(() => {
    const rawMin = facets?.priceMin ?? 0;
    const rawMax = facets?.priceMax ?? 0;
    if (rawMax <= 0) return { min: 0, max: 0 };
    const min = Math.floor(rawMin / 10000) * 10000;
    return {
      min,
      max: Math.max(Math.ceil(rawMax / 10000) * 10000, min + 10000),
    };
  }, [facets]);
  const weightSteps = useMemo(() => facets?.weightSteps ?? [], [facets]);

  // Эффективные границы ползунков: до первого касания — весь span данных
  const effWeight = useMemo<[number, number]>(
    () => (weightTouched ? weightIdx : [0, Math.max(weightSteps.length - 1, 0)]),
    [weightTouched, weightIdx, weightSteps.length]
  );
  const effPrice = useMemo<[number, number]>(
    () => (priceTouched ? priceRange : [priceBounds.min, priceBounds.max]),
    [priceTouched, priceRange, priceBounds.min, priceBounds.max]
  );
  const weightActive =
    weightTouched && weightSteps.length > 1 &&
    (effWeight[0] > 0 || effWeight[1] < weightSteps.length - 1);
  const priceActive =
    priceTouched && priceBounds.max > 0 &&
    (effPrice[0] > priceBounds.min || effPrice[1] < priceBounds.max);

  /* Task 130: примитивы для deps эффекта загрузки (см. комментарий там) */
  const priceLo = effPrice[0];
  const priceHi = effPrice[1];
  const weightLo = weightSteps[effWeight[0]] ?? 0;
  const weightHi = weightSteps[effWeight[1]] ?? 0;

  /* Task 160: плитки — ВСЕ категории справочника (как в каталоге, Task 159).
     Раньше фильтр показывал только категории, реально представленные в
     наборе (фасет categoriesPresent), — пустая категория («Тубы» без
     товаров) исчезала из панели, и фильтр по ней был невозможен. */
  const categoryOptions = useMemo(() => categories ?? [], [categories]);

  // Иконки плиток: первая картинка товара категории (фасет с сервера),
  // без товаров — фолбэк из мока, ровно как в каталоге
  const iconBySlug = useMemo(() => {
    const byId = new Map<number, string>();
    for (const t of facets?.categoryThumbs ?? []) byId.set(t.id, t.url);
    const map = new Map<string, string>();
    for (const c of categories ?? []) {
      const icon = byId.get(c.id);
      map.set(c.slug, icon ?? CATEGORY_ICONS[c.slug] ?? mockCategories[0].imageUrl);
    }
    return map;
  }, [facets, categories]);

  useEffect(() => {
    const t = window.setTimeout(async () => {
      const token = ++fetchToken.current;
      setFetching(true);
      try {
        const qp = new URLSearchParams({
          page: String(page),
          per_page: String(perPage),
          filter,
        });
        if (search.trim() !== "") qp.set("q", search.trim());
        const cat = (categories ?? []).find((c) => c.slug === category);
        if (cat) qp.set("category", String(cat.id));
        else if (category === "none") qp.set("category", "none"); // Task 160: без категории
        if (sort !== "default") {
          const sortMap: Record<string, string> = {
            "name-asc": "name_asc",
            "name-desc": "name_desc",
            "price-asc": "price_asc",
            "price-desc": "price_desc",
          };
          const s = sortMap[sort];
          if (s) qp.set("sort", s);
        }
        if (priceActive) {
          qp.set("price_min", String(effPrice[0]));
          qp.set("price_max", String(effPrice[1]));
        }
        if (weightActive) {
          qp.set("weight_min", String(weightSteps[effWeight[0]] ?? 0));
          qp.set("weight_max", String(weightSteps[effWeight[1]] ?? 0));
        }
        const res = await fetch(`${apiUrl}/admin/products?${qp.toString()}`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (token !== fetchToken.current) return; // устарел — есть свежее
        if (!res.ok) {
          setError(json.error ?? `Ошибка ${res.status}`);
          setProducts([]);
          return;
        }
        ownDataRef.current = true;
        setProducts((json.data as AdminProduct[]) ?? []);
        setTotal(typeof json.total === "number" ? json.total : null);
        setPages(typeof json.pages === "number" && json.pages > 0 ? json.pages : 1);
        setFacets({
          priceMin: typeof json.price_min === "number" ? json.price_min : 0,
          priceMax: typeof json.price_max === "number" ? json.price_max : 0,
          weightSteps: Array.isArray(json.weight_steps)
            ? (json.weight_steps as number[])
            : [],
          categoriesPresent: Array.isArray(json.categories_present)
            ? (json.categories_present as number[])
            : [],
          categoryThumbs: Array.isArray(json.category_thumbs)
            ? (json.category_thumbs as { id: number; url: string }[])
            : [],
        });
      } catch (e) {
        if (token === fetchToken.current) {
          setError(e instanceof Error ? e.message : "Ошибка сети");
        }
      } finally {
        if (token === fetchToken.current) {
          setFetching(false);
          setFirstLoaded(true);
        }
      }
    }, 250);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    apiUrl, page, perPage, search, filter, category, sort, refreshTick,
    priceTouched, priceRange, weightTouched, weightIdx, categories,
    /* Task 130: FIX «бесконечно обновляется пагинация». Раньше в deps был
     * сам объект facets, а эффект его же и перезаписывал (setFacets —
     * новый объект каждый раз) → fetch → effect → fetch… бесконечный цикл
     * перезапросов. Оставляем только ПРИМИТИВЫ, производные от facets:
     * их значения между ответами совпадают — цикл не возобновляется. */
    priceActive, priceLo, priceHi, weightActive, weightLo, weightHi,
  ]);

  /* Task 130: обновить список, когда товары изменили вне таблицы
   * (импорт ZIP в ProductsImportExport шлёт событие) — «пагинация
   * обновляется, когда добавлен новый товар» */
  useEffect(() => {
    const onChange = () => reloadSelf();
    window.addEventListener("lakomka-products-changed", onChange);
    return () => window.removeEventListener("lakomka-products-changed", onChange);
  }, [reloadSelf]);

  /** Восстановить из корзины (Task 100) и перечитать текущую страницу */
  const restoreProducts = async (ids: number[]) => {
    try {
      await Promise.all(
        ids.map((id) =>
          fetch(`${apiUrl}/admin/products/${id}/restore`, {
            method: "POST",
            credentials: "include",
          })
        )
      );
      setUndo(null);
      setSelected(new Set());
      reloadSelf(); // сервер вернёт страницу уже без/с восстановленными
    } catch {
      setError("Не удалось восстановить");
    }
  };

  const hasFilters =
    category !== "all" ||
    searchInput.trim() !== "" ||
    search.trim() !== "" ||
    filter !== "all" ||
    weightActive ||
    priceActive;

  /* Task 167 (п.9): сколько колонок реально отрисовано — для colSpan
   * пустого состояния (название + чекбокс + неотключённые). */
  const visibleColCount =
    1 +
    HIDEABLE_COLUMNS.filter((c) => !hiddenCols.has(c.key)).length +
    (filter !== "deleted" ? 1 : 0);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setFilter("all");
    setCategory("all");
    setSort("default");
    setPriceTouched(false);
    setWeightTouched(false);
    setPage(1);
  };

  /* Поиск с дебаунсом (Task 121): печатаем — запрос уходит через 400 мс
   * после паузы; смена поиска сбрасывает на первую страницу */
  useEffect(() => {
    const t = window.setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 400);
    return () => window.clearTimeout(t);
  }, [searchInput]);

  /* Task 157: ПОЧИНКА inline-правки цены/остатка — она не работала с появления:
     onChange уже записывал ввод в state, а onBlur сравнивал ввод с ЭТИМ ЖЕ
     обновлённым state → значения всегда совпадали и PATCH никогда не уходил.
     Теперь при фокусе фиксируем исходное значение и сравниваем с ним. */
  const editBase = useRef<Record<number, { price: number; stock: number }>>({});

  async function patch(id: number, payload: Record<string, unknown>) {
    setSavingId(id);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/products/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось сохранить");
        return;
      }
      setProducts((list) =>
        list.map((p) => (p.id === id ? { ...p, ...json.data, thumb: json.data?.thumb ?? p.thumb } : p))
      );
    } catch {
      setError("Ошибка сети");
    } finally {
      setSavingId(null);
    }
  }

  async function destroy(id: number, name: string) {
    /* Task 100: мягкое удаление без подтверждающего окна — товар падает
       в «Корзину», 10 секунд можно «Отменить» прямо в тосте. */
    setDeletingId(id);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/products/${id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось удалить");
        return;
      }
      setProducts((list) => list.filter((p) => p.id !== id));
      setTotal((t) => (t === null ? null : Math.max(0, t - 1)));
      showUndoToast([id], `«${name}» перемещён в корзину`);
    } catch {
      setError("Ошибка сети");
    } finally {
      setDeletingId(null);
    }
  }

  /* ── Task 98: дублирование товара ── */
  async function duplicate(p: AdminProduct) {
    setDuplicatingId(p.id);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/products/${p.id}/duplicate`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось дублировать");
        return;
      }
      reloadSelf();
    } catch {
      setError("Ошибка сети");
    } finally {
      setDuplicatingId(null);
    }
  }

  /* ── Task 99: массовые операции ── */
  async function bulkAction(action: "status" | "category" | "price_percent" | "delete", value: unknown) {
    if (selected.size === 0) return;
    setBulkBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/products/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ids: [...selected], action, value }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Массовая операция не удалась");
        return;
      }
      const d = json.data as { updated: number; skipped: number; skipped_names?: string[] };
      if (action === "delete") {
        const deletedIds = [...selected];
        setProducts((list) => list.filter((p) => !selected.has(p.id)));
        setTotal((t) => (t === null ? null : Math.max(0, t - deletedIds.length)));
        setSelected(new Set());
        showUndoToast(
          deletedIds,
          `Удалено: ${d.updated}` + (d.skipped ? ` · пропущены: ${d.skipped}` : "")
        );
      } else {
        setSelected(new Set());
        reloadSelf();
      }
    } catch {
      setError("Ошибка сети");
    } finally {
      setBulkBusy(false);
    }
  }

  /* ── Task 131: PDF по выбранным подаркам (название + картинка + цена) ── */
  async function exportProductsPdf() {
    if (selected.size === 0 || pdfBusy) return;
    setPdfBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/products/pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ids: [...selected] }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}) as { error?: string });
        throw new Error(d.error ?? `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const d = new Date();
      const pad = (n: number) => String(n).padStart(2, "0");
      a.download = `lakomka-podarki-${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось сформировать PDF");
    } finally {
      setPdfBusy(false);
    }
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <AInput
          type="search"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          placeholder="Поиск по названию или SKU"
          className="w-full max-w-sm"
        />
        <ASelect
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as Filter);
            setSelected(new Set());
            setPage(1);
          }}
        >
          <option value="all">Все</option>
          <option value="catalog">В каталоге</option>
          <option value="hidden">Скрытые</option>
          <option value="drafts">Черновики</option>
          <option value="no_photo">Без фото</option>
          <option value="no_price">Без цены</option>
          <option value="simple">Только товары</option>
          <option value="bundles">Только наборы</option>
          <option value="recipe">Только конфеты</option>
          <option value="low_stock">Заканчиваются</option>
          <option value="deleted">Корзина</option>
        </ASelect>
        <span className="text-sm text-[var(--color-muted)]">
          Найдено: {total ?? products.length}
          {fetching && <span className="ml-2 animate-pulse">обновляем…</span>}
        </span>
        <label className="ml-auto flex items-center gap-2 text-sm text-[var(--color-muted)]">
          <span className="hidden sm:inline">Сортировка</span>
          <ASelect
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as SortKey);
              setPage(1);
            }}
            aria-label="Сортировка"
            className="cursor-pointer"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </ASelect>
        </label>
        {/* Task 167 (п.15): плотность строк; Task 167 (п.9): видимость колонок.
         * Task 178: в «Стекле» оба действия — одна группа кнопок в одном теле
         * стекла (docs/button-group), «Колонки» — выпадающее меню, swelling из
         * тела группы (docs/dropdown-menu, триггер asChild на пункте группы).
         * Пункты меню — стеклянные чекбоксы (Glass on the controls), меню не
         * закрывается по клику: колонки переключают по одной. В «Классике» —
         * прежние две кнопки и прежняя панель. */}
        {uiTheme === "glass" ? (
          <GlassDropdownMenu>
            <GlassButtonGroup size="sm" aria-label="Вид таблицы">
              <GlassButtonGroupItem
                data-testid="density-toggle"
                title={compact ? "Переключить на обычную плотность строк" : "Компактные строки — больше строк на экране"}
                aria-pressed={compact}
                onClick={() => tablePrefs.setDensity(compact ? "comfortable" : "compact")}
              >
                {compact ? (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <line x1="4" y1="7" x2="20" y2="7" />
                    <line x1="4" y1="12" x2="20" y2="12" />
                    <line x1="4" y1="17" x2="20" y2="17" />
                  </svg>
                ) : (
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <line x1="4" y1="6" x2="20" y2="6" />
                    <line x1="4" y1="12" x2="20" y2="12" />
                    <line x1="4" y1="18" x2="20" y2="18" />
                  </svg>
                )}
                <span className="sr-only">Плотность строк</span>
              </GlassButtonGroupItem>
              <GlassDropdownMenuTrigger asChild>
                <GlassButtonGroupItem data-testid="cols-toggle">
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <rect x="3" y="3" width="18" height="18" rx="2" />
                    <line x1="9.5" y1="3" x2="9.5" y2="21" />
                  </svg>
                  Колонки
                </GlassButtonGroupItem>
              </GlassDropdownMenuTrigger>
            </GlassButtonGroup>
            <GlassDropdownMenuContent align="end" data-testid="cols-menu" className="w-56">
              {HIDEABLE_COLUMNS.map((c) => (
                <label
                  key={c.key}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
                >
                  <ACheckbox
                    checked={!hiddenCols.has(c.key)}
                    onChange={() => tablePrefs.toggleColumn(c.key)}
                  />
                  {c.label}
                </label>
              ))}
              {/* Task 178: сброс — настоящий пункт меню (docs/dropdown-menu:
                  пункт-действие закрывает меню после выбора; раньше меню
                  оставалось открытым и его dismiss-слой съедал первый клик
                  по таблице — поймано e2e 167) */}
              <GlassDropdownMenuItem
                data-testid="cols-reset"
                onSelect={() => tablePrefs.showAllColumns()}
                className="h-9 rounded-xl border-t border-[var(--color-border)] px-2.5 text-xs font-normal text-[var(--color-muted)] hover:text-[var(--color-primary)]"
              >
                Показать все колонки
              </GlassDropdownMenuItem>
            </GlassDropdownMenuContent>
          </GlassDropdownMenu>
        ) : (
          <>
            <AButton
              type="button"
              data-testid="density-toggle"
              onClick={() => tablePrefs.setDensity(compact ? "comfortable" : "compact")}
              title={compact ? "Переключить на обычную плотность строк" : "Компактные строки — больше строк на экране"}
              aria-pressed={compact}
              variant="secondary"
              size="sm"
            >
              {compact ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <line x1="4" y1="7" x2="20" y2="7" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="17" x2="20" y2="17" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <line x1="4" y1="6" x2="20" y2="6" />
                  <line x1="4" y1="12" x2="20" y2="12" />
                  <line x1="4" y1="18" x2="20" y2="18" />
                </svg>
              )}
              <span className="sr-only">Плотность строк</span>
            </AButton>
            <div ref={colsWrapRef} className="relative">
              <AButton
                type="button"
                data-testid="cols-toggle"
                onClick={() => setColsOpen((o) => !o)}
                aria-expanded={colsOpen}
                variant="secondary"
                size="sm"
                className="flex items-center gap-1.5"
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="9.5" y1="3" x2="9.5" y2="21" />
                </svg>
                Колонки
              </AButton>
              {colsOpen && (
                <div
                  data-testid="cols-menu"
                  /* z-[60]: панель фильтров может переносить кнопку «Колонки» на
                   * вторую строку у левого края — меню открывается влево и без
                   * высокого z залезает ПОД сайдбар (z-50), где его нельзя
                   * прочитать и кликнуть (поймано e2e 167). */
                  className="absolute right-0 top-full z-[60] mt-1 w-56 rounded-xl border border-[var(--color-border)] bg-[var(--color-card)] p-2 shadow-lg"
                >
                  {HIDEABLE_COLUMNS.map((c) => (
                    <label
                      key={c.key}
                      className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
                    >
                      <ACheckbox
                        checked={!hiddenCols.has(c.key)}
                        onChange={() => tablePrefs.toggleColumn(c.key)}
                        className="accent-[var(--color-primary)]"
                      />
                      {c.label}
                    </label>
                  ))}
                  <button
                    type="button"
                    data-testid="cols-reset"
                    onClick={tablePrefs.showAllColumns}
                    className="mt-1 w-full border-t border-[var(--color-border)] px-2 pt-2 text-xs text-[var(--color-muted)] hover:text-[var(--color-primary)]"
                  >
                    Показать все колонки
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>

      {/* ── Панель фильтров каталога: плитки категорий + ползунки цены/веса ── */}
      {(categoryOptions.length > 0 || priceBounds.max > 0 || weightSteps.length > 1) && (
        <div className="mb-4 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
          {categoryOptions.length > 0 && (
            <div>
              <div className="mb-2 text-sm font-medium text-[var(--color-heading)]">Категория</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-[repeat(auto-fill,minmax(120px,1fr))]">
                <button
                  onClick={() => {
                    setCategory("all");
                    setPage(1);
                  }}
                  aria-pressed={category === "all"}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-2.5 text-center text-[12px] font-medium leading-tight transition-colors ${
                    category === "all"
                      ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                      : "border-[var(--color-border)] bg-[var(--color-bg-soft)] text-[var(--color-heading)] hover:border-[var(--color-primary)]"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="h-7 w-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
                    <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
                    <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
                    <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
                    <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
                  </svg>
                  Все
                </button>
                {/* Task 160: товары с пустым category_id — одним кликом */}
                <button
                  data-testid="cat-none-tile"
                  onClick={() => {
                    setCategory("none");
                    setPage(1);
                  }}
                  aria-pressed={category === "none"}
                  className={`flex flex-col items-center justify-center gap-1.5 rounded-2xl border p-2.5 text-center text-[12px] font-medium leading-tight transition-colors ${
                    category === "none"
                      ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                      : "border-[var(--color-border)] bg-[var(--color-bg-soft)] text-[var(--color-heading)] hover:border-[var(--color-primary)]"
                  }`}
                >
                  <svg viewBox="0 0 24 24" className="h-9 w-9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeDasharray="3 2.5" aria-hidden>
                    <rect x="4" y="4" width="16" height="16" rx="4" />
                  </svg>
                  Без категории
                </button>
                {categoryOptions.map((c) => (
                  <button
                    key={c.slug}
                    onClick={() => {
                      setCategory(c.slug);
                      setPage(1);
                    }}
                    aria-pressed={category === c.slug}
                    title={(c.is_hidden ?? 0) === 1 ? "Категория скрыта с витрины (тумблер в панели «SEO категорий»)" : undefined}
                    className={`flex flex-col items-center gap-1.5 rounded-2xl border p-2.5 text-center text-[12px] font-medium leading-tight transition-colors ${(c.is_hidden ?? 0) === 1 ? "opacity-60 " : ""}${
                      category === c.slug
                        ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                        : "border-[var(--color-border)] bg-[var(--color-bg-soft)] text-[var(--color-heading)] hover:border-[var(--color-primary)]"
                    }`}
                  >
                    <SmartImg
                      src={iconBySlug.get(c.slug) ?? mockCategories[0].imageUrl}
                      alt=""
                      loading="lazy"
                      wrapperClassName="h-9 w-9 rounded-xl"
                      skeletonClassName="rounded-xl"
                      className="h-9 w-9 rounded-xl object-cover"
                    />
                    {c.name}
                    {(c.is_hidden ?? 0) === 1 && (
                      <span className="text-[10px] font-normal text-[var(--color-muted)]">скрыта</span>
                    )}
                  </button>
                ))}
              </div>
            </div>
          )}

          {(priceBounds.max > 0 || weightSteps.length > 1) && (
            <div className={`grid gap-5 sm:grid-cols-2 ${categoryOptions.length > 0 ? "mt-5" : ""}`}>
              {priceBounds.max > 0 && (
                <div>
                  <div className="mb-2 text-sm font-medium text-[var(--color-heading)]">Цена</div>
                  <DualSlider
                    min={priceBounds.min}
                    max={priceBounds.max}
                    step={10000}
                    value={effPrice}
                    onChange={(v) => {
                      setPriceRange(v);
                      setPriceTouched(true);
                    }}
                    format={priceLabel}
                    ariaLabel="Цена"
                  />
                </div>
              )}
              {weightSteps.length > 1 && (
                <div>
                  <div className="mb-2 text-sm font-medium text-[var(--color-heading)]">Вес</div>
                  <DualSlider
                    min={0}
                    max={weightSteps.length - 1}
                    step={1}
                    value={effWeight}
                    onChange={(v) => {
                      setWeightIdx(v);
                      setWeightTouched(true);
                    }}
                    format={(i) => weightLabel(weightSteps[i] ?? 0)}
                    ariaLabel="Вес"
                  />
                </div>
              )}
            </div>
          )}

          {hasFilters && (
            <AButton
              onClick={resetFilters}
              variant="secondary"
              size="md"
              className="mt-5 w-full"
            >
              Сбросить фильтры
            </AButton>
          )}
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
          {/* Task 167 (п.8): ручной повтор рядом с ошибкой */}
          <button
            onClick={() => {
              setError(null);
              reloadSelf();
            }}
            className="ml-3 text-xs font-medium underline"
          >
            повторить
          </button>
          <button onClick={() => setError(null)} className="ml-3 text-xs underline">закрыть</button>
        </div>
      )}

      {/* ── Панель массовых операций (Task 99) ──
       * Task 178: связанные действия видаимости — одна группа в одном теле
       * стекла (docs/button-group); в «Стекле» весь ряд — lg (48 px, «one
       * height per row» рядом с GlassSelect), в «Классике» размеры прежние. */}
      {filter !== "deleted" && selected.size > 0 && (
        <div
          data-testid="bulk-bar"
          className="mb-3 flex flex-wrap items-center gap-2 rounded-[var(--radius-card)] border border-[var(--color-primary)] bg-[var(--color-card)] p-3 text-sm shadow-sm"
        >
          <span className="font-medium text-[var(--color-heading)]">
            Выбрано: {selected.size}
          </span>
          {/* Task 131: PDF по выбранным подаркам — первая кнопка панели */}
          <AButton
            data-testid="pdf-btn"
            disabled={pdfBusy}
            onClick={exportProductsPdf}
            variant="primary"
            size={uiTheme === "glass" ? "lg" : "sm"}
          >
            {pdfBusy ? "Формируем…" : "Сформировать PDF"}
          </AButton>
          <span className={uiTheme === "glass" ? "hidden" : "mx-1 h-5 w-px bg-[var(--color-border)]"} />
          <AButtonGroup aria-label="Видимость выбранных подарков" size={uiTheme === "glass" ? "lg" : "sm"}>
            <AButton
              disabled={bulkBusy}
              onClick={() => bulkAction("status", { is_published: 1 })}
              variant="secondary"
              size={uiTheme === "glass" ? "lg" : "sm"}
            >
              Опубликовать
            </AButton>
            <AButton
              disabled={bulkBusy}
              onClick={() => bulkAction("status", { is_published: 0 })}
              variant="secondary"
              size={uiTheme === "glass" ? "lg" : "sm"}
            >
              Скрыть
            </AButton>
            <AButtonGroupSeparator />
            <AButton
              disabled={bulkBusy}
              onClick={() => bulkAction("status", { show_in_catalog: 1 })}
              variant="secondary"
              size={uiTheme === "glass" ? "lg" : "sm"}
            >
              В каталог
            </AButton>
            <AButton
              disabled={bulkBusy}
              onClick={() => bulkAction("status", { show_in_catalog: 0 })}
              variant="secondary"
              size={uiTheme === "glass" ? "lg" : "sm"}
            >
              Из каталога
            </AButton>
          </AButtonGroup>
          <span className={uiTheme === "glass" ? "hidden" : "mx-1 h-5 w-px bg-[var(--color-border)]"} />
          <ASelect
            value={bulkCategoryId}
            onChange={(e) => setBulkCategoryId(e.target.value)}
            aria-label="Категория для массовой смены"
          >
            <option value="">Категория…</option>
            {(categories ?? []).map((c) => (
              <option key={c.id} value={String(c.id)}>{c.name}</option>
            ))}
          </ASelect>
          <AButton
            disabled={bulkBusy || bulkCategoryId === ""}
            onClick={() => bulkAction("category", bulkCategoryId)}
            variant="secondary"
            size={uiTheme === "glass" ? "lg" : "sm"}
          >
            Применить категорию
          </AButton>
          <span className={uiTheme === "glass" ? "hidden" : "mx-1 h-5 w-px bg-[var(--color-border)]"} />
          <AInput
            type="number"
            value={bulkPricePercent}
            onChange={(e) => setBulkPricePercent(e.target.value)}
            placeholder="±%"
            aria-label="Процент изменения цены"
            compact={uiTheme !== "glass"}
            tall={uiTheme === "glass"}
            className={uiTheme === "glass" ? "w-24" : "w-20"}
          />
          <AButton
            disabled={bulkBusy || bulkPricePercent === "" || Number(bulkPricePercent) === 0}
            onClick={() => bulkAction("price_percent", Number(bulkPricePercent))}
            variant="secondary"
            size={uiTheme === "glass" ? "lg" : "sm"}
          >
            Изменить цены
          </AButton>
          <span className={uiTheme === "glass" ? "hidden" : "mx-1 h-5 w-px bg-[var(--color-border)]"} />
          <AButton
            disabled={bulkBusy}
            onClick={() => bulkAction("delete", null)}
            variant="danger"
            size={uiTheme === "glass" ? "lg" : "sm"}
          >
            Удалить выбранные
          </AButton>
          <button
            onClick={() => setSelected(new Set())}
            className="ml-auto text-xs text-[var(--color-muted)] underline"
          >
            Снять выделение
          </button>
        </div>
      )}

      {/* ── Скелетон первого запроса (Task 167 п.3) или таблица ── */}
      {!firstLoaded ? (
        <TableSkeleton testId="products-skeleton" rows={8} cols={7} />
      ) : (
      <div className="max-h-[70vh] overflow-auto rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)]">
        <table className="w-full text-sm">
          <thead>
            {/* Task 167 (п.13): sticky-заголовок — при прокрутке длинного списка
                названия колонок остаются видимыми (граница на th, не на tr,
                иначе прилипшая шапка остаётся без разделителя). */}
            <tr className="text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
              {filter !== "deleted" && (
                <th className={`sticky top-0 z-10 w-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-center ${cellCls}`}>
                  <input
                    type="checkbox"
                    aria-label="Выбрать всё"
                    checked={products.length > 0 && products.every((p) => selected.has(p.id))}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelected(new Set(products.map((p) => p.id)));
                      } else {
                        setSelected(new Set());
                      }
                    }}
                    className="accent-[var(--color-primary)]"
                  />
                  {/* Task 177: нативный — адаптер ACheckbox не пробрасывает
                      aria-label, у «выбрать всё» доступное имя обязательно */}
                </th>
              )}
              <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] ${cellCls}`}>Название</th>
              {!hiddenCols.has("type") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] ${cellCls}`}>Тип</th>
              )}
              {!hiddenCols.has("price") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-right ${cellCls}`}>Цена</th>
              )}
              {!hiddenCols.has("stock") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-right ${cellCls}`}>Остаток</th>
              )}
              {!hiddenCols.has("catalog") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-center ${cellCls}`}>В кат.</th>
              )}
              {!hiddenCols.has("published") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] text-center ${cellCls}`}>Опубл.</th>
              )}
              {!hiddenCols.has("actions") && (
                <th className={`sticky top-0 z-10 border-b border-[var(--color-border)] bg-[var(--color-card)] ${cellCls}`} />
              )}
            </tr>
          </thead>
          <tbody>
            {products.map((p) => {
              const isRecipe = p.type === "recipe";
              const isDeletedRow = filter === "deleted";
              return (
                <tr
                  key={p.id}
                  className={`border-b border-[var(--color-border)] last:border-none ${
                    savingId === p.id || deletingId === p.id || duplicatingId === p.id ? "opacity-50" : ""
                  } ${isDeletedRow ? "bg-orange-50/50" : ""}`}
                >
                  {!isDeletedRow && (
                    <td className={`text-center ${cellCls}`}>
                      <input
                        type="checkbox"
                        aria-label={`Выбрать «${p.name}»`}
                        checked={selected.has(p.id)}
                        /* Task 167 (п.11): Shift-клик — выделить диапазон */
                        onMouseDown={(e) => { shiftDownRef.current = e.shiftKey; }}
                        onChange={(e) => onRowCheckbox(p, e.target.checked, shiftDownRef.current)}
                        className="accent-[var(--color-primary)]"
                      />
                    </td>
                  )}
                  <td className={cellCls}>
                    <Link href={`/admin/products/edit?id=${p.id}`} className="hover:text-[var(--color-primary)]">
                      {p.name}
                    </Link>
                    {p.sku && <span className="ml-2 text-xs text-[var(--color-muted)]">{p.sku}</span>}
                    {/* Метки медиа (Task 101): незаполненное фото и тяжёлые видео */}
                    {(p.imgs ?? 0) === 0 && (
                      <span
                        data-testid="no-photo-badge"
                        title="У товара нет ни одной картинки — карточка будет пустой"
                        className="ml-2 inline-block rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700"
                      >
                        нет фото
                      </span>
                    )}
                    {(p.vids ?? 0) > 0 && (
                      <span
                        title="В товаре есть видео — с выключенной галочкой «Показывать видео в карточках» каталог грузится быстрее"
                        className="ml-1.5 inline-block rounded-full bg-violet-100 px-2 py-0.5 text-[10px] font-semibold text-violet-700"
                      >
                        видео: {p.vids}
                      </span>
                    )}
                    {isDeletedRow && p.deleted_at && (
                      <span className="ml-2 text-xs text-[var(--color-muted)]">
                        {/* Task 169: хабаровское время */}
                        удалён: {parseStamp(p.deleted_at).toLocaleString("ru-RU", { timeZone: "Asia/Vladivostok", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                      </span>
                    )}
                    {/* Task 158: метка «скрыт» — сразу видно, что товар не на витрине
                        (у «частей набора» скрытость — норма, их не метим). */}
                    {!isDeletedRow && p.type !== "recipe" && (p.show_in_catalog === 0 || p.is_published === 0) && (
                      <span
                        data-testid={`hidden-badge-${p.id}`}
                        title="Товар скрыт с витрины — в каталоге его не видно. Вернуть: кнопка «в каталог» или галочки справа"
                        className="ml-2 inline-block rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold text-orange-700"
                      >
                        скрыт
                      </span>
                    )}
                  </td>
                  {!hiddenCols.has("type") && (
                    <td className={cellCls}>
                      <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TYPE_BADGE[p.type] ?? "bg-gray-100"}`}>
                        {TYPE_LABEL[p.type] ?? p.type}
                      </span>
                    </td>
                  )}
                  {!hiddenCols.has("price") && (
                  <td className={`text-right ${cellCls}`}>
                    {/* Task 157: inline-правка цены/остатка (была ранее) + коммит по Enter
                        и aria-label — раньше сохранение было только по клику мимо поля. */}
                    <AInput
                      type="number"
                      aria-label="Цена, ₽"
                      value={Math.round(p.price_kopecks / 100)}
                      onFocus={() => { editBase.current[p.id] = { price: p.price_kopecks, stock: p.stock_qty }; }}
                      onChange={(e) => setProducts((list) => list.map((x) => x.id === p.id ? { ...x, price_kopecks: (Number(e.target.value) || 0) * 100 } : x))}
                      onBlur={(e) => {
                        const newKopecks = (Number(e.target.value) || 0) * 100;
                        if (newKopecks !== (editBase.current[p.id]?.price ?? p.price_kopecks)) patch(p.id, { price_kopecks: newKopecks });
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      compact
                      className="w-24"
                      inputClassName="text-right"
                    />
                  </td>
                  )}
                  {!hiddenCols.has("stock") && (
                  <td className={`text-right ${cellCls}`}>
                    <AInput
                      type="number"
                      aria-label="Остаток, шт"
                      value={p.stock_qty}
                      onFocus={() => { editBase.current[p.id] = { price: p.price_kopecks, stock: p.stock_qty }; }}
                      onChange={(e) => setProducts((list) => list.map((x) => x.id === p.id ? { ...x, stock_qty: Number(e.target.value) || 0 } : x))}
                      onBlur={(e) => {
                        const newStock = Number(e.target.value) || 0;
                        if (newStock !== (editBase.current[p.id]?.stock ?? p.stock_qty)) patch(p.id, { stock_qty: newStock });
                      }}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
                      compact
                      className="w-20"
                      inputClassName="text-right"
                    />
                  </td>
                  )}
                  {!hiddenCols.has("catalog") && (
                    <td className={`text-center ${cellCls}`}>
                      {isRecipe ? (
                        <span className="text-xs text-[var(--color-muted)]">—</span>
                      ) : (
                        <ACheckbox
                          checked={p.show_in_catalog === 1}
                          onChange={(e) => patch(p.id, { show_in_catalog: e.target.checked ? 1 : 0 })}
                          className="accent-[var(--color-primary)]"
                        />
                      )}
                    </td>
                  )}
                  {!hiddenCols.has("published") && (
                    <td className={`text-center ${cellCls}`}>
                      <ACheckbox
                        checked={p.is_published === 1}
                        onChange={(e) => patch(p.id, { is_published: e.target.checked ? 1 : 0 })}
                        className="accent-[var(--color-primary)]"
                      />
                    </td>
                  )}
                  {!hiddenCols.has("actions") && (
                  <td className={`whitespace-nowrap text-right ${cellCls}`}>
                    {isDeletedRow ? (
                      <>
                        <button
                          onClick={() => restoreProducts([p.id])}
                          className="mr-3 text-xs text-[var(--color-primary)] hover:underline"
                        >
                          восстановить
                        </button>
                        <button
                          onClick={() => {
                            /* Task 163 (п.45): контекстное подтверждение —
                               видно название и фото, чтобы не стереть похожую позицию */
                            void confirm({
                              title: "Удалить навсегда?",
                              message: `«${p.name}» будет стёрт из базы без возможности вернуть. Вернуть будет нельзя.`,
                              confirmLabel: "Удалить навсегда",
                              danger: true,
                              imageUrl: typeof p.thumb === "string" && p.thumb !== "" ? p.thumb : undefined,
                              imageAlt: p.name,
                            }).then((ok) => {
                              if (!ok) return;
                              (async () => {
                                try {
                                  const res = await fetch(`${apiUrl}/admin/products/${p.id}?force=1`, {
                                    method: "DELETE",
                                    credentials: "include",
                                  });
                                  const json = await res.json();
                                  if (!res.ok) {
                                    setError(json.error ?? "Не удалось удалить");
                                    return;
                                  }
                                  reloadSelf();
                                } catch {
                                  setError("Ошибка сети");
                                }
                              })();
                            });
                          }}
                          className="text-xs text-[var(--color-muted)] hover:text-red-600"
                        >
                          удалить навсегда
                        </button>
                      </>
                    ) : (
                      <>
                        {/* Task 158: быстрое отключение подарка одним кликом (просил владелец:
                            раньше скрыть товар = открыть карточку или снимать обе галочки
                            по отдельности). Витрина требует оба флага = 1, поэтому «скрыть»
                            гасит оба, а «в каталог» возвращает оба. У «частей набора»
                            действия нет — их в каталоге нет и так. */}
                        {p.type !== "recipe" && (
                          (p.show_in_catalog === 1 && p.is_published === 1) ? (
                            <button
                              onClick={() => patch(p.id, { show_in_catalog: 0, is_published: 0 })}
                              disabled={savingId === p.id}
                              data-testid={`quick-hide-${p.id}`}
                              title="Скрыть подарок из каталога одним кликом — покупатели его больше не увидят. Вернуть можно тут же кнопкой «в каталог»"
                              className="mr-3 text-xs text-[var(--color-muted)] hover:text-red-600 disabled:opacity-50"
                            >
                              скрыть
                            </button>
                          ) : (
                            <button
                              onClick={() => patch(p.id, { show_in_catalog: 1, is_published: 1 })}
                              disabled={savingId === p.id}
                              data-testid={`quick-show-${p.id}`}
                              title="Вернуть в каталог одним кликом — включит «в каталоге» и «опубликован»"
                              className="mr-3 text-xs text-[var(--color-primary)] hover:underline disabled:opacity-50"
                            >
                              в каталог
                            </button>
                          )
                        )}
                        <Link href={`/admin/products/edit?id=${p.id}`} className="mr-3 text-xs text-[var(--color-primary)] hover:underline">
                          ред.
                        </Link>
                        {/* Task 157: «открыть на сайте» прямо из строки — раньше приходилось
                            искать товар на витрине вручную. У «частей набора» своей карточки
                            нет; у скрытого товара карточка недоступна — приглушаем и предупреждаем. */}
                        {p.type !== "recipe" && p.slug && (
                          <a
                            href={`/product/${p.slug}/`}
                            target="_blank"
                            rel="noreferrer"
                            data-testid={`site-link-${p.id}`}
                            title={p.show_in_catalog === 1
                              ? "Открыть карточку товара на сайте (в новой вкладке)"
                              : "Товар скрыт из каталога — на сайте карточка недоступна"}
                            className={`mr-3 text-xs ${p.show_in_catalog === 1
                              ? "text-[var(--color-primary)] hover:underline"
                              : "text-[var(--color-muted)] hover:text-[var(--color-body)]"}`}
                          >
                            сайт
                          </a>
                        )}
                        <button
                          onClick={() => duplicate(p)}
                          disabled={duplicatingId === p.id}
                          title="Создать копию товара (черновик с теми же картинками и составом)"
                          className="mr-3 text-xs text-[var(--color-muted)] hover:text-[var(--color-primary)]"
                        >
                          {duplicatingId === p.id ? "копируем…" : "копия"}
                        </button>
                        <button onClick={() => destroy(p.id, p.name)} disabled={deletingId === p.id}
                          title="Переместить в корзину (можно отменить)"
                          className="text-xs text-[var(--color-muted)] hover:text-red-600">
                          удалить
                        </button>
                      </>
                    )}
                  </td>
                  )}
                </tr>
              );
            })}
            {/* Task 167 (п.7): пустое состояние с кнопками действий */}
            {products.length === 0 && (
              <tr>
                <td colSpan={visibleColCount} className="p-0">
                  <EmptyState
                    testId="products-empty"
                    title={
                      filter === "deleted"
                        ? "Корзина пуста"
                        : !hasFilters
                          ? "Товаров пока нет"
                          : "Ничего не найдено"
                    }
                    hint={
                      filter === "deleted"
                        ? "Удалённые товары хранятся здесь и восстанавливаются в один клик."
                        : !hasFilters
                          ? "Добавьте первый подарок — после публикации он сразу появится на витрине."
                          : "Попробуйте изменить или сбросить фильтры — подходящие товары могут быть под другими ограничениями."
                    }
                  >
                    {filter !== "deleted" && (
                      <Link
                        href="/admin/products/new"
                        data-testid="empty-add-product"
                        className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)]"
                      >
                        + Добавить товар
                      </Link>
                    )}
                    {hasFilters && (
                      <AButton
                        type="button"
                        data-testid="empty-reset-filters"
                        onClick={resetFilters}
                        variant="secondary"
                        size="md"
                      >
                        Сбросить фильтры
                      </AButton>
                    )}
                  </EmptyState>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      )}

      {/* ── Пагинация (Task 121): сервер отдаёт страницу за страницей ── */}
      {pages > 1 && (
        <div
          data-testid="pagination"
          className="mt-4 flex flex-wrap items-center justify-between gap-3"
        >
          <span className="text-sm text-[var(--color-muted)]">
            Страница {page} из {pages}
            {total !== null && ` · всего ${total}`}
          </span>
          <div className="flex items-center gap-1">
            <AButton
              type="button"
              disabled={page <= 1 || fetching}
              onClick={() => setPage(1)}
              aria-label="Первая страница"
              variant="secondary"
              size="sm"
            >
              «
            </AButton>
            <AButton
              type="button"
              disabled={page <= 1 || fetching}
              onClick={() => setPage(page - 1)}
              aria-label="Предыдущая страница"
              variant="secondary"
              size="sm"
            >
              ‹
            </AButton>
            {pageNumbers(page, pages).map((n) => (
              <AButton
                key={n}
                type="button"
                disabled={fetching}
                onClick={() => setPage(n)}
                aria-current={n === page ? "page" : undefined}
                variant={n === page ? "primary" : "secondary"}
                size="sm"
                className="min-w-[34px]"
              >
                {n}
              </AButton>
            ))}
            <AButton
              type="button"
              disabled={page >= pages || fetching}
              onClick={() => setPage(page + 1)}
              aria-label="Следующая страница"
              variant="secondary"
              size="sm"
            >
              ›
            </AButton>
            <AButton
              type="button"
              disabled={page >= pages || fetching}
              onClick={() => setPage(pages)}
              aria-label="Последняя страница"
              variant="secondary"
              size="sm"
            >
              »
            </AButton>
          </div>
          <label className="flex items-center gap-2 text-sm text-[var(--color-muted)]">
            На странице
            <ASelect
              value={perPage}
              onChange={(e) => {
                setPerPage(Number(e.target.value) || 20);
                setPage(1);
              }}
              aria-label="Товаров на странице"
            >
              {[20, 50, 100, 200].map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </ASelect>
          </label>
        </div>
      )}

      {/* ── Тост «удалено — отменить» (Task 100) ── */}
      {undo && (
        <div
          data-testid="undo-toast"
          className="fixed bottom-6 left-1/2 z-[95] flex -translate-x-1/2 items-center gap-3 rounded-full bg-[#3a3a3a] px-5 py-2.5 text-sm text-white shadow-xl"
        >
          <span>{undo.label}</span>
          <button
            onClick={() => restoreProducts(undo.ids)}
            className="font-semibold text-emerald-300 underline underline-offset-2 hover:text-emerald-200"
          >
            Отменить
          </button>
        </div>
      )}
    </div>
  );
}
