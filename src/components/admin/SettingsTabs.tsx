"use client";

import { useEffect, useState } from "react";
import { SettingsForm } from "./SettingsForm";
import { ShopSettingsForm } from "./ShopSettingsForm";
import { SiteUpdateTab } from "./SiteUpdateTab";
import { HealthTab } from "./HealthTab";
import { MaintenanceTab } from "./MaintenanceTab";
import { MailTemplatesTab } from "./MailTemplatesTab";
import { SecurityAdminTab } from "./SecurityAdminTab";
import { AButton } from "./glass-kit";
import type { AdminSettings } from "@/app/admin/settings/page";

/**
 * Настройки с вкладками:
 *  «Основные» — контакты, почта/SMTP, аналитика и уведомления, обслуживание;
 *  «Витрина» (Task 175) — ВСЁ для фронта в отдельной категории: hero и слайдер,
 *    карточки каталога, появление попапов (Task 174), снегопад, PDF по подаркам;
 *  «Обновление», «Здоровье» (Task 121), «Обслуживание» (бэкапы/БД/задачи,
 *  Task 163) и «Письма» (шаблоны писем магазина).
 *  Task 164: «Безопасность» — 2FA, журнал входов с блок-листом, журнал
 *  действий и щит rate-limit собраны в одном месте; отдельная вкладка
 *  «Журнал» (Task 104) ушла внутрь «Безопасности» (ссылки ?tab=log
 *  открывают её же). «Текст на страницах» с Task 112 живёт отдельной
 *  вкладкой верхнего уровня /admin/page-texts.
 *
 *  Каждая форма сохраняет только свои ключи (частичный update бэкенда);
 *  после успешного сохранения патч поднимается сюда (onSaved), чтобы при
 *  переключении вкладок обе формы монтировались с актуальными значениями.
 */
export function SettingsTabs({ settings }: { settings: AdminSettings }) {
  const [tab, setTab] = useState<"main" | "shop" | "update" | "health" | "security" | "maintenance" | "mail">("main");
  /* Свежие значения после сохранений внутри вкладок (Task 175) */
  const [data, setData] = useState<AdminSettings>(settings);
  const mergeSaved = (patch: Partial<AdminSettings>) =>
    setData((d) => ({ ...d, ...patch }));

  /* Ссылки из чек-листа здоровья вида /admin/settings?tab=… */
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    const valid = ["main", "shop", "update", "health", "security", "maintenance", "mail"];
    /* легаси: журнал действий теперь суб-вкладка «Безопасности» */
    if (t === "log") {
      void Promise.resolve().then(() => setTab("security"));
      return;
    }
    if (t && (valid as string[]).includes(t)) {
      void Promise.resolve().then(() => setTab(t as typeof tab));
    }
  }, []);

  /* Task 177: классы таблеток переехали в AButton (BTN_CLASSIC) */

  return (
    <div>
      {/* Task 177: вкладки — AButton (стекло — GlassButton), testid
         сохранены за e2e (task174/task175/task164 кликают tab-shop и др.) */}
      <div className="mb-6 flex flex-wrap items-center gap-2">
        <AButton type="button" onClick={() => setTab("main")} size="md" variant={tab === "main" ? "primary" : "secondary"}>
          Основные
        </AButton>
        <AButton type="button" onClick={() => setTab("shop")} size="md" variant={tab === "shop" ? "primary" : "secondary"} data-testid="tab-shop">
          Витрина
        </AButton>
        <AButton type="button" onClick={() => setTab("update")} size="md" variant={tab === "update" ? "primary" : "secondary"}>
          Обновление
        </AButton>
        <AButton type="button" onClick={() => setTab("security")} size="md" variant={tab === "security" ? "primary" : "secondary"} data-testid="tab-security">
          Безопасность
        </AButton>
        <AButton type="button" onClick={() => setTab("health")} size="md" variant={tab === "health" ? "primary" : "secondary"} data-testid="tab-health">
          Здоровье
        </AButton>
        <AButton type="button" onClick={() => setTab("maintenance")} size="md" variant={tab === "maintenance" ? "primary" : "secondary"} data-testid="tab-maintenance">
          Обслуживание
        </AButton>
        <AButton type="button" onClick={() => setTab("mail")} size="md" variant={tab === "mail" ? "primary" : "secondary"} data-testid="tab-mail">
          Письма
        </AButton>
      </div>

      {tab === "main" ? (
        <SettingsForm initial={data} onSaved={mergeSaved} />
      ) : tab === "shop" ? (
        <ShopSettingsForm initial={data} onSaved={mergeSaved} />
      ) : tab === "security" ? (
        <SecurityAdminTab />
      ) : tab === "health" ? (
        <HealthTab />
      ) : tab === "maintenance" ? (
        <MaintenanceTab />
      ) : tab === "mail" ? (
        <MailTemplatesTab />
      ) : (
        <SiteUpdateTab />
      )}
    </div>
  );
}
