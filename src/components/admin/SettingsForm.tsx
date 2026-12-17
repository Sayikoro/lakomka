"use client";

/* ============================================================
   Task 175: вкладка «Основные» — контакты, почта, SMTP, аналитика
   и уведомления, обслуживание (бэкап).
   Всё для фронта (hero, карточки, анимация попапов, снегопад,
   обложки генеративного PDF) с Task 175 живёт в отдельной
   категории — вкладке «Витрина» (ShopSettingsForm). Каждая
   вкладка сохраняет только свои ключи — частичное сохранение
   одной не задевает настройки другой (бэкенд update — частичный).
   ============================================================ */

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { AdminSettings } from "@/app/admin/settings/page";
import { useDirtyGuard } from "./useDirtyGuard";
import { inputCls, labelCls } from "./settings-shared";

interface Props {
  initial: AdminSettings;
  onSaved: (patch: Partial<AdminSettings>) => void;
}

export function SettingsForm({ initial, onSaved }: Props) {
  const router = useRouter();
  const [form, setForm] = useState<AdminSettings>(initial);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [testEmail, setTestEmail] = useState(initial.admin_email || "");
  const [testStatus, setTestStatus] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);

  /* Telegram-тест (Task 108) */
  const [tgStatus, setTgStatus] = useState<string | null>(null);
  const [tgTesting, setTgTesting] = useState(false);

  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";

  /* Task 168 (п.47): защита несохранённых правок. Форма настроек большая
   * (почта, SMTP, метрика) — случайно закрытая вкладка теряла всё.
   * Baseline — что СЧИТАЕМ сохранённым: при монтировании это initial,
   * после успешного сохранения — текущее состояние формы (сервер получил
   * именно его; частично нормализованные на бэкенде значения — trim —
   * не должны вечно держать флаг «грязно»). Секреты (smtp_pass/
   * tg_bot_token) при загрузке всегда пустые — сравнение JSON честное.
   * Витринные ключи с Task 175 живут на вкладке «Витрина» — здесь они
   * не редактируются и на «грязь» не влияют. */
  const [formBaseline, setFormBaseline] = useState(() => JSON.stringify(initial));
  const dirty = JSON.stringify(form) !== formBaseline;
  useDirtyGuard(dirty);

  function setField<K extends keyof AdminSettings>(key: K, value: AdminSettings[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedAt(null);
    setSaving(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      /* ТОЛЬКО «основные» ключи: сохранение вкладки не задевает витрину
         (hero/слайды/снег/попапы/PDF) — бэкенд update частичный */
      const res = await fetch(`${apiUrl}/admin/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          admin_email: form.admin_email,
          from_email: form.from_email,
          from_name: form.from_name,
          site_url: form.site_url,
          mail_driver: form.mail_driver,
          smtp_host: form.smtp_host,
          smtp_port: form.smtp_port,
          smtp_user: form.smtp_user,
          smtp_pass: form.smtp_pass, // пустая строка = не менять
          smtp_secure: form.smtp_secure,
          ym_id: form.ym_id.trim(),
          metrika_code: form.metrika_code,
          metrica_embed_url: form.metrica_embed_url.trim(),
          tg_bot_token: form.tg_bot_token, // пустая строка = не менять
          tg_chat_id: form.tg_chat_id.trim(),
          notify_admin_email: form.notify_admin_email === "1" ? "1" : "0",
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось сохранить");
        return;
      }
      setSavedAt(new Date().toLocaleTimeString());
      const savedForm = { ...form, smtp_pass: "", tg_bot_token: "" };
      setForm(savedForm); // после сохранения очищаем поля секретов
      /* Baseline = то, что сервер сейчас хранит (мы отправили именно это) —
       * иначе trim вечно держал бы флаг «грязно». Стейт, а не ref: чтение
       * ref в рендере запрещено (react-hooks/refs) */
      setFormBaseline(JSON.stringify(savedForm));
      /* Свежие значения — наверх: вкладка «Витрина» при монтировании получит их */
      onSaved(savedForm);
      router.refresh();
    } catch {
      setError("Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  async function sendTest() {
    setTestStatus(null);
    setTesting(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const res = await fetch(`${apiUrl}/admin/settings/test-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ to: testEmail }),
      });
      const json = await res.json();
      setTestStatus(res.ok ? `✓ ${json.data.message}` : `✗ ${json.error}`);
    } catch {
      setTestStatus("✗ Ошибка сети");
    } finally {
      setTesting(false);
    }
  }

  async function sendTestTelegram() {
    setTgStatus(null);
    setTgTesting(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const res = await fetch(`${apiUrl}/admin/settings/test-telegram`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      const json = await res.json();
      setTgStatus(res.ok ? `✓ ${json.data.message}` : `✗ ${json.error}`);
    } catch {
      setTgStatus("✗ Ошибка сети");
    } finally {
      setTgTesting(false);
    }
  }

  return (
    <form onSubmit={save} className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="space-y-6">
      <div className="space-y-6 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Контакты и почта
        </h2>

        <div>
          <label className={labelCls}>Email администратора</label>
          <input
            type="email"
            value={form.admin_email}
            onChange={(e) => setField("admin_email", e.target.value)}
            className={inputCls}
            placeholder="admin@lakomka.ru"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            На этот адрес приходят уведомления о новых заказах.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={labelCls}>From email</label>
            <input
              type="email"
              value={form.from_email}
              onChange={(e) => setField("from_email", e.target.value)}
              className={inputCls}
            />
          </div>
          <div>
            <label className={labelCls}>From name</label>
            <input
              type="text"
              value={form.from_name}
              onChange={(e) => setField("from_name", e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <div>
          <label className={labelCls}>URL сайта</label>
          <input
            type="url"
            value={form.site_url}
            onChange={(e) => setField("site_url", e.target.value)}
            className={inputCls}
            placeholder="https://lakomkakhv.ru"
          />
        </div>

        <hr className="border-[var(--color-border)]" />

        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          SMTP
        </h2>

        <div>
          <label className={labelCls}>Драйвер</label>
          <select
            value={form.mail_driver}
            onChange={(e) => setField("mail_driver", e.target.value)}
            className={inputCls}
          >
            <option value="log">log (письма в файл, для разработки)</option>
            <option value="smtp">smtp (реальная отправка)</option>
          </select>
        </div>

        {form.mail_driver === "smtp" && (
          <>
            <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
              <div>
                <label className={labelCls}>Хост</label>
                <input
                  type="text"
                  value={form.smtp_host}
                  onChange={(e) => setField("smtp_host", e.target.value)}
                  className={inputCls}
                  placeholder="smtp.yandex.ru"
                />
              </div>
              <div>
                <label className={labelCls}>Порт</label>
                <input
                  type="text"
                  value={form.smtp_port}
                  onChange={(e) => setField("smtp_port", e.target.value)}
                  className={inputCls}
                  placeholder="465"
                />
              </div>
            </div>

            <div>
              <label className={labelCls}>Шифрование</label>
              <select
                value={form.smtp_secure}
                onChange={(e) => setField("smtp_secure", e.target.value)}
                className={inputCls}
              >
                <option value="">Без шифрования</option>
                <option value="tls">TLS (порт 587)</option>
                <option value="ssl">SSL (порт 465)</option>
              </select>
            </div>

            <div>
              <label className={labelCls}>Логин</label>
              <input
                type="text"
                value={form.smtp_user}
                onChange={(e) => setField("smtp_user", e.target.value)}
                className={inputCls}
                placeholder="noreply@lakomka.ru"
              />
            </div>

            <div>
              <label className={labelCls}>
                Пароль {form.smtp_pass_set && <span className="text-xs font-normal text-[var(--color-muted)]">(уже установлен, оставь пустым чтобы не менять)</span>}
              </label>
              <input
                type="password"
                value={form.smtp_pass}
                onChange={(e) => setField("smtp_pass", e.target.value)}
                className={inputCls}
                placeholder={form.smtp_pass_set ? "••••••••" : "пароль приложения"}
                autoComplete="new-password"
              />
            </div>
          </>
        )}

      </div>

      {/* ── Аналитика и уведомления: Метрика + Telegram (Task 107/108) ── */}
      <div className="space-y-6 rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Аналитика и уведомления
        </h2>

        <div>
          <label className={labelCls}>Яндекс.Метрика — номер счётчика</label>
          <input
            type="text"
            value={form.ym_id}
            onChange={(e) => setField("ym_id", e.target.value)}
            className={inputCls}
            placeholder="12345678"
            data-testid="ym-id-input"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Только цифры из metrika.yandex.ru («Счётчик создан» → номер). Пусто = счётчика нет.
            Появляется на витрине по F5; цели «add_to_cart» и «order_created» отправляются автоматически.
          </p>
        </div>

        <div>
          <label className={labelCls}>Яндекс.Метрика — встраиваемый блок (заменяет номер счётчика)</label>
          <textarea
            rows={6}
            value={form.metrika_code}
            onChange={(e) => setField("metrika_code", e.target.value)}
            className={`${inputCls} font-mono text-xs`}
            placeholder="<!-- Yandex.Metrika counter --> … <!-- /Yandex.Metrika counter -->"
            data-testid="metrika-code-input"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Вставьте код счётчика ЦЕЛИКОМ, как его даёт Метрика (кнопка «Скопировать код»).
            Если блок задан — он используется вместо номера выше и попадает на витрину без пересборки.
          </p>
        </div>

        {/* Task 163 (п.39): виджет Метрики в админ-аналитике */}
        <div>
          <label className={labelCls}>Метрика в админке — ссылка «встроить виджет»</label>
          <input
            type="text"
            value={form.metrica_embed_url}
            onChange={(e) => setField("metrica_embed_url", e.target.value)}
            className={`${inputCls} font-mono text-xs`}
            placeholder="https://metrica.yandex.ru/dashboard?id=…&embed=true"
            data-testid="metrica-embed-input"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            В Метрике нажмите «Встроить виджет» → скопируйте ссылку iframe сюда.
            Пусто — виджет в аналитике не показывается. Внешние отчёты не заменяют
            собственную аналитику — они сверяются с ней (п.39).
          </p>
        </div>

        <hr className="border-[var(--color-border)]" />

        <div>
          <label className={labelCls}>
            Telegram — токен бота{" "}
            {form.tg_bot_token_set && (
              <span className="text-xs font-normal text-[var(--color-muted)]">(уже установлен, оставь пустым чтобы не менять)</span>
            )}
          </label>
          <input
            type="password"
            value={form.tg_bot_token}
            onChange={(e) => setField("tg_bot_token", e.target.value)}
            className={inputCls}
            placeholder={form.tg_bot_token_set ? "••••••••" : "123456789:AAEl…"}
            autoComplete="new-password"
            data-testid="tg-token-input"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Создайте бота у @BotFather (команда /newbot) и скопируйте его токен.
          </p>
        </div>

        <div>
          <label className={labelCls}>Telegram — chat_id</label>
          <input
            type="text"
            value={form.tg_chat_id}
            onChange={(e) => setField("tg_chat_id", e.target.value)}
            className={inputCls}
            placeholder="123456789 или @имя_канала"
            data-testid="tg-chat-id-input"
          />
          <p className="mt-1 text-xs text-[var(--color-muted)]">
            Узнать свой id можно у бота @getmyid_bot. Для группы/канала id отрицательный (напр. -1001234567890);
            сначала напишите боту в этот чат одно сообщение. Пусто = уведомления выключены.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={sendTestTelegram}
            disabled={tgTesting}
            className="rounded-[var(--radius-btn)] border-2 border-[var(--color-primary)] px-4 py-1.5 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white disabled:opacity-60"
            data-testid="tg-test-btn"
          >
            {tgTesting ? "Отправляем…" : "Отправить тест в Telegram"}
          </button>
          {tgStatus && (
            <span className="text-sm text-[var(--color-body)]">{tgStatus}</span>
          )}
        </div>
        <p className="text-xs text-[var(--color-muted)]">
          Тест и уведомления используют СОХРАНЁННЫЕ настройки — сначала нажмите «Сохранить».
          Ошибка доставки в Telegram никогда не мешает заказу — он оформится, а письмо придёт как обычно.
        </p>

        <hr className="border-[var(--color-border)]" />

        {/* Task 121: дубли заказов админу на email (письмо шлётся на «Email администратора» выше) */}
        <label className="flex cursor-pointer items-start gap-3 text-sm" data-testid="notify-admin-label">
          <input
            type="checkbox"
            checked={form.notify_admin_email === "1"}
            onChange={(e) => setField("notify_admin_email", e.target.checked ? "1" : "0")}
            className="mt-1 accent-[var(--color-primary)]"
            data-testid="notify-admin-toggle"
          />
          <span>
            <span className="font-medium text-[var(--color-heading)]">
              Дублировать заказы админу на email
            </span>
            <span className="block text-xs text-[var(--color-muted)]">
              Копия каждого заказа уйдёт на «Email администратора» (поле выше). Telegram-уведомления
              работают независимо. По умолчанию включено.
            </span>
          </span>
        </label>
      </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <div className="flex items-center gap-3">
          <button
            type="submit"
            disabled={saving}
            className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-6 py-2 text-sm font-medium text-white transition hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            data-testid="save-main"
          >
            {saving ? "Сохраняем…" : "Сохранить"}
          </button>
          {savedAt && (
            <span className="text-sm text-green-700">✓ Сохранено в {savedAt}</span>
          )}
        </div>
      </div>

      <aside className="space-y-4">
        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-bg-soft)] p-6">
          <h2 className="mb-3 text-lg font-semibold text-[var(--color-heading)]">
            Тест отправки
          </h2>
          <p className="mb-3 text-sm text-[var(--color-muted)]">
            Отправит тестовое письмо с текущими настройками.
          </p>
          <input
            type="email"
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            className={`${inputCls} mb-3`}
            placeholder="куда@отправить.ru"
          />
          <button
            type="button"
            onClick={sendTest}
            disabled={testing}
            className="w-full rounded-[var(--radius-btn)] border-2 border-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white disabled:opacity-60"
          >
            {testing ? "Отправляем…" : "Отправить тест"}
          </button>
          {testStatus && (
            <p className="mt-3 text-sm text-[var(--color-body)]">{testStatus}</p>
          )}
        </div>

        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs text-[var(--color-muted)]">
          <p className="mb-2 font-medium text-[var(--color-heading)]">Настройки Yandex 360:</p>
          <ul className="space-y-1 list-disc pl-4">
            <li>Хост: <code>smtp.yandex.ru</code></li>
            <li>Порт: <code>465</code>, SSL</li>
            <li>Логин: полный email</li>
            <li>Пароль: «пароль приложения» из аккаунта, не обычный</li>
          </ul>
        </div>
      </aside>

      {/* ── Обслуживание: бэкап базы (Task 105) ── */}
      <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6 lg:col-span-2">
        <h2 className="text-lg font-semibold text-[var(--color-heading)]">
          Обслуживание
        </h2>
        <p className="mt-1 text-xs text-[var(--color-muted)]">
          Снимок базы делается консистентным (живой сайт не останавливается) и
          одновременно остаётся в хранилище на сервере — последние 10 копий.
          Скачивайте перед рискованными экспериментами или просто на всякий случай.
        </p>
        <a
          href={`${apiUrl}/admin/db-backup`}
          data-testid="db-backup-btn"
          className="mt-3 inline-flex items-center gap-2 rounded-[var(--radius-btn)] border border-[var(--color-primary)] px-4 py-2 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white"
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 4v10M7.5 10.5 12 15l4.5-4.5" />
            <path d="M4 19h16" />
          </svg>
          Скачать бэкап базы данных
        </a>
      </div>
    </form>
  );
}
