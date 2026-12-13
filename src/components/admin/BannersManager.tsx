"use client";

/* Баннеры/акции (Task 163 п.25): управление промо-блоками главной.
 * Картинка — из медиа-галереи (/uploads), ссылка — любая (внутренняя
 * или внешняя), период показа — от/до (пусто = всегда), порядок —
 * числом (меньше = выше). Витрина показывает активные «сейчас». */

import { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { MediaGallery } from "@/components/admin/MediaGallery";
import { useConfirm } from "@/components/admin/Feedback";

interface Banner {
  id: number;
  title: string;
  image_url: string;
  link_url: string;
  place: string;
  sort_order: number;
  active: number;
  starts_at: string | null;
  ends_at: string | null;
  created_at: string;
}

export function BannersManager() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const { confirm } = useConfirm();
  const [items, setItems] = useState<Banner[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  /* Новая форма / правка существующего */
  const [editing, setEditing] = useState<Partial<Banner> | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`${apiUrl}/admin/banners`, {
        credentials: "include",
        cache: "no-store",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setItems((json.data?.items as Banner[]) ?? []);
    } catch {
      setError("Ошибка сети");
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function save() {
    if (!editing) return;
    if (!editing.image_url) {
      setError("Выберите картинку баннера");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const isNew = editing.id === undefined;
      const res = await fetch(isNew ? `${apiUrl}/admin/banners` : `${apiUrl}/admin/banners/${editing.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          title: editing.title ?? "",
          image_url: editing.image_url,
          link_url: editing.link_url ?? "",
          active: editing.active ?? 1,
          sort_order: editing.sort_order ?? 0,
          starts_at: editing.starts_at || null,
          ends_at: editing.ends_at || null,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      setNote(isNew ? "Баннер создан" : "Баннер сохранён");
      setEditing(null);
      await load();
    } catch {
      setError("Ошибка сети");
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(b: Banner) {
    try {
      await fetch(`${apiUrl}/admin/banners/${b.id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ active: b.active === 1 ? 0 : 1 }),
      });
      await load();
    } catch {
      setError("Ошибка сети");
    }
  }

  async function remove(b: Banner) {
    const ok = await confirm({
      title: "Удалить баннер?",
      message: `«${b.title || b.image_url}» исчезнет с витрины.`,
      confirmLabel: "Удалить",
      danger: true,
      imageUrl: b.image_url,
      imageAlt: b.title,
    });
    if (!ok) return;
    try {
      await fetch(`${apiUrl}/admin/banners/${b.id}`, { method: "DELETE", credentials: "include" });
      await load();
    } catch {
      setError("Ошибка сети");
    }
  }

  /* Загрузка картинки прямо в /uploads/media (тот же эндпоинт, что
     у файлового менеджера) — потом выбрать её в форме */
  async function uploadImage(file: File) {
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("path", "media");
      const res = await fetch(`${apiUrl}/admin/files/upload`, {
        method: "POST",
        credentials: "include",
        body: fd,
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error ?? "Не удалось загрузить картинку");
        return;
      }
      const url = json.data?.public_url ?? json.data?.url;
      if (url) setEditing((cur) => ({ ...(cur ?? {}), image_url: String(url) }));
    } catch {
      setError("Ошибка сети");
    } finally {
      setUploading(false);
      if (imgInputRef.current) imgInputRef.current.value = "";
    }
  }

  const input =
    "w-full rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm focus:border-[var(--color-primary)] focus:outline-none";
  const label = "mb-1 block text-sm font-medium text-[var(--color-heading)]";
  const btn =
    "rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]";

  return (
    <div className="space-y-6" data-testid="banners-page">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-[var(--color-muted)]">
          Баннеры показываются на главной между плитками «Скидка/Доставка/Оплата»
          и счётчиком «До Нового года». Активные «сейчас» — по датам периода.
        </p>
        <button
          type="button"
          onClick={() => setEditing({ active: 1, place: "home_top", sort_order: 0 })}
          className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-5 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)]"
        >
          + Новый баннер
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>
      )}
      {note && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{note}</div>
      )}

      {editing !== null && (
        <div className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-6" data-testid="banner-form">
          <h3 className="mb-4 text-lg font-semibold text-[var(--color-heading)]">
            {editing.id === undefined ? "Новый баннер" : `Правка баннера #${editing.id}`}
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={label}>Картинка *</label>
              <div className="flex items-center gap-3">
                {editing.image_url ? (
                  <Image
                    src={editing.image_url}
                    alt="Картинка баннера"
                    width={120}
                    height={60}
                    className="h-[60px] w-[120px] rounded-lg border border-[var(--color-border)] object-cover"
                    unoptimized
                  />
                ) : (
                  <div className="flex h-[60px] w-[120px] items-center justify-center rounded-lg border border-dashed border-[var(--color-border)] text-xs text-[var(--color-muted)]">
                    не выбрана
                  </div>
                )}
                <input
                  ref={imgInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void uploadImage(f);
                  }}
                />
                <button type="button" onClick={() => imgInputRef.current?.click()} disabled={uploading} className={btn}>
                  {uploading ? "Загрузка…" : "Загрузить"}
                </button>
                <button type="button" onClick={() => setGalleryOpen(true)} className={btn}>
                  Из галереи
                </button>
              </div>
            </div>
            <div>
              <label className={label}>Ссылка (куда ведёт клик)</label>
              <input
                value={editing.link_url ?? ""}
                onChange={(e) => setEditing({ ...editing, link_url: e.target.value })}
                placeholder="/catalog или https://…"
                className={input}
              />
              <p className="mt-1 text-xs text-[var(--color-muted)]">Пусто — баннер без ссылки.</p>
            </div>
            <div>
              <label className={label}>Подпись (alt)</label>
              <input
                value={editing.title ?? ""}
                onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                placeholder="Например: Скидка 15% на наборы до 31 декабря"
                className={input}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={label}>Показывать с</label>
                <input
                  type="date"
                  value={editing.starts_at ?? ""}
                  onChange={(e) => setEditing({ ...editing, starts_at: e.target.value })}
                  className={input}
                />
              </div>
              <div>
                <label className={label}>до (включительно)</label>
                <input
                  type="date"
                  value={editing.ends_at ?? ""}
                  onChange={(e) => setEditing({ ...editing, ends_at: e.target.value })}
                  className={input}
                />
              </div>
            </div>
            <div className="flex items-end gap-4">
              <div>
                <label className={label}>Порядок</label>
                <input
                  type="number"
                  value={editing.sort_order ?? 0}
                  onChange={(e) => setEditing({ ...editing, sort_order: Number(e.target.value) })}
                  className="w-24 rounded-lg border border-[var(--color-border)] px-3 py-2 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={(editing.active ?? 1) === 1}
                  onChange={(e) => setEditing({ ...editing, active: e.target.checked ? 1 : 0 })}
                  className="accent-[var(--color-primary)]"
                />
                Включён
              </label>
            </div>
          </div>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="rounded-[var(--radius-btn)] bg-[var(--color-primary)] px-6 py-2 text-sm font-medium text-white hover:bg-[var(--color-primary-hover)] disabled:opacity-60"
            >
              {saving ? "Сохраняем…" : "Сохранить"}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-[var(--radius-btn)] border border-[var(--color-border)] px-6 py-2 text-sm">
              Отмена
            </button>
          </div>
        </div>
      )}

      {items === null ? (
        <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
      ) : items.length === 0 ? (
        <p className="py-8 text-center text-sm text-[var(--color-muted)]">
          Баннеров нет — главная живёт без промо-блоков.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm" data-testid="banners-table">
            <thead>
              <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                <th className="p-2.5">Картинка</th>
                <th className="p-2.5">Подпись</th>
                <th className="p-2.5">Ссылка</th>
                <th className="p-2.5">Период</th>
                <th className="p-2.5">Порядок</th>
                <th className="p-2.5">Статус</th>
                <th className="p-2.5"></th>
              </tr>
            </thead>
            <tbody>
              {items.map((b) => (
                <tr key={b.id} className="border-b border-[var(--color-border)] last:border-none">
                  <td className="p-2.5">
                    <Image
                      src={b.image_url}
                      alt={b.title || "баннер"}
                      width={80}
                      height={40}
                      className="h-10 w-20 rounded border border-[var(--color-border)] object-cover"
                      unoptimized
                    />
                  </td>
                  <td className="p-2.5 text-xs">{b.title || "—"}</td>
                  <td className="p-2.5 max-w-[200px] truncate text-xs">{b.link_url || "—"}</td>
                  <td className="p-2.5 whitespace-nowrap text-xs">
                    {b.starts_at || "…"} — {b.ends_at || "…"}
                  </td>
                  <td className="p-2.5 text-xs">{b.sort_order}</td>
                  <td className="p-2.5 text-xs">
                    {b.active === 1 ? (
                      <span className="inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                        вкл.
                      </span>
                    ) : (
                      <span className="inline-block rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                        выкл.
                      </span>
                    )}
                  </td>
                  <td className="p-2.5 text-right whitespace-nowrap">
                    <button type="button" onClick={() => setEditing(b)} className={`${btn} mr-2`}>
                      правка
                    </button>
                    <button type="button" onClick={() => void toggleActive(b)} className={`${btn} mr-2`}>
                      {b.active === 1 ? "выключить" : "включить"}
                    </button>
                    <button type="button" onClick={() => void remove(b)} className="text-xs text-[var(--color-muted)] hover:text-red-600">
                      удалить
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <MediaGallery
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        accept="image"
        onPick={(picked) => {
          const first = picked.find((p) => p.kind === "image");
          if (first) setEditing((cur) => ({ ...(cur ?? {}), image_url: first.url }));
        }}
      />
    </div>
  );
}
