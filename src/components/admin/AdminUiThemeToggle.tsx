"use client";

/* Переключатель оформления админки (Task 176): «Стекло» / «Классика».
 *
 * Живёт в сайдбаре ПОД ВСЕМИ пунктами меню (админ-layout). Сделан на
 * GlassTabs из liquid-glass — сегмент-контрол, в котором выбор едет
 * стеклянной линзой (WebGL2), так что переключатель выглядит стеклянным
 * в обоих режимах. Без WebGL2 остаётся аккуратная CSS-заглушка
 * самой библиотеки (fallback-классы GlassTabs).
 *
 * Состоянием владеет admin-layout (useAdminUiTheme), компонент тупой:
 * принимает значение и колбэк. Смена дизайна применяется атрибутом
 * data-admin-ui на <html> — CSS в globals.css перекрашивает панели
 * мгновенно, без перезагрузки страницы.
 */

import type { SVGProps } from "react";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import type { AdminUiTheme } from "@/components/admin/AdminUiTheme";

/* Иконки в стиле линейного набора админки (см. icons.tsx):
 * капля — «Стекло», окошко с рамкой — «Классика». */
function IconGlassDrop(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      width="20"
      height="20"
      {...props}
    >
      <path d="M12 3.5c3.2 3.9 5.5 7 5.5 10a5.5 5.5 0 1 1-11 0c0-3 2.3-6.1 5.5-10Z" />
      <path d="M9.5 13.5a2.5 2.5 0 0 0 2 2.45" opacity="0.7" />
    </svg>
  );
}

function IconClassicWindow(props: SVGProps<SVGSVGElement>) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      width="20"
      height="20"
      {...props}
    >
      <rect x="4" y="4" width="16" height="16" rx="2.5" />
      <path d="M4 9.5h16M9.5 9.5V20" />
    </svg>
  );
}

export function AdminUiThemeToggle({
  value,
  onChange,
}: {
  value: AdminUiTheme;
  onChange: (next: AdminUiTheme) => void;
}) {
  return (
    <GlassTabs
      aria-label="Оформление админки"
      value={value}
      onValueChange={onChange}
      options={[
        {
          value: "glass",
          label: "Стекло",
          icon: <IconGlassDrop className="h-4 w-4" />,
          "aria-label": "Стеклянный дизайн",
        },
        {
          value: "classic",
          label: "Классика",
          icon: <IconClassicWindow className="h-4 w-4" />,
          "aria-label": "Классический дизайн",
        },
      ]}
    />
  );
}
