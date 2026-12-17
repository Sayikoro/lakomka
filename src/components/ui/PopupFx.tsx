"use client";

/* ============================================================
   Task 174: клиентский применитель эффекта попапов.
   Ставит класс fx-pop-<key> на <html> (убирая остальные fx-pop-*).
   Живёт в layout витрины: после монтирования добирает свежее
   значение с /api/settings/public (no-store) — смена эффекта в
   админке видна на статическом сайте без пересборки (F5 достаточно),
   тот же паттерн, что у снегопада/текстов/шаблона карточки.
   В админке (Настройки → «Показать пример») используется с
   live={false}: класс ставится по значению формы ДО сохранения.
   ============================================================ */

import { useEffect } from "react";
import {
  POPUP_FX_CLASSES,
  parsePopupFx,
  popupFxClass,
  type PopupFx,
} from "@/lib/popup-fx";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "/api";

function applyFx(key: PopupFx) {
  if (typeof document === "undefined") return;
  const html = document.documentElement;
  const cls = popupFxClass(key);
  for (const c of POPUP_FX_CLASSES) {
    if (c !== cls) html.classList.remove(c);
  }
  html.classList.add(cls);
}

export function PopupFx({ effect, live = true }: { effect: PopupFx; live?: boolean }) {
  /* Проп изменился (навигация/выбор в админке) — применяем сразу */
  useEffect(() => {
    applyFx(effect);
  }, [effect]);

  /* Живое обновление: раз после монтирования сверяемся с API */
  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    fetch(`${API_URL}/settings/public`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (cancelled || !j?.data) return;
        applyFx(parsePopupFx(j.data.popup_effect));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
