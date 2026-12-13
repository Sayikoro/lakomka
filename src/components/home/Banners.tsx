"use client";

/* Баннеры/акции на главной (Task 163 п.25).
 *
 * Начальная отрисовка — снимок с сервера (запекается при сборке),
 * после монтирования подтягиваем живой /api/banners — владелец меняет
 * баннеры в админке, на витрине они появляются после F5 без пересборки.
 *
 * Блок честно исчезает, если активных баннеров нет (период закончился
 * или все выключены) — пустой полосы на главной не остаётся.
 */

import Image from "next/image";
import { useEffect, useState } from "react";
import { fetchBannersLive, type BannerItem } from "@/lib/banners";

export function Banners({ initialItems }: { initialItems: BannerItem[] }) {
  const [items, setItems] = useState<BannerItem[]>(initialItems);

  useEffect(() => {
    let alive = true;
    /* Микротаск: синхронный setState в эффекте — react-hooks/set-state-in-effect */
    void Promise.resolve().then(async () => {
      try {
        const live = await fetchBannersLive("home_top");
        if (alive && live.length > 0) setItems(live);
      } catch {
        /* остаёмся на запечённом снимке */
      }
    });
    return () => {
      alive = false;
    };
  }, []);

  if (items.length === 0) return null;

  return (
    <section
      data-testid="home-banners"
      aria-label="Акции и баннеры"
      className="mx-auto max-w-[1200px] px-4 pt-6"
    >
      <div
        className={`grid gap-4 ${
          items.length > 1 ? "sm:grid-cols-2" : "grid-cols-1"
        }`}
      >
        {items.slice(0, 4).map((b) => {
          const inner = (
            <span className="relative block aspect-[6/1] w-full overflow-hidden rounded-2xl bg-[var(--color-bg-soft)] sm:aspect-[8/2]">
              <Image
                src={b.image_url}
                alt={b.title || "Баннер акции"}
                fill
                sizes="(max-width: 640px) 100vw, 600px"
                className="object-cover"
              />
            </span>
          );
          return b.link_url ? (
            <a
              key={b.id}
              href={b.link_url}
              target={b.link_url.startsWith("http") ? "_blank" : undefined}
              rel={b.link_url.startsWith("http") ? "noopener noreferrer" : undefined}
              className="block transition-opacity hover:opacity-95"
            >
              {inner}
            </a>
          ) : (
            <div key={b.id}>{inner}</div>
          );
        })}
      </div>
    </section>
  );
}
