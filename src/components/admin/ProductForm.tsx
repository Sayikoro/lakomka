"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { MediaGallery, type GalleryPick } from "@/components/admin/MediaGallery";
import type { Category } from "@/lib/product-api";
import type { ProductType } from "@/lib/types";

export interface ProductFormValues {
  id?: number;
  name: string;
  slug: string;
  sku: string;
  type: ProductType;
  category_id: number | null;
  price_kopecks: number;
  stock_qty: number;
  show_in_catalog: number;
  is_published: number;
  description: string;
  manufacturer: string;
  packaging_material: string;
  weight_g: number | null;
  length_cm: number | null;
  width_cm: number | null;
  height_cm: number | null;
  recipe_weight_g: number | null;
  meta_title: string;
  meta_description: string;
}

interface Props {
  mode: "create" | "edit";
  initial?: ProductFormValues;
}

const DEFAULTS: ProductFormValues = {
  name: "", slug: "", sku: "",
  type: "simple",
  category_id: null,
  price_kopecks: 0, stock_qty: 0,
  show_in_catalog: 1, is_published: 1,
  description: "", manufacturer: "",
  packaging_material: "",
  weight_g: null, length_cm: null, width_cm: null, height_cm: null,
  recipe_weight_g: null,
  meta_title: "", meta_description: "",
};

const PACKAGING_OPTIONS = [
  { value: "", label: "— не указано —" },
  { value: "cardboard", label: "Картон" },
  { value: "tin", label: "Жесть" },
  { value: "textile", label: "Текстиль" },
  { value: "tube", label: "Туба" },
  { value: "pouch", label: "Мешочек" },
];

/* Task 121: автосохранение черновика формы — ключ в localStorage.
 * new-товар — отдельный ключ «new», конкретный товар — по его id. */
const DRAFT_PREFIX = "lakomka_product_draft_";

const RECIPE_WEIGHT_OPTIONS = [
  { value: "", label: "— не задано —" },
  { value: 200, label: "200 г" },
  { value: 400, label: "400 г" },
  { value: 500, label: "500 г" },
  { value: 600, label: "600 г" },
  { value: 700, label: "700 г" },
  { value: 800, label: "800 г" },
  { value: 900, label: "900 г" },
  { value: 1000, label: "1000 г" },
  { value: 1100, label: "1100 г" },
  { value: 1200, label: "1200 г" },
  { value: 1400, label: "1400 г" },
  { value: 1600, label: "1600 г" },
  { value: 2500, label: "2500 г" },
];

