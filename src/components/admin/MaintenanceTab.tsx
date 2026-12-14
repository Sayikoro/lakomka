"use client";

/* «Обслуживание» (Task 163, Task 164): вкладка в Настройках, super_admin.
 *
 * - БЭКАПЫ: список снимков storage/backups (создаются вручную кнопкой
 *   «Здоровье» и автоматически по интервалу/перед миграциями),
 *   скачать любой, восстановить из любого (с превентивным дампом).
 * - БАЗА: размер, WAL, freelist (фрагментация), таблицы со счётчиками,
 *   кнопки VACUUM / проверка целостности / чистка старой аналитики.
 * - ЗАДАЧИ: фоновые операции порциями с прогрессом (alt, сжатие фото).
 * Task 164: rate-limit монитор и авто-блок входов переехали во вкладку
 * «Безопасность» (RateLimitsPanel) — всё про безопасность в одном месте.
 */

import { useCallback, useEffect, useState } from "react";

interface BackupItem {
  name: string;
  size_bytes: number;
  created_at: number | null;
}

interface DbStats {
  size_bytes: number | null;
  wal_bytes: number;
  page_count: number;
  page_size: number;
  freelist_pages: number;
  tables: { name: string; rows: number | null }[];
}

interface JobItem {
  id: number;
  type: string;
  status: string;
  progress: number;
  total: number;
  note: string;
  log: string[];
  created_at: string;
}

function fmtBytes(n: number | null | undefined): string {
  if (n === null || n === undefined) return "—";
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 / 1024 / 1024).toFixed(1)} ГБ`;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} МБ`;
  if (n >= 1024) return `${Math.round(n / 1024)} КБ`;
  return `${n} Б`;
}

const JOB_LABELS: Record<string, string> = {
  alts_fill: "Заполнить пустые alt у картинок товаров",
  images_compress: "Сжать крупные картинки в media (от 200 КБ)",
};

