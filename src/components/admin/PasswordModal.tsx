"use client";

import { useState } from "react";
import type { AdminUser } from "@/app/admin/users/page";
import { AButton, AInput } from "./glass-kit";

interface Props {
  user: AdminUser;
  onClose: () => void;
}

function generatePassword(): string {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  const arr = new Uint32Array(12);
  crypto.getRandomValues(arr);
  for (let i = 0; i < 12; i++) s += chars[arr[i] % chars.length];
  return s;
}

export function PasswordModal({ user, onClose }: Props) {
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [generated, setGenerated] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  async function submitChange() {
    setError(null);
    if (password.length < 6) {
      setError("Пароль короче 6 символов");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`${apiUrl}/admin/users/${user.id}/password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось сохранить");
        return;
      }
      onClose();
    } catch {
      setError("Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  async function submitReset() {
    if (!confirm("Сгенерировать новый пароль? Старый перестанет работать.")) return;
    setError(null);
    setResetting(true);
    try {
      const res = await fetch(`${apiUrl}/admin/users/${user.id}/reset-password`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось сбросить");
        return;
      }
      setGenerated(json.data.password);
    } catch {
      setError("Ошибка сети");
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      <div className="relative w-full max-w-md rounded-2xl bg-[var(--color-card)] p-6 shadow-xl">
        <h2 className="mb-1 text-lg font-semibold text-[var(--color-heading)]">
          Сменить пароль
        </h2>
        <p className="mb-4 text-sm text-[var(--color-muted)]">
          {user.email}
        </p>

        {generated ? (
          <>
            <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <p className="mb-2 text-xs text-amber-800">
                Новый пароль. Он показывается <b>только один раз</b> — сохраните
                в менеджере паролей и передайте пользователю.
              </p>
              <code className="block break-all rounded bg-[var(--color-card)] px-2 py-1 text-sm font-mono text-[var(--color-heading)]">
                {generated}
              </code>
              <AButton
                type="button"
                variant="ghost"
                size="sm"
                className="mt-2"
                onClick={() => navigator.clipboard.writeText(generated)}
              >
                Скопировать
              </AButton>
            </div>
            <div className="flex justify-end">
              <AButton type="button" variant="primary" size="md" onClick={onClose}>
                Готово
              </AButton>
            </div>
          </>
        ) : (
          <>
            <label className="mb-1 block text-sm font-medium text-[var(--color-heading)]">
              Новый пароль
            </label>
            <div className="mb-3 flex gap-2">
              <AInput
                type="text"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="минимум 6 символов"
                autoFocus
                className="min-w-0 flex-1"
              />
              <AButton
                type="button"
                variant="secondary"
                size="md"
                onClick={() => setPassword(generatePassword())}
                title="Сгенерировать пароль"
              >
                🎲
              </AButton>
            </div>

            {error && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <AButton type="button" variant="ghost" size="sm" onClick={submitReset} disabled={resetting}>
                {resetting ? "…" : "Сгенерировать и сохранить"}
              </AButton>
              <div className="flex gap-2">
                <AButton type="button" variant="secondary" size="md" onClick={onClose}>
                  Отмена
                </AButton>
                <AButton
                  type="button"
                  variant="primary"
                  size="md"
                  onClick={submitChange}
                  disabled={saving || password.length < 6}
                >
                  {saving ? "Сохраняем…" : "Сохранить"}
                </AButton>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}