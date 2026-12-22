"use client";

/* Оформление админки: «Стекло» (Liquid Glass) и «Классика» (Task 176).
 *
 * Новый дизайн построен на библиотеке liquid-glass (стеклянные
 * WebGL2-компоненты, MIT — скопирована verbatim в
 * src/components/liquid-glass; CSS-скин стекла поверх всех панелей
 * живёт в globals.css, раздел `data-admin-ui="glass"`).
 *
 * Выбор дизайна хранится в localStorage «admin_ui_theme» и применяется
 * атрибутом data-admin-ui="glass|classic" на <html> — той же схемой,
 * что и тёмная тема (ThemeToggle):
 *  - ДО первой отрисовки атрибут ставит инлайн-скрипт в корневом
 *    layout (ADMIN_UI_NOFLASH_SCRIPT, без вспышки старого вида);
 *  - при клиентской навигации порядок наводит AdminUiThemeSync
 *    (витрина атрибут не получает);
 *  - переключатель в сайдбаре — AdminUiThemeToggle (под всеми
 *    пунктами меню), состояние — хук useAdminUiTheme.
 */

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";

export type AdminUiTheme = "glass" | "classic";

export const ADMIN_UI_STORAGE_KEY = "admin_ui_theme";
export const ADMIN_UI_ATTR = "data-admin-ui";

/** Применяет выбранный дизайн к <html> (только клиент). */
export function applyAdminUiTheme(theme: AdminUiTheme) {
  document.documentElement.setAttribute(ADMIN_UI_ATTR, theme);
}

/** Читает сохранённый выбор (localStorage); нет/битый — «стекло». */
export function readAdminUiTheme(): AdminUiTheme {
  try {
    const saved = localStorage.getItem(ADMIN_UI_STORAGE_KEY);
    return saved === "classic" ? "classic" : "glass";
  } catch {
    /* приватный режим без localStorage — стекло по умолчанию */
    return "glass";
  }
}

/**
 * Синхронизатор дизайна по маршруту (в корневом layout, рядом с
 * AdminThemeSync): /admin/* — атрибут из localStorage, витрина —
 * атрибут снимается (скин стекла не должен уезжать на витрину).
 */
export function AdminUiThemeSync() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname.startsWith("/admin")) {
      applyAdminUiTheme(readAdminUiTheme());
    } else if (document.documentElement.hasAttribute(ADMIN_UI_ATTR)) {
      document.documentElement.removeAttribute(ADMIN_UI_ATTR);
    }
  }, [pathname]);
  return null;
}

/** Хук для admin-оболочки: [текущий дизайн, переключить]. */
export function useAdminUiTheme(): [
  AdminUiTheme,
  (next: AdminUiTheme) => void,
] {
  const [theme, setTheme] = useState<AdminUiTheme>("glass");

  /* Начальное значение — из localStorage (инлайн-скрипт уже применил
   * атрибут, здесь только синхронизируем состояние). set — в
   * микротаске: react-hooks/set-state-in-effect запрещает синхронный. */
  useEffect(() => {
    Promise.resolve().then(() => setTheme(readAdminUiTheme()));
  }, []);

  function change(next: AdminUiTheme) {
    setTheme(next);
    applyAdminUiTheme(next);
    try {
      localStorage.setItem(ADMIN_UI_STORAGE_KEY, next);
    } catch {
      /* не критично — дизайн просто не сохранится до перезагрузки */
    }
  }

  return [theme, change];
}

/* Инлайн-скрипт для корневого layout: ставит атрибут ДО первой
 * отрисовки, чтобы выбранный дизайн не мигал другим. Ошибки молча
 * глотаются. */
export const ADMIN_UI_NOFLASH_SCRIPT = `try{if(location.pathname.indexOf('/admin')===0){var t=localStorage.getItem('${ADMIN_UI_STORAGE_KEY}');document.documentElement.setAttribute('${ADMIN_UI_ATTR}',t==='classic'?'classic':'glass')}}catch(e){}`;
