"use client";

/* «Письма» (Task 163 п.36): вкладка в Настройках — редактор шаблонов
 * писем магазина. Меняются только ТЕКСТЫ (тема и вступление/абзац),
 * HTML-обёртка с таблицей позиций остаётся фирменной — так письмо не
 * можно сломать кривой версткой. Подстановки: {{order_number}}, {{sum}},
 * {{name}}, {{site_url}}. Пустое поле = встроенный текст по умолчанию.
 */

import { useCallback, useEffect, useState } from "react";

interface TplField {
  key: string;
  label: string;
  hint: string;
  multiline?: boolean;
}

const FIELDS: TplField[] = [
  {
    key: "mail_tpl_order_admin_subject",
    label: "Тема письма админу о новом заказе",
    hint: "По умолчанию: «Новый заказ {{order_number}} — {{sum}}»",
  },
  {
    key: "mail_tpl_order_admin_intro",
    label: "Вступление письма админу",
    hint: "По умолчанию: «Поступил новый заказ с сайта.»",
    multiline: true,
  },
  {
    key: "mail_tpl_order_customer_subject",
    label: "Тема письма клиенту о заказе",
    hint: "По умолчанию: «Заказ {{order_number}} — Лакомка»",
  },
  {
    key: "mail_tpl_order_customer_intro",
    label: "Вступление письма клиенту",
    hint: "По умолчанию: «Ваш заказ принят. Менеджер свяжется с вами в рабочее время для подтверждения.»",
    multiline: true,
  },
  {
    key: "mail_tpl_status_confirmed_subject",
    label: "Тема: заказ подтверждён",
    hint: "По умолчанию: «Ваш заказ {{order_number}} подтверждён»",
  },
  {
    key: "mail_tpl_status_confirmed_body",
    label: "Текст: заказ подтверждён",
    hint: "По умолчанию: «Менеджер подтвердил ваш заказ. Мы свяжемся с вами для согласования доставки.»",
    multiline: true,
  },
  {
    key: "mail_tpl_status_shipped_subject",
    label: "Тема: заказ отправлен",
    hint: "По умолчанию: «Заказ {{order_number}} отправлен»",
  },
  {
    key: "mail_tpl_status_shipped_body",
    label: "Текст: заказ отправлен",
    hint: "По умолчанию: «Ваш заказ отправлен. Ожидайте звонка от курьера или уведомления от транспортной компании.»",
    multiline: true,
  },
  {
    key: "mail_tpl_status_cancelled_subject",
    label: "Тема: заказ отменён",
    hint: "По умолчанию: «Заказ {{order_number}} отменён»",
  },
  {
    key: "mail_tpl_status_cancelled_body",
    label: "Текст: заказ отменён",
    hint: "По умолчанию: «К сожалению, ваш заказ был отменён. Если это ошибка — свяжитесь с нами по телефону.»",
    multiline: true,
  },
];

export function MailTemplatesTab() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [values, setValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`${apiUrl}/admin/settings`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json();
      if (res.ok) {
        const map: Record<string, string> = {};
        for (const f of FIELDS) map[f.key] = String((json.data as Record<string, unknown>)?.[f.key] ?? "");
        setValues(map);
      }
    } catch {
      setNote("Ошибка сети");
    } finally {
      setLoading(false);
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function save() {
    setSaving(true);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/admin/settings`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(values),
      });
      const json = await res.json().catch(() => ({}));
      setNote(res.ok ? "Шаблоны сохранены — письма пойдут с новым текстом" : (json.error ?? `Ошибка ${res.status}`));
    } catch {
      setNote("Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <p className="text-sm text-[var(--color-muted)]">Загружаем шаблоны…</p>;
  }

  return (
    <div className="space-y-4" data-testid="mail-templates-tab">
      <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-4 text-xs text-[var(--color-muted)]">
        Подстановки: <code className="font-mono">{"{{order_number}}"}</code> — номер заказа,{" "}
        <code className="font-mono">{"{{sum}}"}</code> — сумма,{" "}
        <code className="font-mono">{"{{name}}"}</code> — имя клиента,{" "}
        <code className="font-mono">{"{{site_url}}"}</code> — адрес сайта.
        Пустое поле — используется встроенный текст. Таблицу позиций и подпись
        редактировать нельзя — они фирменные.
      </div>

      {FIELDS.map((f) => (
        <div key={f.key} className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-4">
          <label className="mb-1 block text-sm font-medium text-[var(--color-heading)]">{f.label}</label>
          <p className="mb-2 text-xs text-[var(--color-muted)]">{f.hint}</p>
          {f.multiline ? (
            <textarea
              rows={3}
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none"
            />
          ) : (
            <input
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className="w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none"
            />
          )}
        </div>
      ))}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-6 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
        >
          {saving ? "Сохраняем…" : "Сохранить шаблоны"}
        </button>
        {note && <span className="text-sm text-[var(--color-body)]">{note}</span>}
      </div>
    </div>
  );
}
