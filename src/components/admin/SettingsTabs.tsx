"use client";

import { useEffect, useState } from "react";
import { SettingsForm } from "./SettingsForm";
import { SiteUpdateTab } from "./SiteUpdateTab";
import { AdminLogTab } from "./AdminLogTab";
import { HealthTab } from "./HealthTab";
import { MaintenanceTab } from "./MaintenanceTab";
import { MailTemplatesTab } from "./MailTemplatesTab";
import type { AdminSettings } from "@/app/admin/settings/page";

/**
 * Настройки с вкладками: «Основные» (почта/витрина/снегопад),
 * «Обновление», «Здоровье» (Task 121), «Журнал» (Task 104),
 * Task 163: «Обслуживание» (бэкапы/БД/rate-limit/задачи) и
 * «Письма» (шаблоны писем магазина).
 * «Текст на страницах» с Task 112 живёт отдельной вкладкой верхнего
 * уровня /admin/page-texts.
 */
export function SettingsTabs({ settings }: { settings: AdminSettings }) {
  const [tab, setTab] = useState<"main" | "update" | "health" | "log" | "maintenance" | "mail">("main");

  /* Task 163: ссылки из чек-листа здоровья вида /admin/settings?tab=… */
  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    const valid = ["main", "update", "health", "log", "maintenance", "mail"];
    if (t && (valid as string[]).includes(t)) {
      void Promise.resolve().then(() => setTab(t as typeof tab));
    }
  }, []);

  const tabCls = (active: boolean) =>
    `rounded-full px-5 py-2 text-sm font-medium transition ${
      active
        ? "bg-[var(--color-primary)] text-white shadow"
        : "border border-[var(--color-border)] bg-[var(--color-card)] text-[var(--color-heading)] hover:border-[var(--color-primary)] hover:text-[var(--color-primary)]"
    }`;

  return (
    <div>
      <div className="mb-6 flex flex-wrap gap-2">
        <button type="button" onClick={() => setTab("main")} className={tabCls(tab === "main")}>
          Основные
        </button>
        <button type="button" onClick={() => setTab("update")} className={tabCls(tab === "update")}>
          Обновление
        </button>
        <button type="button" onClick={() => setTab("health")} className={tabCls(tab === "health")} data-testid="tab-health">
          Здоровье
        </button>
        <button type="button" onClick={() => setTab("maintenance")} className={tabCls(tab === "maintenance")} data-testid="tab-maintenance">
          Обслуживание
        </button>
        <button type="button" onClick={() => setTab("mail")} className={tabCls(tab === "mail")} data-testid="tab-mail">
          Письма
        </button>
        <button type="button" onClick={() => setTab("log")} className={tabCls(tab === "log")}>
          Журнал
        </button>
      </div>

      {tab === "main" ? (
        <SettingsForm initial={settings} />
      ) : tab === "log" ? (
        <AdminLogTab />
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
