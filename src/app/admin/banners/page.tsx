import { BannersManager } from "@/components/admin/BannersManager";

/* Баннеры/акции (Task 163 п.25) — управление промо-блоками главной.
 * Данные тянет клиентский BannersManager с живого /api/admin/banners
 * (список маленький, серверный snapshot не нужен). */
export const metadata = {
  title: "Баннеры — Лакомка",
};

export default function AdminBannersPage() {
  return (
    <div>
      <h1 className="mb-1 text-[24px] font-semibold leading-tight text-[var(--color-heading)]">
        Баннеры
      </h1>
      <p className="mb-6 text-sm text-[var(--color-muted)]">
        Промо-блоки на главной: картинка, ссылка, период показа
      </p>
      <BannersManager />
    </div>
  );
}
