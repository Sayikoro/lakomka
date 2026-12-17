"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/* Task 167 (п.8 из топ-50): баннер «нет связи с API» + автоматическое
 * переподключение.
 *
 * Проблема: админка — клиентское приложение поверх PHP-API. Когда хостинг
 * недоступен (перегрузка, DNS, мобильный интернет), любой fetch падает
 * с сетевой ошибкой, но страницы продолжают показывать СТАРЫЕ данные
 * и «Ошибка сети» мелким текстом — владелец не понимает, что правки
 * не сохраняются.
 *
 * Решение:
 *  1. Глобальная обёртка window.fetch: сетевой сбой (fetch бросил TypeError,
 *     а не вернул ответ) на запросе к API → сигнал «связь пропала»;
 *     успешный ответ API → сигнал «связь есть». Ответы 4xx/5xx связью
 *     НЕ считаются — сервер отвечает, значит соединение есть.
 *  2. Пока связи нет — баннер внизу экрана (не перекрывает шапку и кнопки)
 *     и автопроверка каждые 10 секунд + мгновенно по событию «online».
 *     Проверка — лёгкий /auth/me (сессия из куки, без тяжёлых запросов).
 *  3. После восстановления — зелёная плашка «Связь восстановлена» на 4 с.
 *
 * Обёртка ставится ОДИН раз (флаг на window) и только наблюдает:
 * она никогда не блокирует и не изменяет запросы админки. */

const STATUS_EVENT = "lakomka-api-status";

/** Пометить связь с API пропавшей (для ручных вызовов из catch-блоков) */
export function notifyApiDown(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: { ok: false } }));
}

function apiUrlOrigin(): string {
  const url = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  try {
    return new URL(url, window.location.origin).toString();
  } catch {
    return url;
  }
}

function isApiUrl(input: RequestInfo | URL): boolean {
  try {
    const url =
      typeof input === "string"
        ? new URL(input, window.location.origin)
        : input instanceof URL
          ? new URL(input.toString())
          : new URL((input as Request).url);
    return url.toString().startsWith(apiUrlOrigin());
  } catch {
    return false;
  }
}

export function ApiConnectionBanner() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [down, setDown] = useState(false);
  const [recovered, setRecovered] = useState(false);
  const [checking, setChecking] = useState(false);
  /* ref зеркалит down — обработчики fetch-обёртки и таймеры не пересоздаются */
  const downRef = useRef(false);
  const recoveringRef = useRef(false);
  const retryTimer = useRef<number | null>(null);
  const recoveredTimer = useRef<number | null>(null);

  const probe = useCallback(async () => {
    if (!downRef.current || recoveringRef.current) return;
    setChecking(true);
    try {
      const ctrl = new AbortController();
      const t = window.setTimeout(() => ctrl.abort(), 8000);
      const res = await fetch(`${apiUrl}/auth/me?probe=${Date.now()}`, {
        credentials: "include",
        cache: "no-store",
        signal: ctrl.signal,
      });
      window.clearTimeout(t);
      /* Любой HTTP-ответ (даже 401) — сервер жив, связь есть */
      void res;
      downRef.current = false;
      setDown(false);
      setChecking(false);
      recoveringRef.current = true;
      setRecovered(true);
      if (recoveredTimer.current) window.clearTimeout(recoveredTimer.current);
      recoveredTimer.current = window.setTimeout(() => {
        setRecovered(false);
        recoveringRef.current = false;
      }, 4000);
    } catch {
      /* всё ещё нет связи — следующая попытка по таймеру ниже */
      setChecking(false);
    }
  }, [apiUrl]);

  const markDown = useCallback(() => {
    if (!downRef.current) {
      downRef.current = true;
      setDown(true);
    }
  }, []);

  const markUp = useCallback(() => {
    if (downRef.current) {
      /* настоящий ответ API пришёл из обычного запроса страницы — связь вернулась */
      downRef.current = false;
      setDown(false);
      setChecking(false);
      if (retryTimer.current) {
        window.clearTimeout(retryTimer.current);
        retryTimer.current = null;
      }
      recoveringRef.current = true;
      setRecovered(true);
      if (recoveredTimer.current) window.clearTimeout(recoveredTimer.current);
      recoveredTimer.current = window.setTimeout(() => {
        setRecovered(false);
        recoveringRef.current = false;
      }, 4000);
    }
  }, []);

  /* 1. Наблюдение за fetch — сетевые сбои/восстановления любой страницы */
  useEffect(() => {
    const w = window as typeof window & { __lkApiFetchWrapped?: boolean };
    if (!w.__lkApiFetchWrapped) {
      w.__lkApiFetchWrapped = true;
      const orig = window.fetch.bind(window);
      window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const api = isApiUrl(input);
        try {
          const res = await orig(input, init);
          if (api) {
            window.dispatchEvent(
              new CustomEvent(STATUS_EVENT, { detail: { ok: true } }),
            );
          }
          return res;
        } catch (e) {
          /* Сетевой сбой только для запросов к API: TypeError от прерванного
           * fetch к чужим ресурсам (Метрика и т.п.) админку не волнует */
          if (api && e instanceof TypeError) {
            window.dispatchEvent(
              new CustomEvent(STATUS_EVENT, { detail: { ok: false } }),
            );
          }
          throw e;
        }
      };
    }
    const onStatus = (e: Event) => {
      const ok = (e as CustomEvent<{ ok?: boolean }>).detail?.ok !== false;
      if (ok) markUp();
      else markDown();
    };
    const onOffline = () => markDown();
    const onOnline = () => void probe();
    window.addEventListener(STATUS_EVENT, onStatus);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener(STATUS_EVENT, onStatus);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, [markDown, markUp, probe]);

  /* 2. Автопроверка каждые 10 секунд, пока связи нет */
  useEffect(() => {
    if (!down) return;
    const tick = window.setInterval(() => void probe(), 10000);
    return () => window.clearInterval(tick);
  }, [down, probe]);

  useEffect(
    () => () => {
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      if (recoveredTimer.current) window.clearTimeout(recoveredTimer.current);
    },
    [],
  );

  if (!down && !recovered) return null;

  if (recovered) {
    return (
      <div
        data-testid="api-banner-recovered"
        role="status"
        className="fixed inset-x-0 bottom-16 z-[85] flex justify-center px-4 lg:bottom-6"
      >
        <p className="flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
            <polyline points="22 4 12 14.01 9 11.01" />
          </svg>
          Связь восстановлена — данные снова сохраняются
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="api-banner-down"
      role="alert"
      className="fixed inset-x-0 bottom-16 z-[85] flex justify-center px-4 lg:bottom-6"
    >
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full border border-red-200 bg-red-600 px-4 py-2 text-sm font-medium text-white shadow-lg">
        <span className="flex items-center gap-2">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="animate-pulse">
            <path d="M2 8.82a15 15 0 0 1 20 0" />
            <path d="M5 12.29a10 10 0 0 1 14 0" />
            <path d="M8.2 15.76a5 5 0 0 1 7.6 0" />
            <line x1="12" x2="12.01" y1="19" y2="19" />
          </svg>
          Нет связи с сервером — правки не сохраняются. Автопроверка…
        </span>
        <button
          type="button"
          onClick={() => void probe()}
          disabled={checking}
          className="rounded-full bg-[var(--color-card)] px-3 py-1 text-xs font-semibold text-red-700 hover:bg-[var(--color-bg-soft)] disabled:opacity-60"
        >
          {checking ? "Проверяем…" : "Проверить сейчас"}
        </button>
      </div>
    </div>
  );
}
