"use client";

import { useEffect, useState } from "react";

/* Task 167 (п.9 и п.15 из топ-50): настройки таблицы в localStorage.
 *
 * Каждая таблица со своим ключом (например «products») хранит:
 *  - density: плотность строк (comfortable/compact) — крупные каталоги
 *    удобнее читать компактно, 20-30 строк помещаются в экран;
 *  - hidden: скрытые колонки — не всем нужны «Тип»/«Остаток» каждый день.
 *
 * Один ключ на ВСЕ таблицы (lk_admin_tables = { [key]: {density, hidden} }),
 * чтобы не плодить записи localStorage. Чтение — после монтирования
 * (SSR/prerender отрисовывает значения по умолчанию), запись — в момент
 * переключения. */

export type TableDensity = "comfortable" | "compact";

export interface TablePrefsState {
  density: TableDensity;
  hidden: string[];
}

const STORAGE_KEY = "lk_admin_tables";

function readAll(): Record<string, Partial<TablePrefsState>> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object"
      ? (parsed as Record<string, Partial<TablePrefsState>>)
      : {};
  } catch {
    return {};
  }
}

function persist(
  key: string,
  patch: Partial<TablePrefsState>,
  prev: TablePrefsState,
) {
  try {
    const all = readAll();
    all[key] = { density: prev.density, hidden: prev.hidden, ...patch };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    /* приватный режим — настройки просто не сохранятся */
  }
}

export function useTablePrefs(key: string) {
  const [prefs, setPrefs] = useState<TablePrefsState>({
    density: "comfortable",
    hidden: [],
  });

  /* Читаем сохранённое после монтирования (микротаск — синхронный
   * setState в эффекте запрещён react-hooks/set-state-in-effect). */
  useEffect(() => {
    void Promise.resolve().then(() => {
      const saved = readAll()[key] ?? {};
      setPrefs({
        density: saved.density === "compact" ? "compact" : "comfortable",
        hidden: Array.isArray(saved.hidden) ? saved.hidden : [],
      });
    });
  }, [key]);

  const setDensity = (density: TableDensity) => {
    setPrefs((prev) => {
      persist(key, { density }, prev);
      return { ...prev, density };
    });
  };

  const toggleColumn = (col: string) => {
    setPrefs((prev) => {
      const hidden = prev.hidden.includes(col)
        ? prev.hidden.filter((c) => c !== col)
        : [...prev.hidden, col];
      persist(key, { hidden }, prev);
      return { ...prev, hidden };
    });
  };

  const showAllColumns = () => {
    setPrefs((prev) => {
      persist(key, { hidden: [] }, prev);
      return { ...prev, hidden: [] };
    });
  };

  return { density: prefs.density, hidden: prefs.hidden, setDensity, toggleColumn, showAllColumns };
}
