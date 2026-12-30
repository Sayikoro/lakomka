"use client";

/* ============================================================
   Task 175: вкладка «Витрина» — ВСЁ для фронта в одной категории
   (просил владелец: «вынеси все визуальные эффекты и прочее для
   фронта в отдельную категорию»):
     • hero-картинка, слайдер и слайды;
     • карточка товара: шаблон, видео, счётчик «До Нового года»,
       быстрый просмотр, галерея фабрик;
     • появление попапов — ОДИН эффект на сайт (Task 174, радио);
     • снегопад;
     • PDF по подаркам — обложка и финальная страница (Task 132).
   Сохраняет ТОЛЬКО свои ключи — «Основные» (почта/SMTP/аналитика)
   не задеваются даже при частичном сохранении. После успешного
   сохранения отдаёт патч наверх (onSaved) — при переключении
   вкладок обе формы видят актуальные значения.
   ============================================================ */

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminSettings } from "@/app/admin/settings/page";
import { DEFAULT_FLAKE_DATA } from "@/lib/snow";
import { useDirtyGuard } from "./useDirtyGuard";
import { POPUP_FX_OPTIONS, parsePopupFx } from "@/lib/popup-fx";
import { Modal } from "@/components/ui/Modal";
import { PopupFx } from "@/components/ui/PopupFx";
import { PdfCoverRow, labelCls, useSettingsImageUpload } from "./settings-shared";
import { AButton, ACheckbox, AInput, ASelect } from "./glass-kit";

interface Props {
  initial: AdminSettings;
  onSaved: (patch: Partial<AdminSettings>) => void;
}

/* Ключи, которые сохраняет вкладка «Витрина» (снапшот для dirty-guard) */
function shopSnapshot(f: AdminSettings, slides: { url: string }[]): string {
  return JSON.stringify({
    hero_image: f.hero_image,
    hero_slider_enabled: f.hero_slider_enabled,
    hero_slides: slides.filter((s) => s.url),
    product_card_template: f.product_card_template || "new",
    card_video_enabled: f.card_video_enabled,
    newyear_counter_enabled: f.newyear_counter_enabled,
    quick_view_enabled: f.quick_view_enabled,
    sales_disabled: f.sales_disabled,
    brands_gallery: f.brands_gallery ?? "",
    popup_effect: f.popup_effect,
    snow_enabled: f.snow_enabled,
    snow_count: f.snow_count,
    snow_count_mobile: f.snow_count_mobile,
    snow_speed: f.snow_speed,
    snow_size: f.snow_size,
    snow_color: f.snow_color,
    snow_flake: f.snow_flake,
    pdf_cover_first: f.pdf_cover_first,
    pdf_cover_last: f.pdf_cover_last,
  });
}

function parseSlides(raw: string): { url: string }[] {
  try {
    const parsed = JSON.parse(raw || "[]");
    if (Array.isArray(parsed)) {
      return parsed
        .map((s) =>
          typeof s === "string"
            ? { url: s }
            : s && typeof s.url === "string"
              ? { url: s.url }
              : null
        )
        .filter(Boolean) as { url: string }[];
    }
  } catch {
    /* пусто */
  }
  return [];
}

