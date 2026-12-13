"use client";

/* Task 167 (пп.3 и 7 из топ-50): общие состояния таблиц админки.
 *
 *  - TableSkeleton: загрузочные «косточки» вместо пустой таблицы —
 *    список на глазах «собирается», а не моргает белым экраном;
 *  - EmptyState: осмысленный пустой экран с кнопками действий
 *    («Добавить товар», «Сбросить фильтры») — раньше в таблице
 *    оставалась безликая строка «Ничего не найдено». */

export function TableSkeleton({
  rows = 8,
  cols = 7,
  testId,
}: {
  rows?: number;
  cols?: number;
  testId?: string;
}) {
  return (
    <div
      data-testid={testId}
      aria-hidden="true"
      className="rounded-[var(--radius-card)] border border-[var(--color-border)] bg-[var(--color-card)]"
    >
      {/* строка-шапка */}
      <div className="flex gap-4 border-b border-[var(--color-border)] p-3">
        {Array.from({ length: cols }).map((_, i) => (
          <div
            key={`h${i}`}
            className={`h-3 animate-pulse rounded bg-[var(--color-bg-soft)] ${
              i === 0 ? "w-28" : i === cols - 1 ? "ml-auto w-20" : "w-16"
            }`}
          />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="flex items-center gap-4 border-b border-[var(--color-border)] p-3 last:border-none"
        >
          {Array.from({ length: cols }).map((_, i) => (
            <div
              key={`c${i}`}
              className={`h-4 animate-pulse rounded bg-[var(--color-bg-soft)] ${
                i === 0 ? "w-56" : i === cols - 1 ? "ml-auto w-24" : "w-14"
              }`}
              /* задержка по строкам — «волна» вместо одновременной пульсации */
              style={{ animationDelay: `${r * 70}ms` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  hint,
  testId,
  children,
}: {
  title: string;
  hint?: string;
  testId?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      className="flex flex-col items-center gap-2.5 p-10 text-center"
    >
      <svg
        width="44"
        height="44"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="text-[var(--color-muted)]"
        aria-hidden="true"
      >
        <polyline points="3 14 5 14 8 5 11 14 13 14" />
        <path d="M14 8h5a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3" />
        <circle cx="18.5" cy="18.5" r="2.5" />
        <circle cx="5.5" cy="18.5" r="2.5" />
      </svg>
      <p className="text-sm font-medium text-[var(--color-heading)]">{title}</p>
      {hint && (
        <p className="max-w-md text-xs leading-relaxed text-[var(--color-muted)]">
          {hint}
        </p>
      )}
      {children && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
          {children}
        </div>
      )}
    </div>
  );
}
