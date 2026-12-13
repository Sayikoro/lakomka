"use client";

/* Пользователи — клиентская версия (данные через /api/admin/users),
 * работает и в dev, и в статическом деплое.
 * Task 164: вкладка «Входы» переехала в Настройки → «Безопасность» —
 * все функции безопасности собраны в одном месте. */

import { useEffect, useState } from "react";
import Link from "next/link";
import { UsersTable } from "@/components/admin/UsersTable";
/* Task 167 (пп. 3, 7): скелетон и empty-state с кнопкой */
import { EmptyState, TableSkeleton } from "@/components/admin/TableStates";

export interface AdminUser {
  id: number;
  email: string;
  name: string | null;
  role: "super_admin" | "editor" | "viewer";
  last_login_at: string | null;
  created_at: string;
}

export default function AdminUsersPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* Task 167 (п.8): повторная загрузка при ошибке (кнопка «повторить») */
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/admin/users`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (!alive) return;
        if (!res.ok) {
          setError(json.error ?? `Ошибка ${res.status}`);
          setUsers([]);
          return;
        }
        setUsers((json.data as AdminUser[]) ?? []);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof Error ? e.message : "Ошибка сети");
        setUsers([]);
      }
    })();
    return () => {
      alive = false;
    };
  }, [apiUrl, retryTick]);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-medium text-[var(--color-heading)]">
          Пользователи{" "}
          <span className="text-sm font-normal text-[var(--color-muted)]">
            ({users?.length ?? "…"})
          </span>
        </h1>
        <Link
          href="/admin/users/new"
          className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-5 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)]"
        >
          + Добавить пользователя
        </Link>
      </div>

      {error && (
        <div className="mb-4 rounded-[var(--radius-card)] border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
          <button
            type="button"
            data-testid="users-retry"
            onClick={() => {
              setError(null);
              setRetryTick((t) => t + 1);
            }}
            className="ml-3 text-xs font-medium underline"
          >
            повторить
          </button>
        </div>
      )}

      {users === null ? (
        <TableSkeleton testId="users-skeleton" rows={4} cols={4} />
      ) : users.length === 0 ? (
        <div className="admin-card" data-testid="users-empty">
          <EmptyState
            title="Пользователей нет"
            hint="Добавьте сотрудника — он получит свой логин и роль (супер-админ, редактор или просмотр)."
          >
            <Link
              href="/admin/users/new"
              className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)]"
            >
              + Добавить пользователя
            </Link>
          </EmptyState>
        </div>
      ) : (
        <UsersTable initialUsers={users} />
      )}
    </div>
  );
}