export function ShopSettingsForm({ initial, onSaved }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<AdminSettings>(initial);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* ── Слайды hero ── */
  const [slides, setSlides] = useState<{ url: string }[]>(() => parseSlides(initial.hero_slides));
  /* Task 174: превью выбранного эффекта попапов — открывает ui/Modal с эффектом
     из ФОРМЫ (до сохранения): PopupFx live=false, чтобы живой refetch не вернул
     сохранённое значение. */
  const [fxPreviewOpen, setFxPreviewOpen] = useState(false);

  /* Загрузчик картинок (hero / снежинка / страница PDF) — общий (Task 175) */
  const { upload, busyKind } = useSettingsImageUpload(setError);
  const uploading = busyKind === "hero";
  const uploadingFlake = busyKind === "snowflake";
  const uploadingPdfPage = busyKind === "pdf-page";

  /* Task 168 (п.47): защита несохранённых правок. Baseline — снапшот только
   * «витринных» ключей: при монтировании это initial, после успешного
   * сохранения — то, что ушло на сервер. */
  const [shopBaseline, setShopBaseline] = useState(() => shopSnapshot(initial, parseSlides(initial.hero_slides)));
  const dirty = shopSnapshot(form, slides) !== shopBaseline;
  useDirtyGuard(dirty);

  function setField<K extends keyof AdminSettings>(key: K, value: AdminSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function moveSlide(i: number, dir: -1 | 1) {
    setSlides((s) => {
      const j = i + dir;
      if (j < 0 || j >= s.length) return s;
      const copy = [...s];
      [copy[i], copy[j]] = [copy[j], copy[i]];
      return copy;
    });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedAt(null);
    setSaving(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      /* ТОЛЬКО витринные ключи: сохранение вкладки не задевает почту,
         SMTP и аналитику вкладки «Основные» (бэкенд — частичный update) */
      const payload = {
        hero_image: form.hero_image,
        /* Всегда строки «0»/«1»: если в поле попало что-то другое (пусто,
           boolean из старого кэша) — приводим сами, чтобы бэкенд не отвечал
           ошибкой «hero_slider_enabled: 0 | 1» */
        hero_slider_enabled: form.hero_slider_enabled === "1" ? "1" : "0",
        hero_slides: JSON.stringify(slides.filter((s) => s.url)),
        product_card_template: form.product_card_template || "new",
        card_video_enabled: form.card_video_enabled === "1" ? "1" : "0",
        /* Task 141: счётчик «До Нового года» и быстрый просмотр */
        newyear_counter_enabled: form.newyear_counter_enabled === "1" ? "1" : "0",
        quick_view_enabled: form.quick_view_enabled === "1" ? "1" : "0",
        /* Task 183: «продажи подарков завершены» */
        sales_disabled: form.sales_disabled === "1" ? "1" : "0",
        /* Task 146: шорткод галереи блока фабрик (пусто = дефолтная fabriki) */
        brands_gallery: (form.brands_gallery ?? "").trim(),
        /* Task 174: эффект появления попапов — ОДИН на сайт (радио-список выше,
           бэкенд дополнительно проверяет белый список) */
        popup_effect: parsePopupFx(form.popup_effect),
        snow_enabled: form.snow_enabled === "1" ? "1" : "0",
        snow_count: String(Math.max(0, Math.min(500, parseInt(form.snow_count || "110", 10) || 0))),
        snow_count_mobile: String(Math.max(0, Math.min(500, parseInt(form.snow_count_mobile || "60", 10) || 0))),
        snow_speed: String(Math.max(0.1, Math.min(20, parseFloat(form.snow_speed || "0.5") || 0.5))),
        snow_size: String(Math.max(4, Math.min(120, parseInt(form.snow_size || "31", 10) || 31))),
        snow_color: /^#[0-9a-fA-F]{6}$/.test(form.snow_color || "") ? form.snow_color : "",
        snow_flake: form.snow_flake.trim(),
        /* Task 132: обложка/финал генеративного PDF (/uploads/pdf/… или пусто) */
        pdf_cover_first: form.pdf_cover_first.trim(),
        pdf_cover_last: form.pdf_cover_last.trim(),
      };
      const res = await fetch(`${apiUrl}/admin/settings`, {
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
      setSavedAt(new Date().toLocaleTimeString());
      const savedSlides = slides.filter((s) => s.url);
      const savedForm = { ...form, ...payload };
      setForm(savedForm);
      setShopBaseline(shopSnapshot(savedForm, savedSlides));
      /* Свежие значения — наверх: другая вкладка при монтировании получит их */
      onSaved(payload as Partial<AdminSettings>);
      router.refresh();
    } catch {
      setError("Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-2" data-testid="shop-form">
      {/* ── Витрина: hero, карточка товара, фичи каталога ── */}
      <div className="space-y-6 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Витрина
        </h2>

        {/* Главная картинка hero */}
        <div>
          <label className={labelCls}>Главная картинка (фон hero)</label>
          <div className="flex items-start gap-4">
            <div className="h-24 w-40 shrink-0 overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={form.hero_image || "/hero-bg.webp"}
                alt="Текущий фон hero"
                className="h-full w-full object-cover"
              />
            </div>
            <div className="flex-1 space-y-2">
              <label className="inline-flex cursor-pointer items-center rounded-[var(--radius-btn)] border-2 border-[var(--color-primary)] px-4 py-1.5 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white">
                {uploading ? "Загружаем…" : "Загрузить картинку"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    const url = await upload("hero", file);
                    if (url) setField("hero_image", url);
                  }}
                />
              </label>
              <AInput
                type="text"
                value={form.hero_image}
                onChange={(e) => setField("hero_image", e.target.value)}
                placeholder="/uploads/hero/... или https://..."
              />
              <p className="text-xs text-[var(--color-muted)]">
                Пусто = картинка по умолчанию (/hero-bg.webp). Картинка сжимается перед загрузкой автоматически.
                На сайте появится после обновления главной страницы (F5) — пересборка сайта не нужна.
              </p>
            </div>
          </div>
        </div>

        {/* Слайдер */}
        <div className="rounded-lg border border-[var(--color-border)] p-4">
          <label className="flex cursor-pointer items-center gap-3">
            <ACheckbox
              checked={form.hero_slider_enabled === "1"}
              onChange={(e) =>
                setField("hero_slider_enabled", e.target.checked ? "1" : "0")
              }
              className="accent-[var(--color-primary)]"
            />
            <span className="text-sm font-medium text-[var(--color-heading)]">
              Перелистываемый hero (слайдер)
            </span>
          </label>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Несколько картинок листаются автоматически (5 сек) и по свайпу. Если выключено — на фоне одна главная картинка.
          </p>

          {form.hero_slider_enabled === "1" && (
            <div className="mt-4 space-y-3">
              {slides.map((s, i) => (
                <div
                  key={`${s.url}-${i}`}
                  className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] p-2"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={s.url}
                    alt={`Слайд ${i + 1}`}
                    className="h-14 w-24 shrink-0 rounded-md object-cover"
                  />
                  <span className="min-w-0 flex-1 truncate text-xs text-[var(--color-muted)]">
                    {s.url}
                  </span>
                  <AButton
                    type="button"
                    onClick={() => moveSlide(i, -1)}
                    disabled={i === 0}
                    variant="secondary"
                    size="sm"
                    aria-label="Переместить раньше"
                  >
                    ↑
                  </AButton>
                  <AButton
                    type="button"
                    onClick={() => moveSlide(i, 1)}
                    disabled={i === slides.length - 1}
                    variant="secondary"
                    size="sm"
                    aria-label="Переместить позже"
                  >
                    ↓
                  </AButton>
                  <AButton
                    type="button"
                    onClick={() => setSlides((arr) => arr.filter((_, j) => j !== i))}
                    variant="danger"
                    size="sm"
                    aria-label="Удалить слайд"
                  >
                    ✕
                  </AButton>
                </div>
              ))}

              <label className="inline-flex cursor-pointer items-center rounded-[var(--radius-btn)] border-2 border-dashed border-[var(--color-primary)] px-4 py-1.5 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white">
                {uploading ? "Загружаем…" : "+ Добавить слайд"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  disabled={uploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    const url = await upload("hero", file);
                    if (url) setSlides((arr) => [...arr, { url }]);
                  }}
                />
              </label>
            </div>
          )}
        </div>

        {/* Шаблон карточки товара */}
        <div>
          <label className={labelCls}>Карточка товара в каталоге</label>
          <ASelect
            value={form.product_card_template || "new"}
            onChange={(e) => setField("product_card_template", e.target.value)}
          >
            <option value="classic">Классическая (светлая, кнопка «В корзину»)</option>
            <option value="new">Новая (тёмная, свайп фото и видео)</option>
          </ASelect>
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Новая карточка показывает всё медиа товара: фото и видео листаются свайпом, видео проигрывается прямо в карточке.
          </p>

          {/* Видео в карточке каталога */}
          <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4">
            <label className="flex cursor-pointer items-center gap-3">
              <ACheckbox
                checked={form.card_video_enabled === "1"}
                onChange={(e) =>
                  setField("card_video_enabled", e.target.checked ? "1" : "0")
                }
                className="accent-[var(--color-primary)]"
              />
              <span className="text-sm font-medium text-[var(--color-heading)]">
                Показывать видео в карточках каталога
              </span>
            </label>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Когда товаров с видео много, каталог грузится медленно. Выключите — в карточках останутся только фото, видео по-прежнему будет на странице товара.
            </p>
          </div>

          {/* Task 141: счётчик «До Нового года» */}
          <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4" data-testid="toggle-newyear">
            <label className="flex cursor-pointer items-center gap-3">
              <ACheckbox
                checked={form.newyear_counter_enabled === "1"}
                onChange={(e) =>
                  setField("newyear_counter_enabled", e.target.checked ? "1" : "0")
                }
                className="accent-[var(--color-primary)]"
              />
              <span className="text-sm font-medium text-[var(--color-heading)]">
                Счётчик «До Нового года» на главной
              </span>
            </label>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Полоска под главным экраном: «До Нового года осталось N дней» и подпись. Текст правится в разделе «Текст на страницах» → «Главная». Сезонная фича — после праздников просто снимите галочку.
            </p>
            {/* Task 179: проверка приветственного эффекта за волной цвета.
                Открывает главную с ?ny_sweep=preview — принудительный показ
                без календарного окна (эффект, который посетители видят
                1–14 января при первой загрузке главной в новой сессии). */}
            <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="ny-sweep-preview-block">
              <AButton
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => window.open("/?ny_sweep=preview", "_blank", "noopener")}
                data-testid="ny-sweep-preview"
              >
                Проверить эффект «С новым годом»
              </AButton>
              <span className="text-xs text-[var(--color-muted)]">
                Откроет главную в новой вкладке: волна в цветах сайта и надпись «С новым годом» — ровно то, что увидят посетители при первой загрузке 1–14 января, когда таймер досчитал до конца.
              </span>
            </div>
          </div>

          {/* Task 183: «продажи подарков завершены» — сезон закрыт.
              Кнопки «В корзину» витрины остаются на местах, но гаснут
              (затемнённый серый вид), а клик по ним вместо добавления
              всплывает блобом «продажи закончились». Текст блоба правится
              в «Текст на страницах» → ключ sales_closed_blob. */}
          <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4" data-testid="toggle-sales-closed">
            <label className="flex cursor-pointer items-center gap-3">
              <ACheckbox
                checked={form.sales_disabled === "1"}
                onChange={(e) =>
                  setField("sales_disabled", e.target.checked ? "1" : "0")
                }
                className="accent-[var(--color-primary)]"
              />
              <span className="text-sm font-medium text-[var(--color-heading)]">
                Продажи подарков завершены (сезон закрыт)
              </span>
            </label>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Сезон покупки подарков заканчивается — включите на время межсезонья. Все кнопки «В корзину» на сайте останутся на местах, но станут серыми и неактивными; при клике из кнопки всплывает сообщение «Продажи подарков закончились». Снимите галочку — продажи вернутся без пересборки сайта.
            </p>
          </div>

          {/* Task 141: быстрый просмотр из каталога */}
          <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4" data-testid="toggle-quickview">
            <label className="flex cursor-pointer items-center gap-3">
              <ACheckbox
                checked={form.quick_view_enabled === "1"}
                onChange={(e) =>
                  setField("quick_view_enabled", e.target.checked ? "1" : "0")
                }
                className="accent-[var(--color-primary)]"
              />
              <span className="text-sm font-medium text-[var(--color-heading)]">
                Быстрый просмотр товара в каталоге
              </span>
            </label>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Кнопка-глаз на карточке открывает компактную модалку: фото, цена, «В корзину» — без перехода в карточку товара. Полная карточка остаётся по кнопке «Перейти».
            </p>
          </div>

          {/* Task 146: блок фабрик из галереи (шорткод) */}
          <div className="mt-4 rounded-lg border border-[var(--color-border)] p-4" data-testid="settings-brands-gallery">
            <label className="mb-2 block text-sm font-medium text-[var(--color-heading)]">
              Блок «Конфеты от фабрик» — галерея логотипов
            </label>
            <AInput
              type="text"
              value={form.brands_gallery ?? ""}
              onChange={(e) => setField("brands_gallery", e.target.value)}
              placeholder="[gallery fabriki]"
            />
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Вставьте шорткод галереи из раздела «Файлы → Галерея» (скопировать можно там же, на вкладке). Пусто — работает галерея по умолчанию «fabriki», а если её нет — встроенный набор логотипов. Логотипы правятся в «Файлы → Галерея», пересборка сайта не нужна.
            </p>
          </div>
        </div>
      </div>

      {/* ── Task 174: появление попапов — ОДИН эффект на сайт (радио) ── */}
      <div
        className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6"
        data-testid="popup-effect-section"
      >
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Появление попапов
        </h2>
        <p className="-mt-2 text-sm text-[var(--color-muted)]">
          Анимация, с которой всплывают окна на сайте (скидки/доставка/оплата, каталоги PDF).
          Включён может быть ТОЛЬКО один эффект — отметьте его в списке или выключите совсем.
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {POPUP_FX_OPTIONS.map((o) => (
            <label
              key={o.key}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition ${
                (form.popup_effect || "gum") === o.key
                  ? "border-[var(--color-primary)] bg-[var(--color-bg-soft)]"
                  : "border-[var(--color-border)] hover:border-[var(--color-primary)]"
              }`}
            >
              <input
                type="radio"
                name="popup_effect"
                value={o.key}
                checked={(form.popup_effect || "gum") === o.key}
                onChange={() => setField("popup_effect", o.key)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]"
                data-testid={`popup-effect-${o.key}`}
              />
              <span>
                <span className="block text-sm font-medium text-[var(--color-heading)]">
                  {o.name}
                </span>
                <span className="block text-xs text-[var(--color-muted)]">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <AButton
            type="button"
            onClick={() => setFxPreviewOpen(true)}
            variant="secondary"
            size="sm"
          >
            Показать пример
          </AButton>
          <span className="text-xs text-[var(--color-muted)]">
            Пример откроется с эффектом из списка — даже если ещё не сохранили.
          </span>
        </div>
        {/* Превью: эффект берётся из формы; live=false — без refetch сохранённого */}
        <PopupFx effect={parsePopupFx(form.popup_effect || "gum")} live={false} />
        <Modal
          open={fxPreviewOpen}
          onClose={() => setFxPreviewOpen(false)}
          title="Так всплывут окна на сайте"
        >
          <p>
            Это пример выбранной анимации появления. Если нравится — нажмите «Сохранить»,
            и все попапы на сайте станут появляться так же.
          </p>
          <p className="mt-2 text-xs text-[var(--color-muted)]">
            Включён может быть только один эффект: выбор в списке — радио, бэкенд тоже
            принимает одно значение из белого списка.
          </p>
        </Modal>
      </div>

      {/* ── Витрина: снегопад ── */}
      <div className="space-y-6 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Снегопад
        </h2>

        <label className="flex cursor-pointer items-center gap-3">
          <ACheckbox
            checked={form.snow_enabled === "1"}
            onChange={(e) =>
              setField("snow_enabled", e.target.checked ? "1" : "0")
            }
            className="accent-[var(--color-primary)]"
          />
          <span className="text-sm font-medium text-[var(--color-heading)]">
            Падающий снег в Hero-блоке на главной
          </span>
        </label>
        <p className="-mt-4 text-xs text-[var(--color-muted)]">
          Снежинки падают только внутри главного экрана (Hero) — как на оригинальном сайте. У каждой снежинки случайная прозрачность (0.35–0.9) и размер — снег падает будто на разных слоях.
        </p>

        {form.snow_enabled === "1" && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className={labelCls}>
                  Плотность (компьютеры) — {Math.max(0, Math.min(500, parseInt(form.snow_count || "0", 10) || 0))} снежинок
                </label>
                <input
                  type="range"
                  min={0}
                  max={300}
                  step={10}
                  value={parseInt(form.snow_count || "0", 10) || 0}
                  onChange={(e) => setField("snow_count", e.target.value)}
                  className="w-full accent-[var(--color-primary)]"
                />
                <p className="mt-1 text-xs text-[var(--color-muted)]">Экран ≥ 768px. В оригинале — 110. Максимум — 500.</p>
              </div>
              <div>
                <label className={labelCls}>
                  Плотность (телефоны) — {Math.max(0, Math.min(500, parseInt(form.snow_count_mobile || "0", 10) || 0))} снежинок
                </label>
                <input
                  type="range"
                  min={0}
                  max={300}
                  step={10}
                  value={parseInt(form.snow_count_mobile || "0", 10) || 0}
                  onChange={(e) => setField("snow_count_mobile", e.target.value)}
                  className="w-full accent-[var(--color-primary)]"
                />
                <p className="mt-1 text-xs text-[var(--color-muted)]">Экран уже 768px — задаётся отдельно, у телефонов экран меньше. По умолчанию 60.</p>
              </div>
              <div>
                <label className={labelCls}>
                  Скорость — {(parseFloat(form.snow_speed || "0") || 0).toFixed(1)}
                </label>
                <input
                  type="range"
                  min={0.1}
                  max={8}
                  step={0.1}
                  value={parseFloat(form.snow_speed || "0") || 0.5}
                  onChange={(e) => setField("snow_speed", e.target.value)}
                  className="w-full accent-[var(--color-primary)]"
                />
                <p className="mt-1 text-xs text-[var(--color-muted)]">В оригинале — 0.5. Больше = быстрее падают.</p>
              </div>
              <div>
                <label className={labelCls}>
                  Размер — {Math.max(4, Math.min(120, parseInt(form.snow_size || "0", 10) || 31))} px
                </label>
                <input
                  type="range"
                  min={6}
                  max={80}
                  step={1}
                  value={parseInt(form.snow_size || "0", 10) || 31}
                  onChange={(e) => setField("snow_size", e.target.value)}
                  className="w-full accent-[var(--color-primary)]"
                />
                <p className="mt-1 text-xs text-[var(--color-muted)]">
                  Базовый размер; фактический у каждой снежинки — 40–160% от него. В оригинале — 31.
                </p>
              </div>
              <div>
                <label className={labelCls}>Цвет снежинок</label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={/^#[0-9a-fA-F]{6}$/.test(form.snow_color || "") ? form.snow_color : "#f5f5f5"}
                    onChange={(e) => setField("snow_color", e.target.value.toUpperCase())}
                    className="h-9 w-12 cursor-pointer rounded-md border border-[var(--color-border)] bg-[var(--color-card)] p-1"
                    aria-label="Цвет снежинок"
                  />
                  <AInput
                    type="text"
                    value={form.snow_color}
                    onChange={(e) => setField("snow_color", e.target.value)}
                    placeholder="#f5f5f5"
                  />
                </div>
                <p className="mt-1 text-xs text-[var(--color-muted)]">
                  В оригинале — #f5f5f5. На светлом фоне виднее тёмные/цветные оттенки (например #9ecff7).
                </p>
              </div>
            </div>

            {/* Своя SVG-снежинка */}
            <div>
              <label className={labelCls}>Снежинка</label>
              <div className="flex items-start gap-4">
                <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border)] bg-[#3a4a5a]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.snow_flake.trim() || DEFAULT_FLAKE_DATA}
                    alt="Текущая снежинка"
                    className="h-full w-full object-contain p-1"
                  />
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <label className="inline-flex cursor-pointer items-center rounded-[var(--radius-btn)] border-2 border-[var(--color-primary)] px-4 py-1.5 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white">
                      {uploadingFlake ? "Загружаем…" : "Загрузить свою SVG"}
                      <input
                        type="file"
                        accept="image/svg+xml,.svg"
                        className="hidden"
                        disabled={uploadingFlake}
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file) return;
                          const url = await upload("snowflake", file);
                          if (url) setField("snow_flake", url);
                        }}
                      />
                    </label>
                    {form.snow_flake.trim() !== "" && (
                      <AButton
                        type="button"
                        onClick={() => setField("snow_flake", "")}
                        variant="secondary"
                        size="sm"
                      >
                        Вернуть стандартную
                      </AButton>
                    )}
                  </div>
                  <AInput
                    type="text"
                    value={form.snow_flake}
                    onChange={(e) => setField("snow_flake", e.target.value)}
                    placeholder="/uploads/snowflake/… или https://…"
                  />
                  <p className="text-xs text-[var(--color-muted)]">
                    Пусто = встроенная снежинка (как в оригинале). Свою можно загрузить SVG-файлом (до 1 МБ) или указать ссылку.
                  </p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      {/* ── Task 132: генеративный PDF — обложка и финальная страница ── */}
      <div className="space-y-5 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          PDF по подаркам
        </h2>
        <p className="-mt-2 text-sm text-[var(--color-muted)]">
          Страницы для PDF, который собирается в разделе «Товары»: выделите подарки →
          «Сформировать PDF». Обложка станет первой страницей, финал — последней,
          между ними — карточки подарков (фото, название, цена). Пусто = сразу карточки.
        </p>
        <PdfCoverRow
          testId="pdf-cover-first"
          title="Обложка (первая страница)"
          hint="Например, заставка «Новогодние подарки». Картинка вписывается в лист А4 целиком, без обрезки."
          value={form.pdf_cover_first}
          uploading={uploadingPdfPage}
          onUpload={async (file) => {
            const url = await upload("pdf-page", file);
            if (url) setField("pdf_cover_first", url);
          }}
          onChange={(u) => setField("pdf_cover_first", u)}
        />
        <PdfCoverRow
          testId="pdf-cover-last"
          title="Последняя страница"
          hint="Например, контакты и условия заказа. Пусто = последней страницы нет."
          value={form.pdf_cover_last}
          uploading={uploadingPdfPage}
          onUpload={async (file) => {
            const url = await upload("pdf-page", file);
            if (url) setField("pdf_cover_last", url);
          }}
          onChange={(u) => setField("pdf_cover_last", u)}
        />
      </div>

      {/* ── Сохранение витринных настроек ── */}
      <div className="lg:col-span-2">
        {error && (
          <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
        <div className="flex items-center gap-3">
          <AButton
            type="submit"
            disabled={saving}
            variant="primary"
            size="md"
            data-testid="save-shop"
          >
            {saving ? "Сохраняем…" : "Сохранить витрину"}
          </AButton>
          {savedAt && (
            <span className="text-sm text-green-700">✓ Сохранено в {savedAt}</span>
          )}
        </div>
      </div>
    </form>
  );
}
