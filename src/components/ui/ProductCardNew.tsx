"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { formatPrice } from "@/lib/utils";
import { useCart } from "@/store/cart";
import { useSalesGate, salesGateInit } from "@/store/sales-gate";
import { useSalesBlob, SalesBubble } from "@/components/ui/SalesBlob";
import { SmartImg } from "@/components/ui/SmartImg";
import { useT } from "@/components/texts/TextsProvider";
import type { Product, ProductMedia } from "@/lib/types";

/* ============================================================
   Новая карточка товара (белая, карусель-кроссфейд + точки).
   Слайды = всё медиа товара в порядке сортировки: фото + видео
   (локальные видео проигрываются прямо в слайде, внешние —
   YouTube/VK — открываются в карточке товара по клику).
   Перелистывание — кликом по картинке (следующий слайд) и
   горизонтальным свайпом. Смена слайда — кроссфейд на месте:
   картинка никуда не «уезжает» за пределы карточки. Колесо
   мыши и вертикальный свайп над картинкой всегда скроллят
   страницу, ничего не «замирает».
   ============================================================ */

interface Props {
  product: Product;
  className?: string;
  /** Показывать видео-слайды в карточке. Выключается галочкой в админке
      (Настройки → «Показывать видео в карточках каталога»): когда товаров
      с видео много, страница каталога грузится тяжело — без флага карточки
      показывают только фото. */
  showVideos?: boolean;
  /** Task 141: быстрый просмотр — задан, значит на картинке появляется
      кнопка-глаз (на телефоне видна всегда, на десктопе — по наведению).
      Клик открывает модалку (обрабатывает родитель CatalogClient). */
  onQuickView?: (product: Product) => void;
}

function isLocalVideo(url: string): boolean {
  return url.startsWith("/uploads/") || /\.(mp4|webm)(\?|$)/i.test(url);
}

/** Локальное видео-слайд с прелоадером: спиннер, пока кадры не готовы к показу.
 *  Task 138: preload="none" + poster — браузер НЕ качает видео, пока слайд
 *  не стал активным (play() запускает загрузку). Раньше кадры префетчились
 *  метаданными и Safari/Chrome качали каждый видео-слайд всех карточек сразу
 *  при открытии каталога — мегабайты впустую. Пока видео не играет,
 *  показывается постер (фото товара) вместо чёрного квадрата. */
function SlideVideo({
  url,
  poster,
  registerRef,
  className,
}: {
  url: string;
  poster: string | null;
  registerRef: (el: HTMLVideoElement | null) => void;
  className: string;
}) {
  const [ready, setReady] = useState(false);
  const ref = useRef<HTMLVideoElement | null>(null);

  /* Видео из кеша может быть готово до монтирования — проверяем readyState в ref-колбэке */
  const attachVideo = (el: HTMLVideoElement | null) => {
    ref.current = el;
    registerRef(el);
    if (el && el.readyState >= 3) setReady(true);
  };

  /* Страховка: зависшая загрузка не должна оставлять спиннер навсегда */
  useEffect(() => {
    if (ready) return;
    const t = window.setTimeout(() => setReady(true), 8000);
    return () => window.clearTimeout(t);
  }, [ready, url]);

  return (
    <span className="relative block h-full w-full">
      <video
        ref={attachVideo}
        src={url}
        poster={poster ?? undefined}
        muted
        loop
        playsInline
        preload="none"
        onLoadedData={() => setReady(true)}
        onCanPlay={() => setReady(true)}
        onError={() => setReady(true)}
        className={className}
      />
      {!ready && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center"
        >
          <span className="h-8 w-8 animate-spin rounded-full border-[3px] border-white/35 border-t-white/90" />
        </span>
      )}
    </span>
  );
}

