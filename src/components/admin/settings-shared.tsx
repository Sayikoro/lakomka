"use client";

/* ============================================================
   Task 175: общие помощники форм настроек.
   Форма настроек разделена на две вкладки — «Основные» (почта,
   SMTP, аналитика и уведомления) и «Витрина» (всё для фронта:
   hero, карточки, анимация попапов, снегопад, PDF по подаркам).
   Одинаковые классы полей, клиентская компрессия картинок и
   загрузчик (hero / снежинка / страница PDF) живут здесь, чтобы
   формы не расползались копиями.
   ============================================================ */

import { useState } from "react";

/* Поля форм — единые во вкладках (Task 175) */
export const inputCls =
  "w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none";

export const labelCls =
  "mb-1 block text-sm font-medium text-[var(--color-heading)]";

/* Сжимаем картинку на клиенте: максимум 2200px по ширине, JPEG 85% */
export async function fileToResizedJpeg(
  file: File,
  maxW = 2200,
  quality = 0.85
): Promise<File> {
  if (!file.type.startsWith("image/")) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxW / bitmap.width);
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", quality)
    );
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", {
      type: "image/jpeg",
    });
  } catch {
    return file;
  }
}

export type SettingsUploadKind = "hero" | "snowflake" | "pdf-page";

/* Загрузчик картинок настроек: /admin/uploads/hero | snowflake | pdf-page.
   Снежинка (SVG) уходит как есть, остальное сжимается; busyKind — какая
   из кнопок сейчас в состоянии «Загружаем…». */
export function useSettingsImageUpload(
  onError: (msg: string | null) => void
): {
  upload: (kind: SettingsUploadKind, file: File) => Promise<string | null>;
  busyKind: SettingsUploadKind | null;
} {
  const [busyKind, setBusyKind] = useState<SettingsUploadKind | null>(null);

  async function upload(
    kind: SettingsUploadKind,
    file: File
  ): Promise<string | null> {
    onError(null);
    setBusyKind(kind);
    try {
      const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
      const fd = new FormData();
      fd.append(
        "file",
        kind === "snowflake" ? file : await fileToResizedJpeg(file)
      );
      const res = await fetch(`${apiUrl}/admin/uploads/${kind}`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        onError(json.error ?? "Не удалось загрузить картинку");
        return null;
      }
      return json.data.url as string;
    } catch {
      onError("Ошибка сети при загрузке картинки");
      return null;
    } finally {
      setBusyKind(null);
    }
  }

  return { upload, busyKind };
}

/* Task 132: строка «обложка / последняя страница» генеративного PDF:
   превью A4-пропорций, кнопка загрузки, поле пути и «Убрать».
   С Task 175 живёт на вкладке «Витрина» (ShopSettingsForm). */
export function PdfCoverRow(props: {
  title: string;
  hint: string;
  value: string;
  uploading: boolean;
  onUpload: (file: File) => void;
  onChange: (url: string) => void;
  testId: string;
}) {
  return (
    <div
      className="rounded-lg border border-[var(--color-border)] p-4"
      data-testid={props.testId}
    >
      <span className="mb-2 block text-sm font-medium text-[var(--color-heading)]">
        {props.title}
      </span>
      <div className="flex items-start gap-4">
        <div className="flex h-28 w-20 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-soft)]">
          {props.value ? (
            /* eslint-disable-next-line @next/next/no-img-element */
            <img
              src={props.value}
              alt={props.title}
              className="h-full w-full object-contain"
            />
          ) : (
            <span className="text-[11px] text-[var(--color-muted)]">нет</span>
          )}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <label className="inline-flex cursor-pointer items-center rounded-[var(--radius-btn)] border-2 border-[var(--color-primary)] px-4 py-1.5 text-sm font-medium text-[var(--color-primary)] transition hover:bg-[var(--color-primary)] hover:text-white">
            {props.uploading ? "Загружаем…" : "Загрузить картинку"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={props.uploading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                props.onUpload(file);
              }}
            />
          </label>
          <input
            type="text"
            value={props.value}
            onChange={(e) => props.onChange(e.target.value)}
            className={inputCls}
            placeholder="/uploads/pdf/… (заполняется кнопкой загрузки)"
          />
          {props.value && (
            <button
              type="button"
              onClick={() => props.onChange("")}
              className="rounded-md border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
            >
              Убрать картинку
            </button>
          )}
          <p className="text-xs text-[var(--color-muted)]">{props.hint}</p>
        </div>
      </div>
    </div>
  );
}
