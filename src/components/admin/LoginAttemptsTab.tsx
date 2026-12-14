"use client";

/* Журнал входов в админку (Task 121, Task 163 п.30): кто, откуда и
 * ЧЕМ пытался войти — браузер, ОС, тип устройства, страна по IP (кеш
 * ip_geo), кука постоянного посетителя lk_vid («куки токен входившего»).
 * Записи старше суток удаляются автоматически при каждом логине.
 * super_admin смотрит его на странице «Пользователи».
 * Task 163 (п.27): IP неудачной попытки можно заблокировать прямо из
 * журнала — попадает в тот же блок-лист, что закрывает витрину и вход.
 */

import { useCallback, useEffect, useState } from "react";
import { useConfirm } from "./Feedback";
import { parseStamp } from "@/lib/stamps";

interface LoginAttempt {
  id: number;
  ip: string;
  email: string;
  success: number;
  ua: string;
  browser: string;
  os: string;
  device: string;
  country: string;
  vid: string;
  created_at: string;
}

export function LoginAttemptsTab() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const { confirm } = useConfirm();
  const [items, setItems] = useState<LoginAttempt[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  /* Развернутый UA: id записи → полный User-Agent */
  const [expanded, setExpanded] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/logins?limit=300`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setItems((json.data?.items as LoginAttempt[]) ?? []);
    } catch {
      setError("Ошибка сети");
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  /* Заблокировать/разблокировать IP попытки входа (п.27) */
  async function blockIp(ip: string, block: boolean) {
    if (block) {
      const ok = await confirm({
        title: "Заблокировать IP?",
        message: `${ip} попадёт в блок-лист: витрина и вход в админку для него закроются.`,
        confirmLabel: "Заблокировать",
        danger: true,
      });
      if (!ok) return;
    }
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/admin/logins/${block ? "block" : "unblock"}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ip }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setNote(block ? `IP ${ip} заблокирован` : `IP ${ip} разблокирован`);
      await load();
    } catch {
      setNote("Ошибка сети");
    }
  }

  return (
    <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--color-heading)]">
            Журнал входов
          </h2>
          <p className="text-xs text-[var(--color-muted)]">
            Попытки входа за последние сутки: браузер, ОС, устройство, страна
            и кука посетителя (lk_vid). Записи старше суток удаляются автоматически.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-sm hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
        >
          Обновить
        </button>
      </div>

      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {note && (
        <div className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800" data-testid="logins-note">
          {note}
        </div>
      )}

      {items === null ? (
        <p className="py-8 text-center text-sm text-[var(--color-muted)]">Загружаем…</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-[var(--color-muted)]">
          За сутки попыток входа не было.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                <th className="p-2.5">Когда</th>
                <th className="p-2.5">Email</th>
                <th className="p-2.5">IP / страна</th>
                <th className="p-2.5">Браузер · ОС · устройство</th>
                <th className="p-2.5">Посетитель (lk_vid)</th>
                <th className="p-2.5">Итог</th>
                <th className="p-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((it) => (
                <tr key={it.id} className="border-b border-[var(--color-border)] last:border-none">
                  <td className="p-2.5 whitespace-nowrap text-xs text-[var(--color-muted)]">
                    {/* Task 169: хабаровское время (было «+Z» — UTC без таймзоны владельца) */}
                    {parseStamp(it.created_at).toLocaleString("ru-RU", {
                      timeZone: "Asia/Vladivostok",
                      day: "2-digit",
                      month: "2-digit",
                      hour: "2-digit",
                      minute: "2-digit",
                      second: "2-digit",
                    })}
                  </td>
                  <td className="p-2.5 text-xs">{it.email || "—"}</td>
                  <td className="p-2.5 whitespace-nowrap text-xs">
                    <span className="font-mono">{it.ip}</span>
                    <span className="ml-1.5 text-[var(--color-muted)]">{it.country || "—"}</span>
                  </td>
                  <td className="p-2.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setExpanded(expanded === it.id ? null : it.id)}
                      title={it.ua ? "Показать полный User-Agent" : undefined}
                      className="text-left hover:text-[var(--color-primary)]"
                    >
                      {[it.browser, it.os, it.device].filter(Boolean).join(" · ") || "—"}
                      {it.ua && <span className="ml-1 text-[10px] text-[var(--color-muted)]">UA▾</span>}
                    </button>
                    {expanded === it.id && it.ua && (
                      <p className="mt-1 max-w-[320px] break-all rounded bg-[var(--color-bg-soft)] p-1.5 font-mono text-[10px] text-[var(--color-muted)]">
                        {it.ua}
                      </p>
                    )}
                  </td>
                  <td className="p-2.5 text-xs">
                    {it.vid ? (
                      <span className="font-mono text-[10px]" title="Кука постоянного посетителя витрины — по ней видно его «досье» в аналитике">
                        {it.vid.slice(0, 8)}…
                      </span>
                    ) : (
                      <span className="text-[var(--color-muted)]">—</span>
                    )}
                  </td>
                  <td className="p-2.5 text-xs">
                    {it.success === 1 ? (
                      <span
                        data-testid="login-ok"
                        className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
                      >
                        успех
                      </span>
                    ) : (
                      <span
                        data-testid="login-fail"
                        className="inline-block rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700"
                      >
                        отказ
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => void blockIp(it.ip, true)}
                      className="text-xs text-[var(--color-muted)] hover:text-red-600"
                      title="Добавить IP в блок-лист (закроет и витрину, и вход)"
                    >
                      блок
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