export function ProductCardNew({
  product,
  className = "",
  showVideos = true,
  onQuickView,
}: Props) {
  const add = useCart((s) => s.add);
  const t = useT();
  const [added, setAdded] = useState(false);

  /* Task 183: сезон закрыт? Живой флаг с /api/settings/public — на статике
     значение запекается при сборке, после монтирования сверяется с API. */
  const salesOff = useSalesGate((s) => s.disabled);
  useEffect(() => {
    salesGateInit();
  }, []);
  /* Блоб «продажи закончились» — всплывает из кнопки вместо добавления */
  const { visible: blobVisible, pop: blobPop } = useSalesBlob();

  const href = `/product/${product.slug}`;

  const quickAdd = (e: React.MouseEvent) => {
    e.stopPropagation(); // не открывать карточку товара
    /* Task 183: сезон закрыт — кнопка гаснет, но клик не уходит в пустоту:
       из неё всплывает блоб с сообщением о завершении продаж */
    if (salesOff) {
      blobPop();
      return;
    }
    add(product, 1);
    setAdded(true);
    window.setTimeout(() => setAdded(false), 1400);
  };

  const media: ProductMedia[] = useMemo(
    () =>
      [...product.media]
        .sort((a, b) => a.sort_order - b.sort_order)
        .filter((m) => showVideos || m.type !== "video"),
    [product.media, showVideos]
  );

  const posterUrl = useMemo(
    () => media.find((m) => m.type === "image")?.url ?? null,
    [media]
  );

  const videoRefs = useRef<Map<number, HTMLVideoElement>>(new Map());
  /* Свайп: ref живёт ТОЛЬКО пока палец/кнопка прижаты. Раньше ref не
     сбрасывался по pointerup — после обычного клика курсор оставался
     внутри карточки, и дальнейшее движение мыши на 40px от СТАРОЙ
     точки нажатия перелистывало слайд без всякого клика (Task 95). */
  const swipeRef = useRef<{ x: number; y: number; consumed: boolean } | null>(
    null
  );
  const [active, setActive] = useState(0);

  const count = media.length;

  const hasDiscount =
    product.old_price_kopecks &&
    product.old_price_kopecks > product.price_kopecks;

  // Видео играет только на активном слайде
  useEffect(() => {
    videoRefs.current.forEach((video, i) => {
      if (i === active) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    });
  }, [active]);

  const goTo = useCallback((i: number) => setActive(i), []);
  const nextSlide = useCallback(
    () => setActive((cur) => (count ? (cur + 1) % count : 0)),
    [count]
  );
  const prevSlide = useCallback(
    () => setActive((cur) => (count ? (cur - 1 + count) % count : 0)),
    [count]
  );


  return (
    <div className={`flex max-w-[calc(100vw-2rem)] ${className}`}>
      <article
        onClick={(e) => {
          if ((e.target as HTMLElement).closest("a, button")) return;
          (e.currentTarget.querySelector("a") as HTMLAnchorElement | null)?.click();
        }}
        className="group relative flex w-full max-w-full cursor-pointer flex-col gap-3 rounded-3xl bg-white p-1 [-webkit-tap-highlight-color:transparent]"
        style={{
          boxShadow:
            "0 0 0 1px hsl(0 0% 0% / 0.07), 0 4px 12px -4px hsl(0 0% 0% / 0.15)",
        }}
      >
        {/* ── Карусель медиа (кроссфейд, без выезда за карточку) + точки ── */}
        {/* Рамка 1:1 — фото не обрезаются; внутри отступ 10px (p-[10px] на img с object-contain) */}
        <div className="relative w-full" style={{ aspectRatio: "1 / 1" }}>
          <div
            className={
              "relative h-full w-full overflow-hidden rounded-[20px] [touch-action:pan-y] " +
              (count > 1 ? "cursor-pointer" : "")
            }
            onPointerDown={(e) => {
              swipeRef.current = { x: e.clientX, y: e.clientY, consumed: false };
            }}
            onPointerMove={(e) => {
              const s = swipeRef.current;
              if (!s || s.consumed) return;
              /* Мышь без прижатой кнопки — это просто наведение,
                 никак не свайп (страховка от «застрявшего» ref) */
              if (e.pointerType === "mouse" && e.buttons === 0) {
                swipeRef.current = null;
                return;
              }
              const dx = e.clientX - s.x;
              const dy = e.clientY - s.y;
              if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                s.consumed = true;
                if (dx < 0) nextSlide();
                else prevSlide();
              }
            }}
            onPointerUp={() => {
              swipeRef.current = null;
            }}
            onPointerLeave={() => {
              swipeRef.current = null;
            }}
            onPointerCancel={() => {
              swipeRef.current = null;
            }}
            onClick={(e) => {
              if (swipeRef.current?.consumed) return; // это был свайп, не клик
              if (count > 1) {
                e.stopPropagation(); // не открывать карточку товара
                nextSlide();
              }
              // Один слайд — клик открывает товар (обрабатывает article)
            }}
          >
            {count === 0 && (
              <div className="flex h-full w-full items-center justify-center bg-[var(--color-bg-soft)] text-[var(--color-muted)]">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d="M8 5v14l11-7z" />
                </svg>
              </div>
            )}

            {media.map((m, i) => (
              <div
                /* Task 138: ключ — по URL, не по id из БД. Идентификаторы медиа
                   в dev-БД сборки и на проде расходятся (перезаливки файлов),
                   и при подмене запечённых данных живыми с /api/products все
                   слайды перемонтировались: картинки гасли в скелетон и
                   проявлялись заново — «все картинки моргают» после загрузки. */
                key={`${m.type}-${m.url}`}
                aria-hidden={i !== active}
                className="absolute inset-0 transition-opacity duration-300 ease-out"
                style={{
                  opacity: i === active ? 1 : 0,
                  pointerEvents: i === active ? "auto" : "none",
                }}
              >
                {m.type === "image" ? (
                  <SmartImg
                    src={m.url}
                    alt={i === active ? product.name : ""}
                    draggable={false}
                    loading={i === 0 ? "eager" : "lazy"}
                    skeletonClassName="rounded-[20px] bg-white"
                    className="h-full w-full select-none rounded-[20px] bg-white object-contain p-[10px]"
                  />
                ) : isLocalVideo(m.url) ? (
                  <SlideVideo
                    url={m.url}
                    poster={posterUrl}
                    registerRef={(el) => {
                      if (el) videoRefs.current.set(i, el);
                      else videoRefs.current.delete(i);
                    }}
                    className="h-full w-full select-none rounded-[20px] bg-black object-cover"
                  />
                ) : (
                  /* Внешнее видео (YouTube/VK/Rutube) — постер с кнопкой, внутри карточки товара */
                  <div className="relative h-full w-full select-none rounded-[20px] bg-[var(--color-bg-soft)]">
                    {posterUrl && (
                      <SmartImg
                        src={posterUrl}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        skeletonClassName="rounded-[20px]"
                        className="h-full w-full object-cover opacity-90"
                      />
                    )}
                    <span className="absolute inset-0 flex items-center justify-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white shadow-lg">
                        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                          <path d="M8 5v14l11-7z" />
                        </svg>
                      </span>
                    </span>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Task 141: кнопка быстрого просмотра — глаз в правом верхнем углу
              картинки. На телефоне/планшете видна всегда, на десктопе
              проявляется при наведении на карточку. */}
          {onQuickView && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onQuickView(product);
              }}
              aria-label={`Быстрый просмотр «${product.name}»`}
              title="Быстрый просмотр"
              data-testid="quick-view-btn"
              className="absolute right-2 top-2 z-20 grid h-9 w-9 cursor-pointer place-items-center rounded-full bg-white/95 text-[#3a3a3a] shadow-md outline-none transition-all duration-150 ease-out hover:bg-white hover:text-[var(--color-primary)] focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            </button>
          )}

          {count > 1 && (
            <div
              role="tablist"
              aria-label="Слайды товара"
              className="absolute left-1/2 top-[calc(100%+6px)] z-10 flex h-3.5 -translate-x-1/2 items-center justify-center gap-1.5"
            >
              {media.map((_, i) => {
                const isActive = i === active;
                return (
                  <button
                    key={i}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    aria-label={`Слайд ${i + 1} из ${count}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      goTo(i);
                    }}
                    className={
                      "h-1.5 shrink-0 cursor-pointer rounded-full border-0 p-0 outline-none transition-all duration-300 ease-out " +
                      "focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-white " +
                      (isActive
                        ? "w-6 bg-[var(--color-primary)]"
                        : "w-1.5 bg-black/20 hover:bg-black/40")
                    }
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* ── Название после картинки; при слайдах — отступ под точки карусели
            (они абсолютные, 6..20px ниже картинки и «срезали» верхушки ё/ц) ── */}
        <div className={count > 1 ? "px-2.5 pt-5" : "px-2.5 pt-3"}>
          <h2
            className="m-0 leading-[1.1] tracking-[-0.16px]"
            /* инлайном — глобальное правило h1..h6 в globals.css перебивает утилиты Tailwind 4 */
            style={{ color: "#3a3a3a", lineHeight: 1.1 }}
          >
            {product.manufacturer && (
              <span className="block text-[9px] sm:text-[10px] font-extrabold uppercase text-[#7a7a7a]">
                {product.manufacturer}
              </span>
            )}
            <span className="block line-clamp-2 break-words text-[10px] sm:text-[12px] lg:text-[14px]">{product.name}</span>
          </h2>
        </div>

        {/* ── Цена слева, справа две круглые кнопки одного размера:
                «Перейти» (стрелка, как раньше) и «в корзину» ── */}
        <div className="mt-auto flex items-center gap-1 px-2 pb-2.5 pt-1 sm:gap-2.5 sm:px-2.5">
          <p className="m-0 text-[1rem] font-light leading-tight tracking-[-0.24px] text-[#4b4f58] sm:text-[1.2rem]">
            {formatPrice(product.price_kopecks)}
            {hasDiscount && (
              <span className="block text-[13px] leading-tight text-[#9a9a99] line-through sm:ml-2 sm:inline sm:text-sm">
                {formatPrice(product.old_price_kopecks!)}
              </span>
            )}
          </p>

          {/* Перейти в карточку товара — та же круглая кнопка со стрелкой, что была раньше */}
          <Link
            href={href}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Открыть «${product.name}»`}
            title="Перейти"
            className="group/btn relative ml-auto grid aspect-square h-full max-h-[36px] shrink-0 place-items-end overflow-hidden rounded-full bg-[var(--color-primary)] text-white no-underline outline-none transition-[background] duration-150 ease-out hover:bg-[var(--color-primary-hover)] sm:max-h-[44px]"
          >
            <span className="grid h-full w-[200%] grid-cols-2 place-items-center transition-transform duration-150 ease-out group-hover/btn:translate-x-1/2">
              <svg
                viewBox="0 0 16 16"
                className="w-1/2 opacity-80 transition-opacity duration-150 ease-out group-hover/btn:opacity-100"
                fill="none"
                aria-hidden
              >
                <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <svg
                viewBox="0 0 16 16"
                className="w-1/2 opacity-80 transition-opacity duration-150 ease-out group-hover/btn:opacity-100"
                fill="none"
                aria-hidden
              >
                <path d="M3 8h10M9 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </span>
            <span className="sr-only">Перейти</span>
          </Link>

          {/* Task 183: при закрытом сезоне кнопка видна, но затемнена;
              клик всплывает блобом «продажи закончились» из кнопки */}
          <span className="relative grid aspect-square h-full max-h-[36px] shrink-0 sm:max-h-[44px]">
            <button
              type="button"
              onClick={quickAdd}
              aria-label={`Добавить «${product.name}» в корзину`}
              aria-disabled={salesOff || undefined}
              title={salesOff ? t("sales_closed_blob") : "Добавить в корзину"}
              className={`group/cart relative grid h-full w-full place-items-end overflow-hidden rounded-full text-white outline-none transition-all duration-150 ease-out ${
                salesOff
                  ? "sales-off-btn bg-[var(--color-primary)]"
                  : added
                    ? "bg-[#2e9e5b] active:scale-90"
                    : "bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] active:scale-90"
              }`}
            >
            {added ? (
              <svg viewBox="0 0 24 24" className="h-5 w-5 place-self-center" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M4.5 12.5l5 5L20 7" />
              </svg>
            ) : (
              /* Корзинка «проезжает» через кнопку при наведении — как стрелка у «Перейти»:
                 лента 200% ширины сдвинута влево (place-items-end), на hover уезжает вправо */
              <span className="grid h-full w-[200%] grid-cols-2 place-items-center transition-transform duration-150 ease-out group-hover/cart:translate-x-1/2">
                <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="9" cy="20" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="17.5" cy="20" r="1.4" fill="currentColor" stroke="none" />
                  <path d="M2.5 3.5h2.2l2.5 12h11.2l2.1-8.6H6.1" />
                </svg>
                <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <circle cx="9" cy="20" r="1.4" fill="currentColor" stroke="none" />
                  <circle cx="17.5" cy="20" r="1.4" fill="currentColor" stroke="none" />
                  <path d="M2.5 3.5h2.2l2.5 12h11.2l2.1-8.6H6.1" />
                </svg>
              </span>
            )}
            <span className="sr-only">Добавить в корзину</span>
          </button>
            <SalesBubble show={blobVisible} />
          </span>
        </div>
      </article>
    </div>
  );
}
