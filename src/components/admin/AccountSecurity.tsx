"use client";

/* Аккаунт и безопасность (Task 163 п.26): карточка на «Обзоре» для
 * любого вошедшего пользователя — включение/выключение двухфакторной
 * защиты (TOTP). Секрет выдаётся otpauth-ссылкой и текстом —
 * владелец добавляет его в Google Authenticator / Яндекс.Ключ / 1Password.
 * Для включения нужно подтвердить кодом, для выключения — паролем и кодом:
 * украденный пароль сам по себе в админку не попадёт. */

import { useCallback, useEffect, useState } from "react";
import { QrCode } from "./QrCode";

type Stage = "idle" | "setup" | "enabled";

export function AccountSecurity({ onStatusChange }: { onStatusChange?: () => void }) {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [email, setEmail] = useState("");
  const [stage, setStage] = useState<Stage>("idle");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [secret, setSecret] = useState("");
  const [otpauth, setOtpauth] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [copied, setCopied] = useState(false);

  /* Статус 2FA + email текущего пользователя (лёгкие запросы при монтировании) */
  const checkStatus = useCallback(async () => {
    try {
      const meRes = await fetch(`${apiUrl}/auth/me`, {
        credentials: "include",
        cache: "no-store",
      });
      if (meRes.ok) {
        const meJson = await meRes.json();
        setEmail(String(meJson.data?.email ?? ""));
      }
      const res = await fetch(`${apiUrl}/auth/totp/status`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) return;
      const json = await res.json();
      if (json.data?.enabled) setStage("enabled");
    } catch {
      /* карточка не критична */
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => checkStatus());
  }, [checkStatus]);

  async function startSetup() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/auth/totp/setup`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setSecret(json.data.secret as string);
      setOtpauth(json.data.otpauth as string);
      setStage("setup");
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnable() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/auth/totp/enable`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ code }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setStage("enabled");
      setCode("");
      setNote("Двухфакторная защита включена — при следующем входе потребуется код");
      onStatusChange?.();
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  /* Task 165: секрет группами по 4 — читать с экрана заметно проще, чем
   * сплошную строку из 32 символов (одна пропущенная буква — и коды
   * никогда не совпадут). Копируется всегда ЧИСТЫЙ секрет без пробелов. */
  const groupedSecret = secret.replace(/(.{4})/g, "$1 ").trim();

  async function copySecret() {
    try {
      await navigator.clipboard.writeText(secret);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setNote("Не удалось скопировать — выделите секрет и скопируйте вручную");
    }
  }

  async function disable() {
    setBusy(true);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/auth/totp/disable`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password, code }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setNote(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setStage("idle");
      setPassword("");
      setCode("");
      setNote("Двухфакторная защита выключена");
      onStatusChange?.();
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(false);
    }
  }

  const input =
    "w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none";

  return (
    <section
      className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5"
      data-testid="account-security"
    >
      <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">
        Аккаунт и безопасность
      </h3>
      <p className="mb-3 text-xs text-[var(--color-muted)]">{email}</p>

      {stage === "enabled" ? (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-sm text-emerald-700" data-testid="totp-enabled">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500" />
            Двухфакторная защита включена — вход требует код из приложения.
          </p>
          <details>
            <summary className="cursor-pointer text-xs text-[var(--color-muted)]">Выключить 2FA</summary>
            <div className="mt-2 space-y-2">
              <input
                type="password"
                placeholder="Пароль"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={input}
              />
              <input
                inputMode="numeric"
                placeholder="Код из приложения"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className={input}
              />
              <button
                type="button"
                onClick={() => void disable()}
                disabled={busy || !password || !code}
                className="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-40"
              >
                {busy ? "…" : "Выключить защиту"}
              </button>
            </div>
          </details>
        </div>
      ) : stage === "setup" ? (
        <div className="space-y-3" data-testid="totp-setup">
          <p className="text-sm text-[var(--color-body)]">
            1. Отсканируйте QR-код приложением-аутентификатором (Google
            Authenticator, Яндекс.Ключ, 1Password…):
          </p>
          <div className="flex justify-center rounded-xl bg-[var(--color-card)] p-3">
            <QrCode value={otpauth} size={192} />
          </div>
          <details className="rounded-lg border border-[var(--color-border)] p-2">
            <summary className="cursor-pointer text-xs text-[var(--color-muted)]">
              Нет камеры рядом? Введите секрет вручную
            </summary>
            <div className="mt-2 space-y-2">
              <p
                className="break-all rounded-lg bg-[var(--color-bg-soft)] p-2 font-mono text-sm tracking-widest"
                data-testid="totp-secret"
              >
                {groupedSecret}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => void copySecret()}
                  className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium hover:border-[var(--color-primary)]"
                  data-testid="totp-copy"
                >
                  {copied ? "Скопировано" : "Скопировать секрет"}
                </button>
                <a href={otpauth} className="break-all text-xs text-[var(--color-primary)] underline">
                  otpauth://…
                </a>
              </div>
              <p className="text-xs text-[var(--color-muted)]">
                В приложении — «+» → «Ввести ключ настройки», тип — «По времени
                (TOTP)». Код копируется без пробелов: пробелы выше — только для
                удобства чтения, при ручном вводе их набирать не нужно.
              </p>
            </div>
          </details>
          <p className="text-sm">2. Введите код из приложения для подтверждения:</p>
          <input
            inputMode="numeric"
            placeholder="6 цифр"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className={`${input} max-w-[180px] tracking-[0.3em]`}
            data-testid="totp-code"
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void confirmEnable()}
              disabled={busy || code.trim() === ""}
              className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-4 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-50"
            >
              {busy ? "…" : "Включить"}
            </button>
            <button type="button" onClick={() => setStage("idle")} className="rounded-[var(--radius-btn)] border border-[var(--color-border)] px-4 py-2 text-sm">
              Отмена
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-[var(--color-body)]">
            Пароль можно украсть — код из аутентификатора нет. Включите 2FA:
            при входе потребуется 6-значный код из приложения.
          </p>
          <button
            type="button"
            onClick={() => void startSetup()}
            disabled={busy}
            className="rounded-lg border border-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-[var(--color-primary)] hover:bg-[var(--color-primary)] hover:text-white disabled:opacity-40"
            data-testid="totp-start"
          >
            {busy ? "…" : "Включить двухфакторную защиту"}
          </button>
        </div>
      )}

      {note && <p className="mt-2 text-xs text-[var(--color-muted)]">{note}</p>}
    </section>
  );
}
