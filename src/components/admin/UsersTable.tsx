"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PasswordModal } from "@/components/admin/PasswordModal";
import type { AdminUser } from "@/app/admin/users/page";

interface Props {
  initialUsers: AdminUser[];
  /** id текущего админа; если не передан — определяется через /auth/me
   *  (нужно на клиентских страницах, где SSR-контекста нет) */
  currentUserId?: number;
}

const ROLE_COLORS: Record<string, string> = {
  super_admin: "bg-indigo-100 text-indigo-800",
  editor: "bg-emerald-100 text-emerald-800",
  viewer: "bg-gray-100 text-gray-700",
};

function formatDate(s: string | null): string {
  if (!s) return "—";
  // "2026-10-26 12:34:56" → "26.10.2026 12:34"
  const [d, t] = s.split(" ");
  if (!d || !t) return s;
  const [y, m, day] = d.split("-");
  const [hh, mm] = t.split(":");
  return `${day}.${m}.${y} ${hh}:${mm}`;
}

export function UsersTable({ initialUsers, currentUserId }: Props) {
  const router = useRouter();
  const [users, setUsers] = useState(initialUsers);
  // синхронизация с props после router.refresh() — иначе список stale.
  // Микротаск: синхронный setState в эффекте запрещён (react-hooks)
  useEffect(() => {
    void Promise.resolve().then(() => setUsers(initialUsers));
  }, [initialUsers]);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [changingRole, setChangingRole] = useState<number | null>(null);
  const [passwordFor, setPasswordFor] = useState<AdminUser | null>(null);
  const [error, setError] = useState<string | null>(null);

  /* Task 168 (п.45): горячие клавиши списка — j вниз, k вверх, Enter
   * открывает редактор пользователя. Когда фокус в поле ввода (например,
   * в селекте роли), клавиши не перехватываем. */
  const [cursor, setCursor] = useState(-1);
  const usersRef = useRef(users);
  const cursorRef = useRef(cursor);
  /* ref-зеркала обновляются в эффекте (react-hooks/refs запрещает запись
   * в теле рендера) */
  useEffect(() => {
    usersRef.current = users;
  }, [users]);
  useEffect(() => {
    cursorRef.current = cursor;
  }, [cursor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      const tag = t instanceof HTMLElement ? t.tagName : "";
      const typing =
        tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" ||
        (t instanceof HTMLElement && t.isContentEditable);
      if (typing) return;
      const list = usersRef.current;
      if (list.length === 0) return;
      if (e.key === "j" || e.key === "k") {
        e.preventDefault();
        setCursor((c) => {
          const next = e.key === "j" ? Math.max(c, -1) + 1 : Math.max(c, 0) - 1;
          return Math.max(0, Math.min(list.length - 1, next));
        });
        return;
      }
      if (e.key === "Enter" && tag !== "BUTTON" && tag !== "A") {
        const c = cursorRef.current;
        if (c < 0 || c >= list.length) return;
        e.preventDefault();
        router.push(`/admin/users/edit?id=${list[c].id}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  /* Подскролл к подсвеченной строке */
  useEffect(() => {
    if (cursor < 0) return;
    document
      .querySelector('[data-testid="users-cursor"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  /* id текущего пользователя: из пропса или определяем сами.
   * Микротаски: синхронный setState в эффекте запрещён (react-hooks). */
  const [meId, setMeId] = useState(currentUserId ?? 0);
  useEffect(() => {
    if (currentUserId) {
      void Promise.resolve().then(() => setMeId(currentUserId));
      return;
    }
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/auth/me`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        if (alive && res.ok) setMeId(json.data?.id ?? 0);
      } catch {
        /* не критично */
      }
    })();
    return () => {
      alive = false;
    };
  }, [currentUserId, apiUrl]);

  async function changeRole(u: AdminUser, newRole: string) {
    if (u.role === newRole) return;
    setChangingRole(u.id);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/users/${u.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ role: newRole }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось изменить роль");
        return;
      }
      setUsers((list) =>
        list.map((x) => (x.id === u.id ? { ...x, role: json.data.role } : x))
      );
    } catch {
      setError("Ошибка сети");
    } finally {
      setChangingRole(null);
    }
  }

  async function destroy(u: AdminUser) {
    if (!confirm(`Удалить пользователя ${u.email}?`)) return;
    setDeleting(u.id);
    setError(null);
    try {
      const res = await fetch(`${apiUrl}/admin/users/${u.id}`, {
        method: "DELETE",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось удалить");
        return;
      }
      setUsers((list) => list.filter((x) => x.id !== u.id));
      router.refresh();
    } catch {
      setError("Ошибка сети");
    } finally {
      setDeleting(null);
    }
  }

  return (
    <div>
      {error && (
        <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
          <button onClick={() => setError(null)} className="ml-3 text-xs underline">
            закрыть
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)]">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
              <th className="p-3">Email</th>
              <th className="p-3">Имя</th>
              <th className="p-3">Роль</th>
              <th className="p-3">Последний вход</th>
              <th className="p-3">Создан</th>
              <th className="p-3 text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u, idx) => {
              const isMe = u.id === meId;
              const busy = deleting === u.id || changingRole === u.id;
              return (
                <tr
                  key={u.id}
                  className={`border-b border-[var(--color-border)] last:border-none ${
                    busy
                      ? "opacity-50"
                      : idx === cursor
                        ? "bg-[var(--color-bg-soft)] shadow-[inset_2px_0_0_var(--color-primary)]"
                        : ""
                  }`}
                  data-testid={idx === cursor ? "users-cursor" : undefined}
                >
                  <td className="p-3">
                    <span className="font-medium">{u.email}</span>
                    {isMe && (
                      <span className="ml-2 rounded bg-[var(--color-primary)] px-1.5 py-0.5 text-[10px] font-medium text-white">
                        это вы
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-[var(--color-muted)]">{u.name || "—"}</td>
                  <td className="p-3">
                    <select
                      value={u.role}
                      onChange={(e) => changeRole(u, e.target.value)}
                      disabled={busy}
                      className={`cursor-pointer rounded-full border-0 px-2 py-0.5 text-xs font-medium ${
                        ROLE_COLORS[u.role] ?? "bg-gray-100 text-gray-700"
                      }`}
                    >
                      <option value="viewer">Просмотр</option>
                      <option value="editor">Редактор</option>
                      <option value="super_admin">Супер-админ</option>
                    </select>
                  </td>
                  <td className="p-3 text-[var(--color-muted)]">
                    {formatDate(u.last_login_at)}
                  </td>
                  <td className="p-3 text-[var(--color-muted)]">
                    {formatDate(u.created_at)}
                  </td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setPasswordFor(u)}
                      disabled={busy}
                      className="mr-3 text-xs text-[var(--color-primary)] hover:underline"
                    >
                      пароль
                    </button>
                    <Link
                      href={`/admin/users/edit?id=${u.id}`}
                      className="mr-3 text-xs text-[var(--color-primary)] hover:underline"
                    >
                      ред.
                    </Link>
                    <button
                      type="button"
                      onClick={() => destroy(u)}
                      disabled={busy || isMe}
                      title={isMe ? "Нельзя удалить себя" : "Удалить"}
                      className="text-xs text-[var(--color-muted)] hover:text-red-600 disabled:opacity-30 disabled:hover:text-[var(--color-muted)]"
                    >
                      удалить
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {passwordFor && (
        <PasswordModal
          user={passwordFor}
          onClose={() => setPasswordFor(null)}
        />
      )}
    </div>
  );
}