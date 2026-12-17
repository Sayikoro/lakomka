"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  /** Task 141: тестовый идентификатор диалога (страница уже содержит
      другие role=dialog — корзина, контакты, cookie-баннер) */
  testId?: string;
}

export function Modal({ open, onClose, title, children, testId }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;

  // Портал в body: попап не должен попадать в stacking-контексты секций
  // (z-10 обёртка контента, isolate и т.п.) — иначе соседние блоки лягут поверх
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Task 174: lk-pop-backdrop — фон мягко проявляется под любым активным эффектом */}
      <div className="lk-pop-backdrop absolute inset-0 bg-black/50" onClick={onClose} aria-hidden />
      {/* Task 174: lk-pop-panel — на панель ложится выбранный в админке эффект
          появления (класс fx-pop-<key> на <html>, анимации в globals.css) */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid={testId}
        className="lk-pop-panel relative w-full max-w-lg rounded-[var(--radius-card)] bg-white p-6 shadow-xl"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-xl font-semibold text-[var(--color-heading)]">{title}</h2>
          <button
            onClick={onClose}
            aria-label="Закрыть"
            className="-mt-1 text-2xl leading-none text-gray-400 hover:text-gray-700"
          >
            ×
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto pr-1 text-sm leading-relaxed text-gray-700">
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}