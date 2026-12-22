"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ORDER_STATUSES } from "@/lib/order-status";
/* Task 177: контролы — адаптеры стеклянной темы */
import { AButton, ASelect, ATextarea } from "./glass-kit";

interface Props {
  orderId: number;
  currentStatus: string;
  /** Вызывается после успешной смены статуса (для клиентских страниц,
   *  где данные рендерятся из fetch, а не из серверного дерева) */
  onChanged?: () => void;
}

export function StatusChanger({ orderId, currentStatus, onChanged }: Props) {
  const router = useRouter();
  const [status, setStatus] = useState(currentStatus);
  const [comment, setComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const res = await fetch(`${apiUrl}/admin/orders/${orderId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ status, comment }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось изменить статус");
        return;
      }
      setComment("");
      onChanged?.();
      router.refresh();
    } catch {
      setError("Ошибка сети");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--color-heading)]">
          Новый статус
        </label>
        <ASelect
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="w-full"
        >
          {ORDER_STATUSES.map((s) => (
            <option key={s.value} value={s.value}>
              {s.label}
            </option>
          ))}
        </ASelect>
      </div>

      <div>
        <label className="mb-1 block text-xs font-medium text-[var(--color-heading)]">
          Комментарий (опционально)
        </label>
        <ATextarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          rows={2}
          placeholder="Например: подтверждено по телефону"
          className="w-full"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-2 text-xs text-red-700">
          {error}
        </div>
      )}

      <AButton
        type="submit"
        disabled={submitting || status === currentStatus}
        variant="primary"
        size="md"
        className="w-full"
      >
        {submitting ? "Сохраняем…" : "Изменить статус"}
      </AButton>
    </form>
  );
}