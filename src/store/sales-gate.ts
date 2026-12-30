"use client";

import { create } from "zustand";

/* ============================================================
   Task 183: «продажи подарков завершены» — живой флаг витрины.

   Владелец ставит галочку в админке (Настройки → Витрина →
   «Продажи подарков завершены»), после чего все кнопки
   «В корзину» на сайте остаются на местах, но гаснут
   (затемнённый серый вид), а клик по ним вместо добавления
   в корзину всплывает блобом «продажи закончились».

   Сайт — статический экспорт: флаг запекается в HTML при
   сборке, поэтому кнопки после монтирования сверяют его
   с /api/settings/public (no-store) — как снегопад в Hero
   и шаблон карточки в каталоге. Пока API не ответил или
   недоступен, продажи считаются работающими (дефолт).
   ============================================================ */

interface SalesGateState {
  /** true = сезон закрыт, кнопки «В корзину» гаснут */
  disabled: boolean;
  /** живой флаг уже сверён с API (для отладки/тестов) */
  ready: boolean;
  /** подтянуть свежее значение с API (один раз на загрузку страницы) */
  init: () => Promise<void>;
}

let started = false;

export const useSalesGate = create<SalesGateState>()((set) => ({
  disabled: false,
  ready: false,
  init: async () => {
    if (started) return; // один fetch на загрузку страницы, сколько бы кнопок ни было
    started = true;
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const res = await fetch(`${apiUrl}/settings/public`, { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as { data?: { sales_disabled?: boolean } };
      set({
        disabled: json?.data?.sales_disabled === true,
        ready: true,
      });
    } catch {
      /* сеть недоступна — продажи считаются работающими */
    }
  },
}));

/** Хук для кнопок: подписка на флаг + гарантированный старт сверки с API. */
export function salesGateInit(): void {
  void useSalesGate.getState().init();
}
