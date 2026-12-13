/* ============================================================
   Баннеры/акции (Task 163 п.25) — клиент витринных данных.

   Баннеры ведутся в админке (раздел «Баннеры»): картинка, ссылка,
   период показа (starts_at/ends_at), порядок. Витрина получает
   активные «сейчас» через публичный GET /api/banners.

   Паттерн тот же, что у галерей: сервер при сборке запекает снимок
   (getBanners), после монтирования клиент подтягивает свежий
   (fetchBannersLive) — владелец меняет баннеры в админке, на сайте
   они появляются после F5 без пересборки.
   ============================================================ */

import { FETCH_CACHE } from "./fetch-cache";

const API_URL = process.env.PHP_API_URL ?? "http://localhost:8000/api";

export interface BannerItem {
  id: number;
  title: string;
  /** Картинка баннера (/uploads/...) */
  image_url: string;
  /** Куда ведёт клик (может быть пусто — баннер без ссылки) */
  link_url: string;
  place: string;
}

function mapBanners(items: unknown): BannerItem[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter(
      (it): it is { id: number; title?: string; image_url?: string; link_url?: string; place?: string } =>
        Boolean(it) && typeof (it as { image_url?: unknown }).image_url === "string",
    )
    .map((it) => ({
      id: Number(it.id) || 0,
      title: typeof it.title === "string" ? it.title : "",
      image_url: it.image_url ?? "",
      link_url: typeof it.link_url === "string" ? it.link_url : "",
      place: typeof it.place === "string" ? it.place : "home_top",
    }));
}

/** Серверный fetch для запекания при сборке (cache()-дружественный) */
export async function getBanners(place = "home_top"): Promise<BannerItem[]> {
  try {
    const res = await fetch(`${API_URL}/banners?place=${encodeURIComponent(place)}`, {
      cache: FETCH_CACHE,
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { items?: unknown } };
    return mapBanners(json.data?.items);
  } catch {
    return [];
  }
}

/** Живой fetch после монтирования (клиентский, no-store) */
export async function fetchBannersLive(
  place = "home_top",
  apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api"
): Promise<BannerItem[]> {
  try {
    const res = await fetch(`${apiUrl}/banners?place=${encodeURIComponent(place)}`, {
      cache: "no-store",
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { data?: { items?: unknown } };
    return mapBanners(json.data?.items);
  } catch {
    return [];
  }
}
