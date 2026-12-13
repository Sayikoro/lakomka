"use client";

/* Щит и лимиты (Task 164): панель вкладки «Безопасность» в Настройках.
 * Перенесено из «Обслуживания» (Task 163): rate-limit монитор VisitGuard
 * — кто ловит 429, маршрут, окно, попадания + кнопка сброса всех лимитов;
 * тумблер авто-блока IP после перебора паролей (auto_block_logins). */

import { useCallback, useEffect, useState } from "react";

interface RateLimitItem {
  route: string;
  ip_mask: string;
  window: string;
  hits: number;
  updated_at: string;
}

export function RateLimitsPanel() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [limits, setLimits] = useState<RateLimitItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /* Task 163 (п.27): авто-блок после перебора паролей (настройка) */
  const [autoBlock, setAutoBlock] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [r, s] = await Promise.all([
        fetch(`${apiUrl}/admin/ratelimits`, { credentials: "include", cache: "no-store" }),
        fetch(`${apiUrl}/admin/settings`, { credentials: "include", cache: "no-store" }),
      ]);
      if (r.ok) setLimits(((await r.json()).data?.items as RateLimitItem[]) ?? []);
      if (s.ok) {
        const json = await s.json();
        setAutoBlock(String((json.data as Record<string, unknown>)?.auto_block_logins ?? "0"));
      }
    } catch {
      setNote("Ошибка сети");
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function saveAutoBlock(on: boolean) {
    setBusy(true);
    try {
      await fetch(`${apiUrl}/admin/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ auto_block_logins: on ? "1" : "0" }),
      });
      setAutoBlock(on ? "1" : "0");
      setNote(on ? "Авто-блок включён: перебор паролей будет попадать в блок-лист" : "Авто-блок выключен");
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  async function clearLimits() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/admin/ratelimits/clear`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      setNote(res.ok ? "Все лимиты сброшены" : (json.error ?? `Ошибка ${res.status}`));
      await load();
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6" data-testid="ratelimits-panel">
      {note && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {note}
        </div>
      )}

      {/* ── Авто-блок входов ── */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">Авто-блок перебора паролей</h3>
        <label className="mt-2 flex cursor-pointer items-center gap-3 text-sm" data-testid="auto-block-row">
          <input
            type="checkbox"
            checked={autoBlock === "1"}
            onChange={(e) => void saveAutoBlock(e.target.checked)}
            disabled={busy || autoBlock === null}
            className="accent-[var(--color-primary)]"
          />
          <span>
            Авто-блок IP после <strong>10 неудачных входов</strong> за 15 минут
            <span className="block text-xs text-[var(--color-muted)]">
              Включайте осознанно: IP попадёт в блок-лист и потеряет доступ и к админке, и к витрине
              (NAT-клиенты делят адрес). Журнал входов и ручная блокировка работают всегда.
            </span>
          </span>
        </label>
      </section>

      {/* ── Rate-limit монитор ── */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-semibold text-[var(--color-heading)]">Rate-limit (щит витрины)</h3>
          <button
            type="button"
            onClick={() => void clearLimits()}
            disabled={busy}
            className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] disabled:opacity-40"
            data-testid="rl-clear"
          >
            {busy ? "…" : "Сбросить все лимиты"}
          </button>
        </div>
        <p className="mb-3 text-xs text-[var(--color-muted)]">
          Активные счётчики за сутки: маршрут, маска IP, попадания. Если кто-то ловит 429 — здесь видно кто.
        </p>
        {limits === null ? (
          <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
        ) : limits.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]" data-testid="rl-empty">
            Активных лимитов нет — щит молчит.
          </p>
        ) : (
          <div className="max-h-56 overflow-y-auto">
            <table className="w-full text-xs" data-testid="rl-table">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-[var(--color-muted)]">
                  <th className="p-1.5">Маршрут</th>
                  <th className="p-1.5">IP</th>
                  <th className="p-1.5">Окно</th>
                  <th className="p-1.5 text-right">Попадания</th>
                </tr>
              </thead>
              <tbody>
                {limits.map((l, i) => (
                  <tr key={`${l.route}-${l.ip_mask}-${i}`} className="border-b border-[var(--color-border)] last:border-none">
                    <td className="p-1.5 font-mono">{l.route}</td>
                    <td className="p-1.5 font-mono">{l.ip_mask}</td>
                    <td className="p-1.5">{l.window}</td>
                    <td className="p-1.5 text-right">{l.hits}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
