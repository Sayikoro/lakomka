"use client";

/* ============================================================
   Автосохранение черновиков форм (Task 163 п.44).
 *
 * Длинный текст товара, потерянный при случайном reload или
 * вылете браузера — самый болезненный сценарий редактора. Хук
 * debounce-ит значения формы в localStorage (1.2 с после последнего
 * изменения) и возвращает найденный при монтировании черновик.
 *
 * Как пользоваться в форме:
 *   const draft = useFormDraft("lk_draft_product_17", values);
 *   // draft.hasDraft → плашка «Найден черновик от …»:
 *   //   «Восстановить» → setForm(draft.draftValues); draft.clear();
 *   //   «Отбросить»    → draft.clear();
 *   // после успешного сохранения на сервер: draft.clear();
 *
 * Перед восстановлением рекомендуется снять переданные значения
 * прямо из draft.draftValues — компонент применяет их своим
 * setState (форма знает свои поля лучше хука).
 * ============================================================ */

import { useCallback, useEffect, useRef, useState } from "react";

interface DraftState<T> {
  /** Найден черновик для восстановления (только после монтирования) */
  hasDraft: boolean;
  /** Когда черновик записан (unix ms) — для плашки «от 14:32» */
  draftSavedAt: number | null;
  /** Значения черновика (актуальны, пока hasDraft) */
  draftValues: T | null;
  /** Черновик применён/отброшен — убрать плашку и стереть хранилище */
  clear: () => void;
}

const DEBOUNCE_MS = 1200;

export function useFormDraft<T extends object>(
  key: string,
  values: T,
  options: { enabled?: boolean } = {},
): DraftState<T> {
  const { enabled = true } = options;
  const [hasDraft, setHasDraft] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<number | null>(null);
  const [draftValues, setDraftValues] = useState<T | null>(null);
  /* Значения в ref: debounce-таймер и выгрузка страницы читают свежие
     данные без пересоздания эффектов. Обновление ref — в эффекте
     (react-compiler запрещает писать в ref во время рендера). */
  const valuesRef = useRef<T>(values);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    valuesRef.current = values;
  }, [values]);

  /* Черновик читаем после монтирования (в микротаске — react-hooks v6
     запрещает синхронный setState в теле эффекта): SSR/гидратация не
     должна расходиться с localStorage. */
  useEffect(() => {
    if (!enabled) return;
    void Promise.resolve().then(() => {
      try {
        const raw = localStorage.getItem(key);
        if (!raw) return;
        const parsed = JSON.parse(raw) as { __savedAt?: number } & T;
        if (parsed && typeof parsed === "object") {
          const { __savedAt, ...rest } = parsed;
          setDraftValues(rest as T);
          setDraftSavedAt(typeof __savedAt === "number" ? __savedAt : null);
          setHasDraft(true);
        }
      } catch {
        /* битый черновик — молча игнорируем */
      }
    });
  }, [key, enabled]);

  /* Debounce-запись: значения меняются — через 1.2 с пишем в localStorage */
  useEffect(() => {
    if (!enabled) return;
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      try {
        if (valuesRef.current && typeof valuesRef.current === "object") {
          localStorage.setItem(
            key,
            JSON.stringify({ ...(valuesRef.current as object), __savedAt: Date.now() }),
          );
        }
      } catch {
        /* приватный режим без localStorage — автосохранение недоступно */
      }
    }, DEBOUNCE_MS);
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, [key, values, enabled]);

  /* Уход со страницы: ещё раз честно пишем актуальные значения */
  useEffect(() => {
    if (!enabled) return;
    const onLeave = () => {
      try {
        if (valuesRef.current && typeof valuesRef.current === "object") {
          localStorage.setItem(
            key,
            JSON.stringify({ ...(valuesRef.current as object), __savedAt: Date.now() }),
          );
        }
      } catch {
        /* не критично */
      }
    };
    window.addEventListener("pagehide", onLeave);
    return () => window.removeEventListener("pagehide", onLeave);
  }, [key, enabled]);

  const clear = useCallback(() => {
    try {
      localStorage.removeItem(key);
    } catch {
      /* не критично */
    }
    setHasDraft(false);
    setDraftValues(null);
    setDraftSavedAt(null);
  }, [key]);

  return { hasDraft, draftSavedAt, draftValues, clear };
}