export function MaintenanceTab() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const [backups, setBackups] = useState<BackupItem[] | null>(null);
  const [stats, setStats] = useState<DbStats | null>(null);
  const [jobs, setJobs] = useState<JobItem[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [restoreName, setRestoreName] = useState("");
  const [restoreConfirm, setRestoreConfirm] = useState("");

  const load = useCallback(async () => {
    try {
      const [b, s, j] = await Promise.all([
        fetch(`${apiUrl}/admin/backups`, { credentials: "include", cache: "no-store" }),
        fetch(`${apiUrl}/admin/db/stats`, { credentials: "include", cache: "no-store" }),
        fetch(`${apiUrl}/admin/jobs`, { credentials: "include", cache: "no-store" }),
      ]);
      if (b.ok) setBackups(((await b.json()).data?.items as BackupItem[]) ?? []);
      if (s.ok) setStats((await s.json()).data as DbStats);
      if (j.ok) setJobs(((await j.json()).data?.items as JobItem[]) ?? []);
    } catch {
      setNote("Ошибка сети");
    }
  }, [apiUrl]);

  useEffect(() => {
    void Promise.resolve().then(() => load());
  }, [load]);

  async function restoreBackup() {
    if (restoreName === "" || restoreConfirm !== "ВОССТАНОВИТЬ") {
      setNote("Введите имя снимка и слово ВОССТАНОВИТЬ");
      return;
    }
    setBusy("restore");
    try {
      const res = await fetch(`${apiUrl}/admin/backups/restore`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ name: restoreName, confirm: restoreConfirm }),
      });
      const json = await res.json().catch(() => ({}));
      setNote(res.ok
        ? `База восстановлена из ${restoreName}. Предохранительный дамп: ${json.data?.safety_dump ?? "—"}`
        : (json.error ?? `Ошибка ${res.status}`));
      setRestoreName("");
      setRestoreConfirm("");
      await load();
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(null);
    }
  }

  async function op(key: string, url: string, body?: object, okText?: string) {
    setBusy(key);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}${url}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      setNote(res.ok ? (okText ?? "Готово") : (json.error ?? `Ошибка ${res.status}`));
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(null);
      await load();
    }
  }

  /* Фоновая задача: создать и запустить цепочку шагов до готовности */
  async function runJob(type: string) {
    setBusy(`job:${type}`);
    setNote(null);
    try {
      const res = await fetch(`${apiUrl}/admin/jobs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ type }),
      });
      const json = await res.json();
      if (!res.ok) {
        setNote(json.error ?? `Ошибка ${res.status}`);
        return;
      }
      /* Начальное состояние задачи — в state через константу: замыкание
         setJobs не должно захватывать изменяемую переменную (react-compiler) */
      const initial = json.data as JobItem;
      setJobs((prev) => [initial, ...(prev ?? []).filter((x) => x.id !== initial.id)]);
      let job: JobItem = initial;
      /* Шаги: каждый POST /jobs/{id}/step обрабатывает порцию; идём,
         пока статус running/queued */
      let guard = 0;
      while (job.status === "running" || job.status === "queued") {
        if (++guard > 400) break;
        const stepRes = await fetch(`${apiUrl}/admin/jobs/${job.id}/step`, {
          method: "POST",
          credentials: "include",
        });
        const stepJson = await stepRes.json();
        if (!stepRes.ok) {
          setNote(stepJson.error ?? `Ошибка шага ${stepRes.status}`);
          break;
        }
        const updated = stepJson.data as JobItem;
        setJobs((prev) => (prev ?? []).map((x) => (x.id === updated.id ? updated : x)));
        job = updated;
      }
      setNote(`Задача «${JOB_LABELS[type] ?? type}» завершена: ${job.progress}/${job.total}`);
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(null);
      await load();
    }
  }

  async function downloadBackup(name: string) {
    setBusy(`dl:${name}`);
    try {
      const res = await fetch(`${apiUrl}/admin/backups/${encodeURIComponent(name)}`, {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setNote(`Не удалось скачать ${name} (${res.status})`);
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setNote("Ошибка сети");
    } finally {
      setBusy(null);
    }
  }

  const btn =
    "rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium transition hover:border-[var(--color-primary)] hover:text-[var(--color-primary)] disabled:pointer-events-none disabled:opacity-40";
  const btnPrimary =
    "rounded-lg border border-[var(--color-primary)] bg-[var(--color-primary)] px-3 py-1.5 text-xs font-medium text-white transition hover:bg-[var(--color-primary-hover)] disabled:opacity-40";
  const dangerBtn =
    "rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-50 disabled:opacity-40";

  return (
    <div className="space-y-6" data-testid="maintenance-tab">
      {note && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          {note}
        </div>
      )}

      {/* ── Бэкапы ── */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">Резервные копии</h3>
        <p className="mb-3 text-xs text-[var(--color-muted)]">
          Снимки БД (последние 10 хранятся автоматически). Восстановление заменяет
          рабочую базу снимком — перед этим автоматически создаётся предохранительный дамп.
        </p>
        {backups === null ? (
          <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
        ) : backups.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">Снимков пока нет.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="backups-table">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase text-[var(--color-muted)]">
                  <th className="p-2">Файл</th>
                  <th className="p-2">Когда</th>
                  <th className="p-2">Размер</th>
                  <th className="p-2"></th>
                </tr>
              </thead>
              <tbody>
                {backups.map((b) => (
                  <tr key={b.name} className="border-b border-[var(--color-border)] last:border-none">
                    <td className="p-2 font-mono text-xs">{b.name}</td>
                    <td className="p-2 text-xs">
                      {b.created_at
                        ? new Date(b.created_at * 1000).toLocaleString("ru-RU", { timeZone: "Asia/Vladivostok", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })
                        : "—"}
                    </td>
                    <td className="p-2 text-xs">{fmtBytes(b.size_bytes)}</td>
                    <td className="p-2 text-right whitespace-nowrap">
                      <button type="button" onClick={() => void downloadBackup(b.name)} disabled={busy !== null} className={`${btn} mr-2`}>
                        скачать
                      </button>
                      <button
                        type="button"
                        onClick={() => setRestoreName(b.name)}
                        disabled={busy !== null}
                        className={dangerBtn}
                      >
                        восстановить
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {restoreName !== "" && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm" data-testid="restore-panel">
            <p className="mb-2 text-red-800">
              Восстановить базу из <span className="font-mono">{restoreName}</span>?
              Текущее состояние сохранится в предохранительном дампе.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={restoreConfirm}
                onChange={(e) => setRestoreConfirm(e.target.value)}
                placeholder="введите ВОССТАНОВИТЬ"
                className="w-56 rounded-lg border border-red-300 px-2 py-1.5 text-sm"
              />
              <button type="button" onClick={() => void restoreBackup()} disabled={busy !== null} className={dangerBtn} data-testid="restore-confirm">
                {busy === "restore" ? "Восстанавливаем…" : "Восстановить"}
              </button>
              <button type="button" onClick={() => { setRestoreName(""); setRestoreConfirm(""); }} className={btn}>
                отмена
              </button>
            </div>
          </div>
        )}
      </section>

      {/* ── База данных ── */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">База данных</h3>
        {stats === null ? (
          <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
        ) : (
          <>
            <p className="mb-2 text-sm text-[var(--color-body)]">
              Размер: <strong>{fmtBytes(stats.size_bytes)}</strong> · WAL: {fmtBytes(stats.wal_bytes)} ·
              свободных страниц: <strong>{stats.freelist_pages}</strong>
              {stats.freelist_pages > 200 && (
                <span className="ml-2 text-amber-700">— база фрагментирована, стоит сделать VACUUM</span>
              )}
            </p>
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" onClick={() => void op("vacuum", "/admin/db/vacuum", undefined, "VACUUM выполнен")} disabled={busy !== null} className={btnPrimary} data-testid="db-vacuum">
                {busy === "vacuum" ? "…" : "VACUUM (сжать базу)"}
              </button>
              <button type="button" onClick={() => void op("integrity", "/admin/db/integrity", undefined, undefined)} disabled={busy !== null} className={btn} data-testid="db-integrity">
                {busy === "integrity" ? "…" : "Проверить целостность"}
              </button>
              <button
                type="button"
                onClick={() => void op("cleanup", "/admin/db/cleanup", { analytics_days: 180 }, "Чистка выполнена")}
                disabled={busy !== null}
                className={btn}
                title="Удалить аналитику старше 180 суток, протухшие лимиты и старый кеш гео"
              >
                {busy === "cleanup" ? "…" : "Чистка старых данных"}
              </button>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-[var(--color-border)]">
              <table className="w-full text-xs">
                <tbody>
                  {stats.tables.map((t) => (
                    <tr key={t.name} className="border-b border-[var(--color-border)] last:border-none">
                      <td className="p-1.5 font-mono">{t.name}</td>
                      <td className="p-1.5 text-right text-[var(--color-muted)]">{t.rows ?? "—"} строк</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* ── Фоновые задачи ── */}
      <section className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)] p-5">
        <h3 className="mb-1 text-base font-semibold text-[var(--color-heading)]">Фоновые задачи</h3>
        <p className="mb-3 text-xs text-[var(--color-muted)]">
          Долгие операции идут порциями с прогрессом — вкладка не блокируется,
          сбой одной позиции не роняет задачу.
        </p>
        <div className="mb-3 flex flex-wrap gap-2">
          {Object.entries(JOB_LABELS).map(([type, label]) => (
            <button
              key={type}
              type="button"
              onClick={() => void runJob(type)}
              disabled={busy !== null}
              className={btn}
              data-testid={`job-run-${type}`}
            >
              {busy === `job:${type}` ? "Выполняем…" : label}
            </button>
          ))}
        </div>
        {jobs === null ? (
          <p className="text-sm text-[var(--color-muted)]">Загружаем…</p>
        ) : jobs.length === 0 ? (
          <p className="text-sm text-[var(--color-muted)]">Задач ещё не было.</p>
        ) : (
          <div className="space-y-2">
            {jobs.map((j) => (
              <div key={j.id} className="rounded-lg border border-[var(--color-border)] p-3" data-testid={`job-${j.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--color-heading)]">
                    #{j.id} · {JOB_LABELS[j.type] ?? j.type}
                  </span>
                  <span className={j.status === "done" ? "text-emerald-700" : j.status === "error" ? "text-red-700" : "text-sky-700"}>
                    {j.status === "done" ? "готово" : j.status === "error" ? "ошибка" : "выполняется"}
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-[var(--color-bg-soft)]">
                  <div
                    className="h-full rounded-full bg-[var(--color-primary)] transition-all"
                    style={{ width: `${j.total > 0 ? Math.min(100, Math.round((j.progress / j.total) * 100)) : 0}%` }}
                  />
                </div>
                <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                  {j.progress}/{j.total} {j.note ? `· ${j.note}` : ""}
                </p>
                {j.log.length > 0 && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-[11px] text-[var(--color-muted)]">лог ({j.log.length})</summary>
                    <ul className="mt-1 max-h-32 overflow-y-auto text-[11px] text-[var(--color-muted)]">
                      {j.log.slice(-15).map((line, i) => (
                        <li key={i} className="truncate">{line}</li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
