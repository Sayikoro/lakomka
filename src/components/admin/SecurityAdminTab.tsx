"use client";

/* «Безопасность» (Task 164): вкладка в Настройках, super_admin.
 * Собирает в одном месте все функции безопасности админки:
 *
 * - 2FA: своё включение/выключение (карточка самообслуживания AccountSecurity,
 *   Task 163 п.26) + таблица всех пользователей со статусом двухфакторки и
 *   сбросом (телефон потерян — супер-админ гасит секрет одним кликом).
 * - Входы: журнал попыток входа с браузером/ОС/страной/кукой lk_vid и
 *   блок-листом IP (перенесено со страницы «Пользователи»).
 * - Журнал действий: admin_log (перенесено из одноимённой вкладки Настроек).
 * - Щит: rate-limit монитор + авто-блок перебора паролей (перенесено
 *   из «Обслуживания»).
 */

import { useEffect, useState } from "react";
import { parseStamp } from "@/lib/stamps";
import { AccountSecurity } from "./AccountSecurity";
import { LoginAttemptsTab } from "./LoginAttemptsTab";
import { AdminLogTab } from "./AdminLogTab";
import { RateLimitsPanel } from "./RateLimitsPanel";
import { useConfirm } from "./Feedback";

type Sub = "2fa" | "logins" | "log" | "shield";

interface SecUser {
  id: number;
  email: string;
  name: string | null;
  role: string;
  totp_enabled?: number;
  last_login_at: string | null;
}

const SUBS: { key: Sub; label: string; testid: string }[] = [
  { key: "2fa", label: "2ФА", testid: "sec-sub-2fa" },
  { key: "logins", label: "Входы и блок-лист", testid: "sec-sub-logins" },
  { key: "log", label: "Журнал действий", testid: "sec-sub-log" },
  { key: "shield", label: "Щит и лимиты", testid: "sec-sub-shield" },
];

export function SecurityAdminTab() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const { confirm } = useConfirm();
  const [sub, setSub] = useState<Sub>(() => {
    const s = new URLSearchParams(window.location.search).get("sub");
    return s === "logins" || s === "log" || s === "shield" ? (s as Sub) : "2fa";
  });
  const [users, setUsers] = useState<SecUser[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  async function loadUsers() {
    try {
      const res = await fetch(`${apiUrl}/admin/users`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setUsers((json.data as SecUser[]) ?? []);
    } catch {
      /* таблица не критична */
    }
  }

  useEffect(() => {
    if (sub !== "2fa") return;
    void Promise.resolve().then(() => loadUsers());
  }, [sub]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Сброс 2FA пользователя супер-админом (Task 164) */
  async function resetTotp(u: SecUser) {
    const ok = await confirm({
      title: `Сбросить 2FA для ${u.email}?`,
      message: "Пользователь потеряет привязку аутентификатора и войдёт по паролю. Действие попадёт в журнал действий.",
      confirmLabel: "Сбросить",
      danger: true,
    });
    if (!ok) return;
    setBusyId(u.id);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/admin/security/totp/reset`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ user_id: u.id }),
      });
      const json = await res.json().catch(() => ({}));
      setNote(res.ok ? `2FA сброшена для ${u.email}` : (json.error ?? `Ошибка ${res.status}`));
      await loadUsers();
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusyId(null);
    }
  }

  const subCls = (active: boolean) =>
    `rounded-full px-4 py-1.5 text-xs font-medium transition ${
      active
        ? "bg-[var(--color-heading)] text-[var(--color-card)] shadow"
        : "border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-body)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
    }`;

  return (
    <div className="space-y-5" data-testid="security-tab">
      {/* Суб-вкладки */}
      <div className="flex flex-wrap gap-2">
        {SUBS.map((s) => (
          <button
            key={s.key}
            type="button"
            onClick={() => setSub(s.key)}
            className={subCls(sub === s.key)}
            data-testid={s.testid}
          >
            {s.label}
          </button>
        ))}
      </div>

      {note && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {note}
        </div>
      )}

      {sub === "2fa" && (
        <div className="space-y-5">
          {/* Самообслуживание текущего пользователя; после включения/выключения
              обновляем таблицу статусов (Task 164) */}
          <AccountSecurity onStatusChange={() => void loadUsers()} />

          {/* Таблица пользователей: статус 2FA + сброс */}
          <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
            <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">
              Двухфакторная защита пользователей
            </h3>
            <p className="mb-3 text-xs text-[var(--color-muted)]">
              Кто из сотрудников защитил вход кодом из приложения. Если телефон с
              аутентификатором потерян — сбросьте 2FA: человек войдёт по паролю и
              настроит защиту заново.
            </p>
            {users === null ? (
              <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
            ) : users.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)]">Пользователей нет.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="totp-users-table">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                      <th className="p-2.5">Пользователь</th>
                      <th className="p-2.5">Роль</th>
                      <th className="p-2.5">Последний вход</th>
                      <th className="p-2.5">2FA</th>
                      <th className="p-2.5"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => (
                      <tr key={u.id} className="border-b border-[var(--color-border)] last:border-none">
                        <td className="p-2.5 text-xs" data-testid="totp-user-email">{u.email}</td>
                        <td className="p-2.5 text-xs text-[var(--color-muted)]">
                          {u.role === "super_admin" ? "Супер-админ" : u.role === "editor" ? "Редактор" : "Просмотр"}
                        </td>
                        <td className="p-2.5 whitespace-nowrap text-xs text-[var(--color-muted)]">
                          {u.last_login_at
                            ? parseStamp(u.last_login_at).toLocaleString("ru-RU", {
                                timeZone: "Asia/Vladivostok",
                                day: "2-digit",
                                month: "2-digit",
                                hour: "2-digit",
                                minute: "2-digit",
                              })
                            : "—"}
                        </td>
                        <td className="p-2.5">
                          {u.totp_enabled === 1 ? (
                            <span
                              className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700"
                              data-testid="totp-on"
                            >
                              включена
                            </span>
                          ) : (
                            <span className="inline-block rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--color-muted)]">
                              выключена
                            </span>
                          )}
                        </td>
                        <td className="p-2.5 text-right">
                          {u.totp_enabled === 1 && (
                            <button
                              type="button"
                              onClick={() => void resetTotp(u)}
                              disabled={busyId === u.id}
                              className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
                              data-testid="totp-reset"
                            >
                              {busyId === u.id ? "…" : "Сбросить"}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {sub === "logins" && <LoginAttemptsTab />}
      {sub === "log" && <AdminLogTab />}
      {sub === "shield" && <RateLimitsPanel />}
    </div>
  );
}
