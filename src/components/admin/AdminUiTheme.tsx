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

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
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

/* ============================================================
 * Task 177: контекст оформления для стеклянных адаптеров.
 *
 * Адаптеры glass-kit (AButton/AInput/ASelect/…) должны знать два
 * состояния: выбранное оформление («стекло»/«классика») и тёмную
 * тему (контролы liquid-glass — Switch/Checkbox — принимают
 * явный проп theme; сам они видят только [data-theme]/.dark,
 * которых в админке нет — тут data-admin-theme на <html>).
 *
 * Провайдер ставится в admin-layout и оборачивает ВСЕ страницы
 * админки (включая страницу входа); тёмная тема следится за
 * атрибутом data-admin-theme через MutationObserver — переключение
 * ThemeToggle мгновенно доезжает до контролов.
 * ============================================================ */

interface AdminUiState {
  /** Выбранное оформление: «glass» — рисуем контролы liquid-glass. */
  uiTheme: AdminUiTheme;
  /** Тёмная тема админки (data-admin-theme="dark" на <html>). */
  dark: boolean;
}

const AdminUiContext = createContext<AdminUiState>({
  uiTheme: "glass",
  dark: false,
});

/** Провайдер контекста оформления (admin-layout). */
export function AdminUiProvider({
  uiTheme,
  children,
}: {
  uiTheme: AdminUiTheme;
  children: React.ReactNode;
}) {
  /* Тёмная тема — из атрибута + слежение за его сменой (ThemeToggle). */
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const sync = () =>
      setDark(root.getAttribute("data-admin-theme") === "dark");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, { attributes: true, attributeFilter: ["data-admin-theme"] });
    return () => observer.disconnect();
  }, []);

  const value = useMemo(() => ({ uiTheme, dark }), [uiTheme, dark]);
  return <AdminUiContext.Provider value={value}>{children}</AdminUiContext.Provider>;
}

/**
 * Читает контекст оформления. Вне провайдера (всплеск до монтирования
 * провайдера) — safely: стекло + светлая, консистентно с дефолтами.
 */
export function useAdminUi(): AdminUiState {
  return useContext(AdminUiContext);
}

/* Инлайн-скрипт для корневого layout: ставит атрибут ДО первой
 * отрисовки, чтобы выбранный дизайн не мигал другим. Ошибки молча
 * глотаются. */
export const ADMIN_UI_NOFLASH_SCRIPT = `try{if(location.pathname.indexOf('/admin')===0){var t=localStorage.getItem('${ADMIN_UI_STORAGE_KEY}');document.documentElement.setAttribute('${ADMIN_UI_ATTR}',t==='classic'?'classic':'glass')}}catch(e){}`;