export function ProductForm({ mode, initial }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<ProductFormValues>(initial ?? DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Медиа-галерея: при создании товара можно заранее выбрать картинки/видео —
  // они привяжутся к товару сразу после создания (файлы НЕ копируются —
  // в БД пишется только ссылка на уже существующий файл в /uploads).
  const [picked, setPicked] = useState<GalleryPick[]>([]);
  const [galleryOpen, setGalleryOpen] = useState(false);

  /* Task 158: SEO-блок — скрывающаяся панель (просил владелец: SEO правят
   * редко, а блок всегда занимал место в форме). Свёрнут по умолчанию;
   * в шапке — статус заполненности, чтобы видно было, стоит ли раскрывать. */
  const [seoOpen, setSeoOpen] = useState(false);

  /* Task 152: выбор категории прямо в форме (раньше — только массовая
   * операция из списка). Категории берём same-origin админ-эндпоинт:
   * витринная getCategories() зовёт PHP_API_URL — абсолютный URL серверного
   * билда, из браузера другой origin и CORS-блок.
   * Task 161: именно админ-эндпоинт — публичный /api/categories больше не
   * отдаёт скрытые категории, а в форме они нужны (назначить товар в
   * скрытую категорию можно, это не «включает» её на витрине). */
  const [categories, setCategories] = useState<Category[]>([]);
  useEffect(() => {
    let alive = true;
    const api = process.env.NEXT_PUBLIC_API_URL ?? "/api";
    fetch(`${api}/admin/categories`, { credentials: "include", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { data: [] }))
      .then((j) => {
        if (alive && Array.isArray(j.data)) setCategories(j.data as Category[]);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  /* ── Task 121: автосохранение черновика + защита от ухода ──
   * Длинная форма теряла всё при случайном закрытии вкладки. Теперь:
   * каждая правка через 800 мс пишется в localStorage, при открытии
   * страницы черновик восстанавливается (с плашкой «Сбросить»), а при
   * попытке уйти с несохранённой формой браузер спрашивает подтверждение. */
  const draftKey = mode === "edit" && initial?.id ? `${DRAFT_PREFIX}${initial.id}` : `${DRAFT_PREFIX}new`;
  const [draftRestored, setDraftRestored] = useState(false);
  const dirtyRef = useRef(false);
  const initialSnapshot = useRef<string>(
    JSON.stringify({ form: initial ?? DEFAULTS, picked: [] })
  );

  /* Восстановление черновика — ПОСЛЕ монтирования (в статическом деплое
   * HTML запечён с дефолтами: пишем в state на клиенте, не в рендере).
   * set — в микротаске: react-hooks/set-state-in-effect запрещает
   * синхронный setState в теле эффекта. */
  useEffect(() => {
    Promise.resolve().then(() => {
      try {
        const raw = localStorage.getItem(draftKey);
        if (!raw) return;
        const saved = JSON.parse(raw) as { form?: ProductFormValues; picked?: GalleryPick[]; at?: number } | null;
        if (!saved || typeof saved !== "object" || !saved.form) return;
        const cur = initial ?? DEFAULTS;
        const differs = (Object.keys(cur) as (keyof ProductFormValues)[]).some(
          (k) => cur[k] !== saved.form?.[k]
        );
        if (differs) {
          setForm((f) => ({ ...f, ...saved.form }));
          if (Array.isArray(saved.picked)) setPicked(saved.picked);
          setDraftRestored(true);
        }
      } catch {
        /* битый/чужой черновик — молча игнорируем */
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  /* Автосохранение с дебаунсом 800 мс — только когда форма реально
   * отличается от изначальной (черновик не пишется «вхолостую») */
  useEffect(() => {
    let snapshot = "";
    try {
      snapshot = JSON.stringify({ form, picked });
    } catch {
      return; // в picked попадает что-то несериализуемое — не пишем
    }
    const dirty = snapshot !== initialSnapshot.current;
    dirtyRef.current = dirty;
    if (!dirty) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(
          draftKey,
          JSON.stringify({ form, picked, at: Date.now() })
        );
      } catch {
        /* переполнение квоты localStorage — черновик не критичен */
      }
    }, 800);
    return () => window.clearTimeout(t);
  }, [form, picked, draftKey]);

  /* Подтверждение при уходе с несохранённой формой */
  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = ""; // легаси-Chrome: без этого диалог не показывается
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);

  function discardDraft() {
    try {
      localStorage.removeItem(draftKey);
    } catch { /* не критично */ }
    setForm(initial ?? DEFAULTS);
    setPicked([]);
    setDraftRestored(false);
    dirtyRef.current = false;
  }

  function set<K extends keyof ProductFormValues>(k: K, v: ProductFormValues[K]) {
    setForm((f) => ({ ...f, [k]: v }));
    setSaved(false);
  }

  function setType(t: ProductType) {
    setForm((f) => ({
      ...f,
      type: t,
      // recipe — всегда скрыт из каталога
      show_in_catalog: t === "recipe" ? 0 : f.show_in_catalog,
      // при выборе рецепта цена обычно 0
      price_kopecks: t === "recipe" && f.price_kopecks === 0 ? 0 : f.price_kopecks,
    }));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const url = mode === "create"
        ? `${apiUrl}/admin/products`
        : `${apiUrl}/admin/products/${form.id}`;

      const payload: Record<string, unknown> = {
        name: form.name,
        slug: form.slug,
        sku: form.sku || null,
        category_id: form.category_id,
        price_kopecks: form.price_kopecks,
        stock_qty: form.stock_qty,
        show_in_catalog: form.type === "recipe" ? 0 : form.show_in_catalog,
        is_published: form.is_published,
        description: form.description,
        manufacturer: form.manufacturer,
        packaging_material: form.packaging_material,
        weight_g: form.weight_g,
        length_cm: form.length_cm,
        width_cm: form.width_cm,
        height_cm: form.height_cm,
        meta_title: form.meta_title,
        meta_description: form.meta_description,
      };
      if (mode === "create") payload.type = form.type;
      if (form.type === "bundle") {
        payload.recipe_weight_g = form.recipe_weight_g;
      }

      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) { setError(json.error ?? "Не удалось сохранить"); return; }

      /* Успешное сохранение — черновик больше не нужен */
      try { localStorage.removeItem(draftKey); } catch { /* не критично */ }
      dirtyRef.current = false;

      if (mode === "create") {
        const newId = Number(json.data?.id);
        // привязываем выбранные в галерее файлы к новому товару (по очереди)
        for (const p of picked) {
          try {
            await fetch(`${apiUrl}/admin/products/${newId}/media/attach`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "include",
              body: JSON.stringify({ url: p.url }),
            });
          } catch { /* не критично: медиа можно привязать и позже на странице товара */ }
        }
        router.push(`/admin/products/edit?id=${newId}`);
      } else {
        setSaved(true);
        router.refresh();
      }
    } catch { setError("Ошибка сети"); }
    finally { setSaving(false); }
  }

  const input =
    "w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none";
  const label = "mb-1 block text-sm font-medium text-[var(--color-heading)]";

  return (
    <form onSubmit={submit} className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
      {draftRestored && (
        <div
          data-testid="draft-restored"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800"
        >
          <span>
            Восстановлен несохранённый черновик этой формы (автосохранение).
          </span>
          <button
            type="button"
            onClick={discardDraft}
            className="shrink-0 underline underline-offset-2 hover:no-underline"
          >
            Сбросить черновик
          </button>
        </div>
      )}
      {/* Тип */}
      <div>
        <label className={label}>Тип товара</label>
        <div className="grid gap-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => setType("simple")}
            disabled={mode === "edit"}
            className={`rounded-lg border-2 px-3 py-2 text-left text-sm transition disabled:opacity-50 ${
              form.type === "simple"
                ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-primary)]"
            }`}
          >
            <div className="font-medium">Простой</div>
            <div className={`text-xs ${form.type === "simple" ? "text-white/80" : "text-[var(--color-muted)]"}`}>
              Чай, самовар — продаётся отдельно
            </div>
          </button>
          <button
            type="button"
            onClick={() => setType("bundle")}
            disabled={mode === "edit"}
            className={`rounded-lg border-2 px-3 py-2 text-left text-sm transition disabled:opacity-50 ${
              form.type === "bundle"
                ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-primary)]"
            }`}
          >
            <div className="font-medium">Набор</div>
            <div className={`text-xs ${form.type === "bundle" ? "text-white/80" : "text-[var(--color-muted)]"}`}>
              Подарок из нескольких позиций
            </div>
          </button>
          <button
            type="button"
            onClick={() => setType("recipe")}
            disabled={mode === "edit"}
            className={`rounded-lg border-2 px-3 py-2 text-left text-sm transition disabled:opacity-50 ${
              form.type === "recipe"
                ? "border-[var(--color-primary)] bg-[var(--color-primary)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-card)] hover:border-[var(--color-primary)]"
            }`}
          >
            <div className="font-medium">Часть набора</div>
            <div className={`text-xs ${form.type === "recipe" ? "text-white/80" : "text-[var(--color-muted)]"}`}>
              Конфета или компонент состава набора, не в каталоге
            </div>
          </button>
        </div>
        {mode === "edit" && (
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Тип нельзя изменить после создания
          </p>
        )}
      </div>

      {/* Название */}
      <div>
        <label className={label}>Название *</label>
        <input required value={form.name} onChange={(e) => set("name", e.target.value)} className={input} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>Slug</label>
          <input value={form.slug} onChange={(e) => set("slug", e.target.value)}
            placeholder="оставь пустым — сгенерируется" className={input} />
        </div>
        <div>
          <label className={label}>SKU / Артикул</label>
          <input value={form.sku} onChange={(e) => set("sku", e.target.value)} className={input} />
        </div>
      </div>

      {/* Категория (Task 152) */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>Категория</label>
          <select
            value={form.category_id ?? ""}
            onChange={(e) => set("category_id", e.target.value === "" ? null : Number(e.target.value))}
            className={input}
            data-testid="product-category"
          >
            <option value="">— без категории —</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          {categories.length === 0 && (
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Категории не загрузились — список будет доступен позже
            </p>
          )}
        </div>
        <div>
          <label className={label}>Производитель</label>
          <input value={form.manufacturer} onChange={(e) => set("manufacturer", e.target.value)}
            placeholder="Например, Конти" className={input} />
        </div>
      </div>

      <div>
        <label className={label}>Описание</label>
        <textarea value={form.description} onChange={(e) => set("description", e.target.value)}
          rows={4} placeholder="Состав, вес, особенности…" className={input} />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className={label}>Цена (₽)</label>
          <input type="number" min={0}
            value={Math.round(form.price_kopecks / 100)}
            onChange={(e) => set("price_kopecks", (Number(e.target.value) || 0) * 100)}
            className={input} />
        </div>
        <div>
          <label className={label}>Остаток (шт.)</label>
          <input type="number" min={0}
            value={form.stock_qty}
            onChange={(e) => set("stock_qty", Number(e.target.value) || 0)}
            className={input} />
        </div>
      </div>

      {form.type === "bundle" && (
        <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)] p-4">
          <label className={label}>Граммовка рецепта</label>
          <select
            value={form.recipe_weight_g ?? ""}
            onChange={(e) =>
              set("recipe_weight_g", e.target.value === "" ? null : Number(e.target.value))
            }
            className={input}
          >
            {RECIPE_WEIGHT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            {mode === "create"
              ? "После создания состав набора автоматически заполнится конфетами из рецепта."
              : "Только для справки. Заполнить состав можно кнопкой в панели состава."}
          </p>
        </div>
      )}

      {/* Task 158: SEO — скрывающаяся панель. На кнопке-шапке статус:
          «заполнено» зелёным, если title или description заполнены. */}
      <div
        className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)]"
        data-testid="seo-panel"
      >
        <button
          type="button"
          onClick={() => setSeoOpen((v) => !v)}
          aria-expanded={seoOpen}
          data-testid="seo-panel-toggle"
          className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3 text-left"
        >
          <span className="text-sm font-medium text-[var(--color-heading)]">
            SEO — для поисковиков (Яндекс, Google)
            {!seoOpen && (
              <span
                className={`ml-2 text-xs font-normal ${
                  form.meta_title.trim() !== "" || form.meta_description.trim() !== ""
                    ? "text-[#2e9e5b]"
                    : "text-[var(--color-muted)]"
                }`}
              >
                {form.meta_title.trim() !== "" || form.meta_description.trim() !== ""
                  ? "заполнено"
                  : "не заполнено — можно оставить пустым"}
              </span>
            )}
          </span>
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
            className={`shrink-0 text-[var(--color-muted)] transition-transform ${seoOpen ? "rotate-180" : ""}`}
          >
            <path d="M4 6l4 4 4-4" />
          </svg>
        </button>

        {seoOpen && (
          <div className="space-y-3 border-t border-[var(--color-border)] p-4" data-testid="seo-panel-content">
            <div>
              <label className={label}>SEO-заголовок (title)</label>
              <input
                value={form.meta_title}
                onChange={(e) => set("meta_title", e.target.value)}
                placeholder="Оставь пустым — возьмётся название товара"
                maxLength={255}
                className={input}
              />
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Показывается во вкладке браузера и в поисковой выдаче. Оптимально до 60 символов ({form.meta_title.length}/60).
              </p>
            </div>
            <div>
              <label className={label}>SEO-описание (description)</label>
              <textarea
                value={form.meta_description}
                onChange={(e) => set("meta_description", e.target.value)}
                rows={2}
                placeholder="Оставь пустым — возьмётся описание товара"
                maxLength={1000}
                className={input}
              />
              <p className="mt-1 text-xs text-[var(--color-muted)]">
                Сниппет под ссылкой в поисковой выдаче. Оптимально до 160 символов ({form.meta_description.length}/160).
              </p>
            </div>
          </div>
        )}
      </div>

      <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)] p-4">
        <p className="mb-3 text-sm font-medium text-[var(--color-heading)]">Упаковка и габариты</p>
        <div className="space-y-3">
          <div>
            <label className={label}>Материал упаковки</label>
            <select
              value={form.packaging_material}
              onChange={(e) => set("packaging_material", e.target.value)}
              className={input}
            >
              {PACKAGING_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={label}>Вес (г)</label>
            <input type="number" min={0}
              value={form.weight_g ?? ""}
              onChange={(e) => set("weight_g", e.target.value === "" ? null : Number(e.target.value))}
              placeholder="например, 1500" className={input} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className={label}>Длина (см)</label>
              <input type="number" min={0} step="0.1"
                value={form.length_cm ?? ""}
                onChange={(e) => set("length_cm", e.target.value === "" ? null : Number(e.target.value))}
                placeholder="0" className={input} />
            </div>
            <div>
              <label className={label}>Ширина (см)</label>
              <input type="number" min={0} step="0.1"
                value={form.width_cm ?? ""}
                onChange={(e) => set("width_cm", e.target.value === "" ? null : Number(e.target.value))}
                placeholder="0" className={input} />
            </div>
            <div>
              <label className={label}>Высота (см)</label>
              <input type="number" min={0} step="0.1"
                value={form.height_cm ?? ""}
                onChange={(e) => set("height_cm", e.target.value === "" ? null : Number(e.target.value))}
                placeholder="0" className={input} />
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-6">
        {form.type !== "recipe" && (
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input type="checkbox" checked={form.show_in_catalog === 1}
              onChange={(e) => set("show_in_catalog", e.target.checked ? 1 : 0)}
              className="accent-[var(--color-primary)]" />
            Показывать в каталоге
          </label>
        )}
        {form.type === "recipe" && (
          <p className="text-xs text-[var(--color-muted)]">
            Конфеты не показываются в каталоге — они только входят в состав наборов
          </p>
        )}
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input type="checkbox" checked={form.is_published === 1}
            onChange={(e) => set("is_published", e.target.checked ? 1 : 0)}
            className="accent-[var(--color-primary)]" />
          Опубликован
        </label>
      </div>

      {mode === "create" && (
        <div>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <label className={label}>Медиа товара (можно выбрать позже)</label>
            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="rounded-[var(--radius-btn)] border border-[var(--color-border)] px-4 py-1.5 text-xs font-medium text-[var(--color-body)] hover:border-[var(--color-primary)]"
            >
              🖼 Выбрать из медиа-галереи
            </button>
          </div>
          <p className="mb-2 text-xs text-[var(--color-muted)]">
            Картинки и видео, уже загруженные на сайт (в том числе с других товаров).
            Загрузить новые можно будет на странице товара после создания.
          </p>
          {picked.length > 0 && (
            <div className="grid grid-cols-3 gap-3 sm:grid-cols-5 md:grid-cols-6">
              {picked.map((p) => (
                <div
                  key={p.url}
                  className="group relative aspect-square overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)]"
                >
                  {p.kind === "image" ? (
                    <Image src={p.url} alt={p.name} fill sizes="120px" className="object-cover" />
                  ) : (
                    <video src={p.url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                  )}
                  {p.kind === "video" && (
                    <span className="absolute right-1 top-1 rounded bg-black/60 px-1 py-0.5 text-[9px] font-medium text-white">
                      видео
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setPicked((list) => list.filter((x) => x.url !== p.url))}
                    title="Убрать из выбора"
                    className="absolute inset-0 hidden items-center justify-center bg-black/50 text-xl text-white group-hover:flex"
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          )}
          <MediaGallery
            open={galleryOpen}
            onClose={() => setGalleryOpen(false)}
            onPick={(list) => setPicked((prev) => [...prev, ...list.filter((x) => !prev.some((p) => p.url === x.url))])}
            accept="all"
          />
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex items-center gap-3">
        <button type="submit" disabled={saving}
          className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-6 py-2 text-sm font-medium text-white transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60">
          {saving ? "Сохраняем…" : mode === "create" ? "Создать" : "Сохранить"}
        </button>
        {saved && <span className="text-sm text-green-700">✓ Сохранено</span>}
      </div>
    </form>
  );
}