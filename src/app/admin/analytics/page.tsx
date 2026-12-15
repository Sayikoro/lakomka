"use client";

/* ============================================================
   Аналитика (Task 133): собственная статистика посещений витрины
   + защита от автоматизированных систем.

   Разделы страницы:
   - сводка за период (сессии, люди/боты, просмотры, клики, события);
   - популярные подарки (просмотры карточек, «в корзину», обложка, цена);
   - страницы витрины (просмотры, средний доскролл, среднее время);
   - источники заходов (referrer по доменам);
   - посетители: сессии с фильтром все/люди/заказы/боты/заблокированные,
     заказы отдельной графой (Task 170), таймлайн визита («Визит») без
     обрезки длинных цепочек кликов («Показать ещё», Task 170),
     блокировка/разблокировка IP;
   - постоянные посетители с карточкой всего поведения (Task 162);
   - боты и краулеры на публичных API.

   Task 170: ВСЕ таблицы аналитики — с серверной пагинацией и выбором
   количества строк 20/50/100 (сессии — раньше жёсткий лимит 60, боты —
   60, таймлайн — 300, постоянные посетители листались только по 20),
   чтобы ранние визиты и клики были видны всегда.

   Task 171: карточка визита «🧭 Визит» переработана под человека:
   шапка с понятными цифрами (длительность, клики, корзина — честные
   счётчики за ВЕСЬ визит от бэкенда, даже когда загружена первая сотня
   событий), браузер/ОС из User-Agent, посадочная по-русски; ход визита
   разбит на ШАГИ по страницам (pageview открывает шаг, клики/подарки
   ложатся внутрь), клики описаны по-человечески («Клик по кнопке
   „В корзину“») вместо сырого дампа meta, время шага — с секундами
   (fmtKhabClock), добавление в корзину подсвечено зелёным.

   Данные: GET /api/admin/analytics/* (просмотр — все роли),
   блокировка/разблокировка — редактор+, очистка — супер-админ.
   ============================================================ */

import { useCallback, useEffect, useState } from "react";
import { useConfirm, useToast } from "@/components/admin/Feedback";
import { DailyChart, type DayRow } from "@/components/admin/DailyChart";
import { fmtKhabClock, parseStamp } from "@/lib/stamps";
import { ORDER_STATUS_LABELS } from "@/lib/order-status";

interface Period {
  sessions: number;
  humans: number;
  bots: number;
  suspected: number;
  views: number;
  events: number;
  pageviews: number;
  clicks: number;
  gift_views: number;
  cart_adds: number;
}
interface Today {
  sessions: number;
  views: number;
  events: number;
}
interface GiftRow {
  slug: string;
  name: string;
  views: number;
  cart_adds: number;
  /* Task 139: конверсия просмотр → «в корзину», % */
  conv: number | null;
  sessions: number;
  price_kopecks: number | null;
  cover: string | null;
}
interface PageRow {
  path: string;
  views: number;
  scroll: number | null;
  time: number | null;
}
interface SourceRow {
  source: string;
  sessions: number;
}

/* Task 162: UTM-метки постоянных посетителей — детально откуда заходили */
interface UtmSourceRow {
  source: string;
  medium: string;
  campaign: string;
  visitors: number;
  visits: number;
}

/* Task 162: постоянный посетитель (кука lk_vid на 400 дней) */
interface VisitorRow {
  vid: string;
  visits: number;
  bot_visits: number;
  pageviews: number;
  first_seen: string;
  last_seen: string;
  first_referrer: string;
  last_referrer: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_content: string;
  utm_term: string;
  user_agent: string;
  /* Task 169: сколько заказов сделал этот посетитель (orders.visitor_vid) */
  orders: number;
}
interface VisitorsSummary {
  total: number;
  humans: number;
  bots: number;
  returned: number;
}
interface SessionRow {
  id: number;
  sid: string;
  ip_hash: string;
  ip_mask: string;
  user_agent: string;
  is_bot: number;
  bot_reason: string;
  blocked: number;
  referrer: string;
  landing: string;
  screen: string;
  views: number;
  events: number;
  first_seen: string;
  last_seen: string;
  /* Task 169: кука постоянного посетителя и его заказы (подсветка) */
  vid: string;
  orders: number;
  /* Task 134: отпечаток и ввод */
  bot_score: number;
  webdriver: number;
  mouse_moves: number;
  touches: number;
  key_downs: number;
  no_input: number;
  accept_lang: number;
  fp: string;
}
interface BotRow {
  ua: string;
  ip_hash: string;
  ip_mask: string;
  hits: number;
  paths: number;
  last_seen: string;
}
interface BlockRow {
  ip_hash: string;
  ip_mask: string;
  reason: string;
  created_at: string;
}
interface TimelineEvent {
  type: string;
  path: string;
  gift_slug: string;
  gift_name: string;
  meta: Record<string, string | number>;
  created_at: string;
}

/* Task 162: карточка посетителя — таймлайн-событие с привязкой к визиту */
interface VisitorTimelineEvent extends TimelineEvent {
  session_id: number;
}

/* Task 162: ответ GET /admin/analytics/visitors/{vid} — всё, что
   собрано о посетителе: профиль, все его визиты, полный таймлайн,
   агрегаты по страницам и типам событий. */
interface VisitorDetail {
  visitor: VisitorRow & { ip_hash: string; ip_mask: string };
  sessions: SessionRow[];
  timeline: VisitorTimelineEvent[];
  pages: { path: string; views: number; visits: number }[];
  event_types: Record<string, number>;
  /* Task 163: входы в админку с этой куки lk_vid (кука входившего) */
  admin_logins: { ip: string; email: string; browser: string; os: string; device: string; country: string; created_at: string }[];
  /* Task 169: заказы этого посетителя (связка orders.visitor_vid) */
  orders: { id: number; order_number: string; status: string; total_kopecks: number; created_at: string }[];
  totals: { sessions: number; events: number };
}

interface Summary {
  days: number;
  period: Period;
  today: Today;
  blocked_ips: number;
  visitors: VisitorsSummary | null;
  funnel: Funnel;
  micro: Micro;
  gifts: GiftRow[];
  pages: PageRow[];
  sources: SourceRow[];
  utm_sources: UtmSourceRow[];
}

/* Task 163 (п.16): воронка конверсии за период */
interface Funnel {
  sessions: number;
  gift_views: number;
  cart_adds: number;
  orders: number;
  orders_with_vid: number;
  conv_view: number | null;
  conv_cart: number | null;
  conv_order: number | null;
}

/* Task 163 (п.18): микро-конверсии — контакты и PDF */
interface Micro {
  contacts: { kind: string; count: number; sessions: number }[];
  pdfs: { alias: string; title: string; count: number; sessions: number }[];
}

const EVENT_LABELS: Record<string, string> = {
  pageview: "Страница",
  click: "Клик",
  scroll: "Скролл",
  gift_view: "Открыл подарок",
  cart_add: "В корзину",
  leave: "Ушёл со страницы",
  gift_share: "Поделился",
  contact_click: "Клик по контакту",
  pdf_open: "Открыл PDF",
};

const CONTACT_LABELS: Record<string, string> = {
  phone: "Телефон",
  whatsapp: "WhatsApp",
  email: "Почта",
  max: "МАКС",
};

/* ═══════════ Task 171: понятная карточка визита — хелперы ═══════════ */

/** Длительность по-человечески: «45 с», «1 мин 20 с», «1 ч 05 мин». */
function fmtDur(sec: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "";
  if (sec < 60) return `${sec} с`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  if (m < 60) return s > 0 ? `${m} мин ${s} с` : `${m} мин`;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return mm > 0 ? `${h} ч ${mm} мин` : `${h} ч`;
}

/** Браузер и ОС одной строкой из User-Agent: «Chrome 126 · Windows». */
function parseUa(ua: string): string {
  if (!ua) return "";
  const ver = (re: RegExp) => (ua.match(re)?.[1] ?? "").split(".")[0];
  let browser = "";
  if (/YaBrowser\//.test(ua)) browser = `Яндекс.Браузер ${ver(/YaBrowser\/([\d.]+)/)}`;
  else if (/Edg\//.test(ua)) browser = `Edge ${ver(/Edg\/([\d.]+)/)}`;
  else if (/OPR\//.test(ua)) browser = `Opera ${ver(/OPR\/([\d.]+)/)}`;
  else if (/Firefox\//.test(ua)) browser = `Firefox ${ver(/Firefox\/([\d.]+)/)}`;
  else if (/Chromium\//.test(ua)) browser = `Chromium ${ver(/Chromium\/([\d.]+)/)}`;
  else if (/Chrome\//.test(ua)) browser = `Chrome ${ver(/Chrome\/([\d.]+)/)}`;
  else if (/Safari\//.test(ua)) browser = "Safari";
  let os = "";
  if (/Windows NT/.test(ua)) os = "Windows";
  else if (/Android/.test(ua)) os = "Android";
  else if (/iPhone|iPad|iPod/.test(ua)) os = "iOS";
  else if (/Mac OS X/.test(ua)) os = "macOS";
  else if (/Linux/.test(ua)) os = "Linux";
  return [browser, os].filter(Boolean).join(" · ");
}

/** Понятное название страницы маршрута (подарок — по имени из событий). */
function pageTitleOf(path: string, giftNames: Map<string, string>): string {
  const p = (path ?? "").split("?")[0].replace(/\/+$/, "") || "/";
  if (p === "/") return "Главная";
  if (p === "/cart") return "Корзина";
  if (p === "/checkout") return "Оформление заказа";
  if (p === "/order") return "Заказ оформлен";
  if (p === "/catalog") return "Каталог";
  if (p === "/catalogs") return "Каталоги (PDF)";
  if (p === "/privacy") return "Конфиденциальность";
  const m = p.match(/^\/product\/([^/]+)$/);
  if (m) {
    const slug = decodeURIComponent(m[1]);
    return `Подарок: ${giftNames.get(slug) ?? slug}`;
  }
  return p;
}

/** Имена подарков «slug → название» из событий визита (для заголовков шагов). */
function giftNamesOf(events: TimelineEvent[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const ev of events) {
    if (ev.gift_slug && ev.gift_name) map.set(ev.gift_slug, ev.gift_name);
  }
  return map;
}

/** Человекочитаемое описание события: клик — ПО ЧЕМУ, корзина — ЧТО положил. */
function eventText(ev: TimelineEvent): string {
  const meta = ev.meta ?? {};
  const name = ev.gift_name || ev.gift_slug || "";
  switch (ev.type) {
    case "click": {
      const tag = String(meta.tag ?? "");
      const text = String(meta.text ?? "").trim();
      const noun = tag === "a" ? "по ссылке" : tag === "button" ? "по кнопке" : "по элементу";
      return text ? `Клик ${noun} «${text}»` : `Клик ${noun}`;
    }
    case "gift_view":
      return name ? `Смотрел подарок «${name}»` : "Смотрел подарок";
    case "cart_add":
      return name ? `В корзину: «${name}»` : "Добавил в корзину";
    case "gift_share":
      return name
        ? `Поделился подарком «${name}»${meta.channel ? ` (${String(meta.channel)})` : ""}`
        : "Поделился подарком";
    case "contact_click": {
      const kind = String(meta.kind ?? "");
      return `Клик по контакту: ${CONTACT_LABELS[kind] ?? (kind || "—")}`;
    }
    case "pdf_open":
      return `Открыл PDF${meta.title ? ` «${String(meta.title)}»` : ""}`;
    case "scroll":
      return `Доскроллил до ${meta.pct ?? "—"}%`;
    case "leave":
      return "Ушёл со страницы";
    default:
      return EVENT_LABELS[ev.type] ?? ev.type;
  }
}

/** Шаг визита: страница + всё, что человек на ней делал. */
interface VisitStep {
  title: string;
  path: string;
  /** pageview-событие (заголовок шага-«li») или null — события до первого маршрута. */
  header: TimelineEvent | null;
  /** Остальные события шага (клики, подарки, скролл, уход). */
  events: TimelineEvent[];
  start: Date | null;
  leaveSec: number | null;
}

function attachStepEvent(st: VisitStep, ev: TimelineEvent): void {
  st.events.push(ev);
  if (ev.type === "leave") {
    const sec = Number(ev.meta?.sec);
    if (Number.isFinite(sec)) st.leaveSec = sec;
  }
}

/** Task 171: визит по шагам — pageview открывает шаг, остальные события
 *  ложатся в текущий шаг; scroll/leave привязываются к своей странице
 *  (path), даже если поток событий их разорвал. Каждый рендер-«li»
 *  соответствует ровно одному событию (pageview — заголовок шага,
 *  остальные — строки внутри шага). */
function groupVisitSteps(events: TimelineEvent[]): VisitStep[] {
  const giftNames = giftNamesOf(events);
  const steps: VisitStep[] = [];
  let cur: VisitStep | null = null;
  for (const ev of events) {
    if (ev.type === "pageview") {
      cur = {
        title: pageTitleOf(ev.path, giftNames),
        path: ev.path,
        header: ev,
        events: [],
        start: parseStamp(ev.created_at),
        leaveSec: null,
      };
      steps.push(cur);
      continue;
    }
    if (!cur) {
      cur = {
        title: "Начало визита",
        path: "",
        header: null,
        events: [],
        start: parseStamp(ev.created_at),
        leaveSec: null,
      };
      steps.push(cur);
    }
    if ((ev.type === "scroll" || ev.type === "leave") && ev.path && cur.path !== ev.path) {
      const found = [...steps].reverse().find((st) => st.path === ev.path);
      if (found) {
        attachStepEvent(found, ev);
        continue;
      }
    }
    attachStepEvent(cur, ev);
  }
  return steps;
}

/** Длительность шага: из leave события, иначе — до начала следующего шага;
 *  для последнего шага (если визит полностью загружен) — до конца записи. */
function stepDuration(
  st: VisitStep,
  i: number,
  steps: VisitStep[],
  fullyLoaded: boolean,
  lastSeen: string | null,
): number | null {
  if (st.leaveSec != null) return st.leaveSec;
  if (st.start == null) return null;
  if (i < steps.length - 1) {
    const next = steps[i + 1];
    if (next.start && next.start.getTime() > st.start.getTime()) {
      return Math.round((next.start.getTime() - st.start.getTime()) / 1000);
    }
    return null;
  }
  if (fullyLoaded && lastSeen) {
    const end = parseStamp(lastSeen);
    if (!Number.isNaN(end.getTime()) && end.getTime() > st.start.getTime()) {
      return Math.round((end.getTime() - st.start.getTime()) / 1000);
    }
  }
  return null;
}

function fmtTime(iso: string): string {
  /* Task 169: штампы из базы — хабаровские (date('c')/миграция 016);
     наивные старые строки считает UTC. Всегда показываем по Хабаровску,
     независимо от таймзоны браузера. */
  const d = parseStamp(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("ru-RU", {
    timeZone: "Asia/Vladivostok",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtNum(n: number): string {
  return n.toLocaleString("ru-RU");
}

function fmtPrice(kopecks: number | null): string {
  if (kopecks == null) return "—";
  return `${Math.round(kopecks / 100).toLocaleString("ru-RU")} ₽`;
}

function shortUa(ua: string, max = 60): string {
  const one = ua.replace(/\s+/g, " ").trim();
  return one.length > max ? `${one.slice(0, max)}…` : one;
}

function hostOf(ref: string): string {
  if (!ref) return "";
  try {
    return new URL(ref).host;
  } catch {
    return ref.slice(0, 40);
  }
}

/** Человек с высоким баллом «похожести на бота» (Task 134). */
const SUSPICION_THRESHOLD = 30;

/** Отпечаток сессии (fp — JSON-строка от бэкенда) для модалки таймлайна. */
interface Fingerprint {
  wd: number;
  chrome: number;
  plugins: number;
  langs: number;
  tz: string;
  touch: number;
  al: number;
}

function parseFp(fp: string): Fingerprint | null {
  if (!fp) return null;
  try {
    const j = JSON.parse(fp) as Partial<Fingerprint>;
    return {
      wd: Number(j.wd ?? 0),
      chrome: Number(j.chrome ?? 0),
      plugins: Number(j.plugins ?? 0),
      langs: Number(j.langs ?? 0),
      tz: String(j.tz ?? ""),
      touch: Number(j.touch ?? 0),
      al: Number(j.al ?? 0),
    };
  } catch {
    return null;
  }
}

function Card({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div
      data-testid="analytics-card"
      className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] p-4"
    >
      <p className="text-xs uppercase tracking-wide text-[var(--color-muted)]">{label}</p>
      <p className="mt-1 text-2xl font-semibold text-[var(--color-heading)]">{value}</p>
      {hint && <p className="mt-1 text-xs text-[var(--color-muted)]">{hint}</p>}
    </div>
  );
}

const TYPE_BADGE: Record<string, string> = {
  pageview: "bg-blue-100 text-blue-800",
  click: "bg-amber-100 text-amber-800",
  scroll: "bg-teal-100 text-teal-800",
  gift_view: "bg-fuchsia-100 text-fuchsia-800",
  cart_add: "bg-green-100 text-green-800",
  leave: "bg-gray-100 text-gray-700",
  gift_share: "bg-sky-100 text-sky-800",
  contact_click: "bg-indigo-100 text-indigo-800",
  pdf_open: "bg-orange-100 text-orange-800",
};

/** Строка события таймлайна (общая для «Визита» и «Карточки посетителя»).
 *  Task 171: сырой дамп meta («tag: button · text: …») заменён человеко­
 *  читаемым текстом («Клик по кнопке „Каталог“»), у клика-ссылки цель —
 *  отдельной моно-строкой; добавление в корзину подсвечено зелёным.
 *  clock=true — «ЧЧ:ММ:СС» (карточка визита), иначе «ДД.ММ, ЧЧ:ММ»
 *  (карточка посетителя, где визиты растянуты по дням). */
function EventItem({ ev, clock = false }: { ev: TimelineEvent; clock?: boolean }) {
  const text = eventText(ev);
  const href = ev.type === "click" ? String(ev.meta?.href ?? "") : "";
  const isCart = ev.type === "cart_add";
  return (
    <li
      className={`flex items-start gap-2 rounded-lg px-3 py-1.5 text-[13px] ${
        isCart
          ? "border border-[var(--color-order-border)] bg-[var(--color-order-soft)]"
          : "bg-[var(--color-bg-soft)]"
      }`}
    >
      <span
        className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${
          isCart ? "bg-green-600 text-white" : TYPE_BADGE[ev.type] ?? "bg-gray-100 text-gray-700"
        }`}
      >
        {EVENT_LABELS[ev.type] ?? ev.type}
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={`block truncate ${
            isCart ? "font-medium text-[var(--color-heading)]" : "text-[var(--color-body)]"
          }`}
        >
          {text}
        </span>
        {href && href !== ev.path && (
          <span className="block truncate font-mono text-[11px] text-[var(--color-muted)]" title={href}>
            {href}
          </span>
        )}
      </span>
      <span className="shrink-0 text-[11px] text-[var(--color-muted)]">
        {clock ? fmtKhabClock(ev.created_at) : fmtTime(ev.created_at)}
      </span>
    </li>
  );
}

/** Task 162: уникальные непустые значения (для экранов/IP/таймзон карточки). */
function uniqOf(values: (string | null | undefined)[]): string[] {
  return Array.from(new Set(values.map((v) => (v ?? "").trim()).filter((v) => v !== "")));
}

/** Task 172: ход визита ПО ШАГАМ — общий вид для «🧭 Визит» и карточки
 *  постоянного посетителя (просьба владельца «эту же карточку примени на
 *  кнопке в посетителях», «блок с кликами — путаюсь»): каждый pageview
 *  открывает нумерованный шаг с названием страницы и длительностью,
 *  клики/корзина/скролл ложатся внутрь своего шага. Ровно один «li» на
 *  событие (инвариант task171 сохранён). clock — вид времени EventItem. */
function VisitStepsView({
  events,
  lastSeen,
  fullyLoaded,
  clock,
}: {
  events: TimelineEvent[];
  lastSeen: string | null;
  fullyLoaded: boolean;
  clock: boolean;
}) {
  const steps = groupVisitSteps(events);
  return (
    <div className="space-y-2">
      {steps.map((st, i) =>
        st.header ? (
          <ol key={i} className="space-y-1.5">
            <li className="rounded-[10px] border border-[var(--color-border)] p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-primary)] text-[11px] font-semibold text-white">
                  {i + 1}
                </span>
                <span
                  className="min-w-0 flex-1 truncate text-[13px] font-semibold text-[var(--color-heading)]"
                  title={st.path}
                >
                  {st.title}
                </span>
                {(() => {
                  const dur = stepDuration(st, i, steps, fullyLoaded, lastSeen);
                  return dur != null ? (
                    <span className="shrink-0 rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[11px] text-[var(--color-muted)]">
                      {fmtDur(dur)}
                    </span>
                  ) : null;
                })()}
                <span className="shrink-0 text-[11px] text-[var(--color-muted)]">
                  {fmtKhabClock(st.header.created_at)}
                </span>
              </div>
              {st.events.length > 0 && (
                <ul className="mt-1.5 space-y-1">
                  {st.events.map((ev, j) => (
                    <EventItem key={j} ev={ev} clock={clock} />
                  ))}
                </ul>
              )}
            </li>
          </ol>
        ) : (
          <div
            key={i}
            className="rounded-[10px] border border-dashed border-[var(--color-border)] p-2.5"
          >
            <p className="mb-1 text-[11px] text-[var(--color-muted)]">
              Начало визита (до первого маршрута)
            </p>
            <ul className="space-y-1">
              {st.events.map((ev, j) => (
                <EventItem key={j} ev={ev} clock={clock} />
              ))}
            </ul>
          </div>
        ),
      )}
    </div>
  );
}

/**
 * Task 170: футер серверной пагинации таблицы — «Показано X–Y из Z»,
 * выбор количества строк (20/50/100) и переключение страниц.
 * total <= 0 не рендерим — таблица пуста, футер не нужен.
 */
function TablePager({
  page,
  pages,
  total,
  perPage,
  prevTestid,
  nextTestid,
  sizeTestid,
  wrapTestid,
  onPage,
  onPerPage,
}: {
  page: number;
  pages: number;
  total: number;
  perPage: number;
  prevTestid: string;
  nextTestid: string;
  sizeTestid: string;
  wrapTestid: string;
  onPage: (p: number) => void;
  onPerPage: (n: number) => void;
}) {
  if (total <= 0) return null;
  const from = (page - 1) * perPage + 1;
  const to = Math.min(page * perPage, total);
  return (
    <div
      data-testid={wrapTestid}
      className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] px-4 py-3"
    >
      <span className="text-xs text-[var(--color-muted)]">
        Показано {fmtNum(from)}–{fmtNum(to)} из {fmtNum(total)}
      </span>
      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label="Строк на странице"
          data-testid={sizeTestid}
          value={perPage}
          onChange={(e) => onPerPage(Number(e.target.value))}
          className="rounded-lg border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1 text-xs text-[var(--color-body)]"
        >
          {[20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n} строк
            </option>
          ))}
        </select>
        <button
          type="button"
          data-testid={prevTestid}
          disabled={page <= 1}
          onClick={() => onPage(Math.max(1, page - 1))}
          className="rounded-lg border border-[var(--color-border)] px-3 py-1 text-xs disabled:opacity-40"
        >
          ‹ Назад
        </button>
        <span className="text-xs text-[var(--color-muted)]">
          стр. {fmtNum(page)} из {fmtNum(pages)}
        </span>
        <button
          type="button"
          data-testid={nextTestid}
          disabled={page >= pages}
          onClick={() => onPage(Math.min(pages, page + 1))}
          className="rounded-lg border border-[var(--color-border)] px-3 py-1 text-xs disabled:opacity-40"
        >
          Вперёд ›
        </button>
      </div>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "/api";
  const { confirm } = useConfirm();
  const { toast } = useToast();

  const [days, setDays] = useState(7);
  /* Task 152: произвольный период — from/to (YYYY-MM-DD) имеют приоритет
   * над кнопками 1/3/7/30 (бэкенд rangeParam). Пустые поля — «без границы». */
  const [custom, setCustom] = useState({ from: "", to: "" });
  const [chartDays, setChartDays] = useState<DayRow[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [bots, setBots] = useState<BotRow[]>([]);
  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [sessionFilter, setSessionFilter] = useState<
    "all" | "human" | "bot" | "blocked" | "order"
  >("all");
  /* Task 170: серверная пагинация «Посетителей» (сессий) — раньше список
     жёстко резался 60 строками и ранние визиты посмотреть было нельзя. */
  const [sessionPage, setSessionPage] = useState(1);
  const [sessionPerPage, setSessionPerPage] = useState(20);
  const [sessionTotal, setSessionTotal] = useState(0);
  const [sessionPages, setSessionPages] = useState(1);
  /* Task 170: пагинация ботов с выбором количества строк 20/50/100 */
  const [botsPage, setBotsPage] = useState(1);
  const [botsPerPage, setBotsPerPage] = useState(20);
  const [botsTotal, setBotsTotal] = useState(0);
  const [botsPages, setBotsPages] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isSuper, setIsSuper] = useState(false);

  /* Task 162: постоянные посетители (кука lk_vid) */
  const [visitorRows, setVisitorRows] = useState<VisitorRow[]>([]);
  const [visitorFilter, setVisitorFilter] = useState<
    "all" | "human" | "bot" | "order"
  >("all");
  const [visitorPage, setVisitorPage] = useState(1);
  const [visitorPages, setVisitorPages] = useState(1);
  const [visitorTotal, setVisitorTotal] = useState(0);
  /* Task 170: размер страницы постоянных посетителей — выбор 20/50/100 */
  const [visitorPerPage, setVisitorPerPage] = useState(20);
  const [visitorsLoading, setVisitorsLoading] = useState(true);

  /* Таймлайн визита */
  const [timelineSession, setTimelineSession] = useState<SessionRow | null>(null);
  const [timeline, setTimeline] = useState<TimelineEvent[] | null>(null);
  const [timelineLoading, setTimelineLoading] = useState(false);
  /* Task 170: всего событий в визите и догрузка следующих страниц */
  const [timelineTotal, setTimelineTotal] = useState(0);
  const [timelineLoadingMore, setTimelineLoadingMore] = useState(false);
  /* Task 171: счётчики по типам ЗА ВЕСЬ визит (stats от бэкенда) —
     шапка карточки показывает честные «кликов: N», «в корзину: N»,
     даже когда загружена только первая сотня событий. */
  const [timelineStats, setTimelineStats] = useState<Record<string, number> | null>(null);

  /* Task 162: карточка посетителя — клик по строке «Постоянные посетители» */
  const [visitorCard, setVisitorCard] = useState<VisitorRow | null>(null);
  const [visitorDetail, setVisitorDetail] = useState<VisitorDetail | null>(null);
  const [visitorDetailLoading, setVisitorDetailLoading] = useState(false);

  /* Task 163 (п.39): виджет Яндекс.Метрики (ссылка «встроить виджет») */
  const [metricaUrl, setMetricaUrl] = useState("");

  /* Task 152/162: строка периода для всех запросов аналитики */
  const periodQuery = useCallback(
    () =>
      custom.from || custom.to
        ? `from=${encodeURIComponent(custom.from)}&to=${encodeURIComponent(custom.to)}`
        : `days=${days}`,
    [custom, days],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    /* Task 152: произвольный период перекрывает кнопки «Сегодня/3/7/30 дн. */
    const periodQS = periodQuery();
    try {
      const [sRes, sesRes, bRes, blRes, dRes] = await Promise.all([
        fetch(`${apiUrl}/admin/analytics/summary?${periodQS}`, {
          credentials: "include",
          cache: "no-store",
        }),
        fetch(
          `${apiUrl}/admin/analytics/sessions?${periodQS}&bot=${sessionFilter}&page=${sessionPage}&per_page=${sessionPerPage}`,
          {
            credentials: "include",
            cache: "no-store",
          },
        ),
        fetch(
          `${apiUrl}/admin/analytics/bots?${periodQS}&page=${botsPage}&per_page=${botsPerPage}`,
          {
            credentials: "include",
            cache: "no-store",
          },
        ),
        fetch(`${apiUrl}/admin/analytics/blocks`, {
          credentials: "include",
          cache: "no-store",
        }),
        fetch(`${apiUrl}/admin/dashboard/daily?${periodQS}`, {
          credentials: "include",
          cache: "no-store",
        }),
      ]);
      if (!sRes.ok) {
        const j = await sRes.json().catch(() => ({}));
        throw new Error(j.error ?? `Ошибка ${sRes.status}`);
      }
      const sJson = await sRes.json();
      setSummary(sJson.data as Summary);
      /* Task 170: пагинация — items + метаданные страницы */
      if (sesRes.ok) {
        const d = (await sesRes.json()).data;
        setSessions((d?.items ?? []) as SessionRow[]);
        setSessionPage(Number(d?.page ?? 1));
        setSessionPages(Number(d?.pages ?? 1));
        setSessionTotal(Number(d?.total ?? 0));
      }
      if (bRes.ok) {
        const d = (await bRes.json()).data;
        setBots((d?.items ?? []) as BotRow[]);
        setBotsPage(Number(d?.page ?? 1));
        setBotsPages(Number(d?.pages ?? 1));
        setBotsTotal(Number(d?.total ?? 0));
      }
      if (blRes.ok) setBlocks(((await blRes.json()).data?.items ?? []) as BlockRow[]);
      if (dRes.ok) {
        const dJson = await dRes.json().catch(() => ({}));
        setChartDays((dJson.data?.days as DayRow[]) ?? null);
      } else {
        setChartDays(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Не удалось загрузить аналитику");
    } finally {
      setLoading(false);
    }
  }, [apiUrl, periodQuery, sessionFilter, sessionPage, sessionPerPage, botsPage, botsPerPage]);

  useEffect(() => {
    /* Микротаск: setLoading(true) внутри load() синхронно дёргает setState —
       react-hooks v6 требует отложить вызов из эффекта (как в orders-page). */
    void Promise.resolve().then(() => load());
  }, [load]);

  /* Task 162: постоянные посетители — отдельный запрос, чтобы пагинация
     и фильтр человек/бот не перезагружали всю сводку */
  const loadVisitors = useCallback(async () => {
    setVisitorsLoading(true);
    try {
      const res = await fetch(
        `${apiUrl}/admin/analytics/visitors?${periodQuery()}&bot=${visitorFilter}&page=${visitorPage}&per_page=${visitorPerPage}`,
        { credentials: "include", cache: "no-store" },
      );
      if (!res.ok) throw new Error(`Ошибка ${res.status}`);
      const json = await res.json();
      const d = json.data as { items: VisitorRow[]; page: number; pages: number; total: number };
      setVisitorRows(d.items ?? []);
      setVisitorPages(d.pages ?? 1);
      setVisitorTotal(d.total ?? 0);
    } catch {
      setVisitorRows([]);
    } finally {
      setVisitorsLoading(false);
    }
  }, [apiUrl, periodQuery, visitorFilter, visitorPage, visitorPerPage]);

  useEffect(() => {
    void Promise.resolve().then(() => loadVisitors());
  }, [loadVisitors]);

  /* Task 169: автообновление таблиц каждые 30 секунд — раньше данные
     грузились один раз при открытии страницы, и вкладка «застывала».
     Пауза, когда вкладка не видна или открыт таймлайн/карточка
     (чтобы не дёргать данные во время чтения). */
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (timelineSession || visitorCard) return;
      void load();
      void loadVisitors();
    }, 30_000);
    return () => clearInterval(t);
  }, [load, loadVisitors, timelineSession, visitorCard]);

  /* Task 171: Esc закрывает карточку визита и карточку посетителя —
     карточки стали главными рабочими инструментами, закрывать их
     клавишей быстрее, чем тянуться к ✕ в углу. */
  useEffect(() => {
    if (!timelineSession && !visitorCard) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setTimelineSession(null);
      setVisitorCard(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [timelineSession, visitorCard]);

  /* Роль — для кнопки очистки */
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch(`${apiUrl}/auth/me`, {
          credentials: "include",
          cache: "no-store",
        });
        const json = await res.json().catch(() => ({}));
        setIsSuper(res.ok && json.data?.role === "super_admin");
      } catch {
        setIsSuper(false);
      }
    })();
  }, [apiUrl]);

  /* Task 163 (п.39): ссылка «встроить виджет» Метрики — публичная настройка */
  useEffect(() => {
    void Promise.resolve().then(async () => {
      try {
        const res = await fetch(`${apiUrl}/settings/public`, { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        const url = String(json.data?.metrica_embed_url ?? "");
        if (url.startsWith("https://metrica.yandex.ru")) setMetricaUrl(url);
      } catch {
        /* виджет не критичен */
      }
    });
  }, [apiUrl]);

  /* Task 170: таймлайн по частям — первые 100 событий, дальше «Показать ещё». */
  const TIMELINE_PAGE = 100;

  async function openTimeline(s: SessionRow) {
    setTimelineSession(s);
    setTimeline(null);
    setTimelineTotal(0);
    setTimelineStats(null);
    setTimelineLoading(true);
    try {
      const res = await fetch(
        `${apiUrl}/admin/analytics/sessions/${s.id}/events?limit=${TIMELINE_PAGE}&offset=0`,
        {
          credentials: "include",
          cache: "no-store",
        },
      );
      if (res.ok) {
        const json = await res.json();
        setTimeline((json.data?.items ?? []) as TimelineEvent[]);
        setTimelineTotal(Number(json.data?.total ?? 0));
        setTimelineStats((json.data?.stats ?? null) as Record<string, number> | null);
      } else {
        setTimeline([]);
      }
    } catch {
      setTimeline([]);
    } finally {
      setTimelineLoading(false);
    }
  }

  /** Task 170: догрузка следующих событий длинного визита. */
  async function loadMoreTimeline() {
    if (!timelineSession || !timeline || timelineLoadingMore) return;
    setTimelineLoadingMore(true);
    try {
      const res = await fetch(
        `${apiUrl}/admin/analytics/sessions/${timelineSession.id}/events?limit=${TIMELINE_PAGE}&offset=${timeline.length}`,
        { credentials: "include", cache: "no-store" },
      );
      if (res.ok) {
        const json = await res.json();
        const more = (json.data?.items ?? []) as TimelineEvent[];
        setTimeline([...timeline, ...more]);
        setTimelineTotal(Number(json.data?.total ?? timelineTotal));
        /* Task 171: stats отдаются каждым ответом — освежаем на всякий случай */
        setTimelineStats((json.data?.stats ?? timelineStats) as Record<string, number> | null);
      }
    } catch {
      /* тихо: следующая попытка по кнопке */
    } finally {
      setTimelineLoadingMore(false);
    }
  }

  /** Task 162: карточка посетителя — весь профиль + все визиты + таймлайн. */
  async function openVisitorCard(v: VisitorRow) {
    setVisitorCard(v);
    setVisitorDetail(null);
    setVisitorDetailLoading(true);
    try {
      const res = await fetch(
        `${apiUrl}/admin/analytics/visitors/${encodeURIComponent(v.vid)}`,
        { credentials: "include", cache: "no-store" },
      );
      if (res.ok) {
        const json = await res.json();
        setVisitorDetail((json.data ?? null) as VisitorDetail | null);
      } else {
        setVisitorDetail(null);
      }
    } catch {
      setVisitorDetail(null);
    } finally {
      setVisitorDetailLoading(false);
    }
  }

  async function toggleBlock(s: { ip_hash: string; ip_mask: string; blocked: number | null }) {
    const action = s.blocked ? "unblock" : "block";
    const ok = await confirm(
      s.blocked
        ? {
            title: `Разблокировать IP ${s.ip_mask}?`,
            confirmLabel: "Разблокировать",
          }
        : {
            title: `Заблокировать IP ${s.ip_mask}?`,
            message: "Витрина и API перестанут отвечать этому адресу.",
            confirmLabel: "Заблокировать",
            danger: true,
          },
    );
    if (!ok) return;
    try {
      const res = await fetch(`${apiUrl}/admin/analytics/${action}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip_hash: s.ip_hash, ip_mask: s.ip_mask }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(json.error ?? "Не удалось выполнить", "error");
        return;
      }
      toast(s.blocked ? "IP разблокирован" : "IP заблокирован");
      await load();
    } catch {
      toast("Сеть недоступна", "error");
    }
  }

  async function blockBot(b: BotRow) {
    const ok = await confirm({
      title: `Заблокировать IP ${b.ip_mask}?`,
      message: `User-Agent: ${shortUa(b.ua, 40)}`,
      confirmLabel: "Заблокировать",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`${apiUrl}/admin/analytics/block`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ip_hash: b.ip_hash, ip_mask: b.ip_mask, reason: "Бот/краулер" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(json.error ?? "Не удалось выполнить", "error");
        return;
      }
      toast("IP заблокирован");
      await load();
    } catch {
      toast("Сеть недоступна", "error");
    }
  }

  async function wipeAnalytics() {
    const ok = await confirm({
      title: "Удалить ВСЮ аналитику?",
      message: "События, сессии и боты будут стёрты безвозвратно. Блок-лист IP сохранится.",
      confirmLabel: "Удалить",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await fetch(`${apiUrl}/admin/analytics/wipe`, {
        method: "POST",
        credentials: "include",
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast(json.error ?? "Не удалось выполнить", "error");
        return;
      }
      toast("Аналитика очищена");
      await load();
    } catch {
      toast("Сеть недоступна", "error");
    }
  }

  const p = summary?.period;

  /* ═══ Task 171: данные карточки визита (считаем до рендера модалки) ═══ */
  const tStats: Record<string, number> = timelineStats ?? {};
  const tGiftNames = timeline ? giftNamesOf(timeline) : new Map<string, string>();
  const timelineFullyLoaded = timeline != null && timeline.length >= timelineTotal;
  const timelineTotalSec = timelineSession
    ? (() => {
        const a = parseStamp(timelineSession.first_seen);
        const b = parseStamp(timelineSession.last_seen);
        if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return null;
        return Math.max(0, Math.round((b.getTime() - a.getTime()) / 1000));
      })()
    : null;

  return (
    <div data-testid="analytics-page" className="space-y-6">
      {/* Шапка */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-[var(--color-heading)]">Аналитика</h1>
          <p className="mt-0.5 text-sm text-[var(--color-muted)]">
            Посещения витрины, поведение покупателей, боты и защита
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex overflow-hidden rounded-[10px] border border-[var(--color-border)]"
            data-testid="analytics-period"
          >
            {[1, 3, 7, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => {
                  setDays(d);
                  setCustom({ from: "", to: "" });
                  /* Task 170: смена периода — на первую страницу всех таблиц */
                  setSessionPage(1);
                  setBotsPage(1);
                  setVisitorPage(1);
                }}
                className={`px-3 py-1.5 text-sm transition-colors ${
                  days === d && !custom.from && !custom.to
                    ? "bg-[var(--color-primary)] text-white"
                    : "bg-[var(--color-card)] text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
                }`}
              >
                {d === 1 ? "Сегодня" : `${d} дн.`}
              </button>
            ))}
          </div>
          {/* Task 152: произвольный период дат */}
          <div
            className="flex items-center gap-1.5 rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-2 py-1"
            data-testid="analytics-custom-period"
          >
            <span className="text-xs text-[var(--color-muted)]">с</span>
            <input
              type="date"
              value={custom.from}
              onChange={(e) => setCustom((c) => ({ ...c, from: e.target.value }))}
              aria-label="Период с даты"
              data-testid="analytics-from"
              className="rounded-md border border-[var(--color-border)] px-1.5 py-1 text-sm text-[var(--color-heading)]"
            />
            <span className="text-xs text-[var(--color-muted)]">по</span>
            <input
              type="date"
              value={custom.to}
              onChange={(e) => setCustom((c) => ({ ...c, to: e.target.value }))}
              aria-label="Период по дату"
              data-testid="analytics-to"
              className="rounded-md border border-[var(--color-border)] px-1.5 py-1 text-sm text-[var(--color-heading)]"
            />
            {(custom.from || custom.to) && (
              <button
                type="button"
                onClick={() => setCustom({ from: "", to: "" })}
                aria-label="Сбросить произвольный период"
                title="Вернуться к кнопкам периода"
                className="rounded-md px-1.5 py-0.5 text-xs text-[var(--color-muted)] hover:bg-[var(--color-bg-soft)] hover:text-[var(--color-heading)]"
              >
                ✕
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              void load();
              void loadVisitors();
            }}
            data-testid="analytics-refresh"
            className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-3 py-1.5 text-sm text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
            title="Обновить все таблицы (сводка, визиты, посетители, боты)"
          >
            ⟳ Обновить
          </button>
          {isSuper && (
            <button
              type="button"
              onClick={() => void wipeAnalytics()}
              data-testid="analytics-wipe"
              className="rounded-[10px] border border-red-200 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50"
            >
              Очистить аналитику
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-[14px] border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </div>
      )}
      {loading && !summary && (
        <p className="animate-pulse text-sm text-[var(--color-muted)]">Загружаем аналитику…</p>
      )}

      {summary && p && (
        <>
          {/* Сводка (Task 162: + постоянные посетители и возвраты) */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card
              label="Сессии"
              value={fmtNum(p.sessions)}
              hint={`сегодня: ${fmtNum(summary.today.sessions)}`}
            />
            <Card
              label="Люди"
              value={fmtNum(p.humans)}
              hint={`подозрительных: ${fmtNum(p.suspected ?? 0)}`}
            />
            <Card label="Боты" value={fmtNum(p.bots)} hint="краулеры и скрипты" />
            <Card
              label="Просмотры страниц"
              value={fmtNum(p.pageviews)}
              hint={`сегодня: ${fmtNum(summary.today.views)}`}
            />
            <Card label="Просмотры подарков" value={fmtNum(p.gift_views)} hint={`в корзину: ${fmtNum(p.cart_adds)}`} />
            <Card
              label="Клики"
              value={fmtNum(p.clicks)}
              hint={`всего событий: ${fmtNum(p.events)}`}
            />
            <Card
              label="Посетители (куки)"
              value={fmtNum(summary.visitors?.total ?? 0)}
              hint={`люди: ${fmtNum(summary.visitors?.humans ?? 0)} · боты: ${fmtNum(summary.visitors?.bots ?? 0)}`}
            />
            <Card
              label="Вернулись снова"
              value={fmtNum(summary.visitors?.returned ?? 0)}
              hint="заходили больше одного раза"
            />
          </div>

          {/* Динамика по дням (Task 152: тот же график, что на дашборде) */}
          <section
            className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]"
            data-testid="analytics-daily-chart"
          >
            <header className="border-b border-[var(--color-border)] px-4 py-3">
              <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                Динамика по дням
              </h2>
              <p className="text-xs text-[var(--color-muted)]">
                Заказы (столбики) и визиты (линия) за выбранный период
              </p>
            </header>
            <div className="px-4 py-4">
              {chartDays ? (
                <DailyChart days={chartDays} />
              ) : (
                <div className="flex h-[180px] items-center justify-center text-sm text-[var(--color-muted)]">
                  График недоступен
                </div>
              )}
            </div>
          </section>

          {/* Task 163 (п.16): воронка конверсии — где теряем людей */}
          {summary.funnel && summary.funnel.sessions > 0 && (
            <section
              className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]"
              data-testid="analytics-funnel"
            >
              <header className="border-b border-[var(--color-border)] px-4 py-3">
                <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Воронка конверсии
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Только люди (боты воронку не надувают): визит → подарок → корзина → заказ
                </p>
              </header>
              <div className="grid grid-cols-2 gap-3 px-4 py-4 sm:grid-cols-4">
                {[
                  { label: "Визиты", value: summary.funnel.sessions, conv: null, test: "funnel-sessions" },
                  { label: "Смотрели подарок", value: summary.funnel.gift_views, conv: summary.funnel.conv_view, test: "funnel-views" },
                  { label: "В корзину", value: summary.funnel.cart_adds, conv: summary.funnel.conv_cart, test: "funnel-carts" },
                  { label: "Заказы", value: summary.funnel.orders, conv: summary.funnel.conv_order, test: "funnel-orders" },
                ].map((step, i) => (
                  <div
                    key={step.label}
                    className={`rounded-xl border p-3 ${
                      i > 0 ? "border-[var(--color-border)] bg-[var(--color-bg-soft)]" : "border-[var(--color-primary)]/40 bg-[var(--color-primary)]/5"
                    }`}
                    data-testid={step.test}
                  >
                    <p className="text-xs text-[var(--color-muted)]">{step.label}</p>
                    <p className="mt-0.5 text-xl font-semibold text-[var(--color-heading)]">{fmtNum(step.value)}</p>
                    <p className="text-[11px] text-[var(--color-muted)]">
                      {step.conv != null ? `${step.conv}% от визитов` : "100%"}
                    </p>
                  </div>
                ))}
              </div>
              {summary.funnel.orders > 0 && summary.funnel.orders_with_vid < summary.funnel.orders && (
                <p className="px-4 pb-4 text-xs text-[var(--color-muted)]">
                  {summary.funnel.orders - summary.funnel.orders_with_vid} заказ(ов) без куки lk_vid — оформлены
                  до внедрения воронки или в браузере с отключёнными куками.
                </p>
              )}
            </section>
          )}

          {/* Task 163 (п.18): микро-конверсии — контакты и PDF */}
          {summary.micro && (summary.micro.contacts.length > 0 || summary.micro.pdfs.length > 0) && (
            <section
              className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]"
              data-testid="analytics-micro"
            >
              <header className="border-b border-[var(--color-border)] px-4 py-3">
                <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Микро-конверсии
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Клики по контактам и открытия PDF-каталогов — целевые действия до заказа
                </p>
              </header>
              <div className="grid gap-4 px-4 py-4 sm:grid-cols-2">
                {summary.micro.contacts.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-[var(--color-muted)]">Контакты</p>
                    <ul className="space-y-1.5" data-testid="micro-contacts">
                      {summary.micro.contacts.map((c) => (
                        <li key={c.kind} className="flex items-center justify-between rounded-lg bg-[var(--color-bg-soft)] px-3 py-2 text-sm">
                          <span>{CONTACT_LABELS[c.kind] ?? c.kind}</span>
                          <span className="tabular-nums">
                            <strong>{fmtNum(c.count)}</strong>
                            <span className="ml-1 text-xs text-[var(--color-muted)]">· {fmtNum(c.sessions)} чел.</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {summary.micro.pdfs.length > 0 && (
                  <div>
                    <p className="mb-2 text-xs font-semibold uppercase text-[var(--color-muted)]">PDF-каталоги</p>
                    <ul className="space-y-1.5" data-testid="micro-pdfs">
                      {summary.micro.pdfs.map((p) => (
                        <li key={p.alias} className="flex items-center justify-between rounded-lg bg-[var(--color-bg-soft)] px-3 py-2 text-sm">
                          <span className="min-w-0 truncate">{p.title || p.alias}</span>
                          <span className="tabular-nums">
                            <strong>{fmtNum(p.count)}</strong>
                            <span className="ml-1 text-xs text-[var(--color-muted)]">· {fmtNum(p.sessions)} чел.</span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </section>
          )}

          {/* Популярные подарки */}
          <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
            <header className="border-b border-[var(--color-border)] px-4 py-3">
              <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                Популярные подарки
              </h2>
              <p className="text-xs text-[var(--color-muted)]">
                Открытия карточек, уникальные посетители и добавления в корзину
              </p>
            </header>
            {summary.gifts.length === 0 ? (
              <p className="px-4 py-6 text-sm text-[var(--color-muted)]">
                Пока нет просмотров подарков за выбранный период.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table data-testid="analytics-gifts" className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                      <th className="px-4 py-2 font-medium">Подарок</th>
                      <th className="px-4 py-2 text-right font-medium">Просмотры</th>
                      <th className="px-4 py-2 text-right font-medium">Посетители</th>
                      <th className="px-4 py-2 text-right font-medium">В корзину</th>
                      <th className="px-4 py-2 text-right font-medium">Конверсия</th>
                      <th className="px-4 py-2 text-right font-medium">Цена</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.gifts.map((g) => (
                      <tr key={g.slug} className="border-b border-[var(--color-border)] last:border-0">
                        <td className="px-4 py-2">
                          <div className="flex items-center gap-3">
                            {g.cover ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={g.cover}
                                alt=""
                                className="h-10 w-10 rounded-lg object-cover"
                              />
                            ) : (
                              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--color-bg-soft)] text-base">
                                🎁
                              </div>
                            )}
                            <span className="font-medium text-[var(--color-heading)]">
                              {g.name || g.slug}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2 text-right">{fmtNum(g.views)}</td>
                        <td className="px-4 py-2 text-right">{fmtNum(g.sessions)}</td>
                        <td className="px-4 py-2 text-right">
                          {g.cart_adds > 0 ? (
                            <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                              {fmtNum(g.cart_adds)}
                            </span>
                          ) : (
                            <span className="text-[var(--color-muted)]">—</span>
                          )}
                        </td>
                        {/* Task 139: конверсия просмотр → «в корзину» */}
                        <td className="px-4 py-2 text-right tabular-nums">
                          {g.conv != null && g.views > 0 ? (
                            <span
                              className={
                                g.conv >= 10
                                  ? "font-medium text-green-700"
                                  : "text-[var(--color-body)]"
                              }
                            >
                              {g.conv}%
                            </span>
                          ) : (
                            <span className="text-[var(--color-muted)]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2 text-right text-[var(--color-body)]">
                          {fmtPrice(g.price_kopecks)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Страницы + источники */}
          <div className="grid gap-6 lg:grid-cols-3">
            <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)] lg:col-span-2">
              <header className="border-b border-[var(--color-border)] px-4 py-3">
                <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Страницы витрины
                </h2>
                <p className="text-xs text-[var(--color-muted)]">
                  Просмотры, средний доскролл и среднее время на странице
                </p>
              </header>
              {summary.pages.length === 0 ? (
                <p className="px-4 py-6 text-sm text-[var(--color-muted)]">
                  Пока нет данных о страницах.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table data-testid="analytics-pages" className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                        <th className="px-4 py-2 font-medium">Страница</th>
                        <th className="px-4 py-2 text-right font-medium">Просмотры</th>
                        <th className="px-4 py-2 text-right font-medium">Доскролл</th>
                        <th className="px-4 py-2 text-right font-medium">Время</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summary.pages.map((pg) => (
                        <tr key={pg.path} className="border-b border-[var(--color-border)] last:border-0">
                          <td className="max-w-[280px] truncate px-4 py-2 font-mono text-[13px]" title={pg.path}>
                            {pg.path}
                          </td>
                          <td className="px-4 py-2 text-right">{fmtNum(pg.views)}</td>
                          <td className="px-4 py-2 text-right">
                            {pg.scroll != null ? `${pg.scroll}%` : "—"}
                          </td>
                          <td className="px-4 py-2 text-right">
                            {pg.time != null ? `${pg.time} с` : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
              <header className="border-b border-[var(--color-border)] px-4 py-3">
                <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Откуда приходят
                </h2>
                <p className="text-xs text-[var(--color-muted)]">Источники заходов</p>
              </header>
              {summary.sources.length === 0 ? (
                <p className="px-4 py-6 text-sm text-[var(--color-muted)]">Нет данных.</p>
              ) : (
                <ul className="divide-y divide-[var(--color-border)]">
                  {summary.sources.map((s) => (
                    <li key={s.source} className="flex items-center justify-between px-4 py-2 text-sm">
                      <span className="truncate text-[var(--color-body)]" title={s.source}>
                        {s.source}
                      </span>
                      <span className="ml-3 shrink-0 font-medium text-[var(--color-heading)]">
                        {fmtNum(s.sessions)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {summary.utm_sources.length > 0 && (
                <div className="border-t border-[var(--color-border)] px-4 py-3">
                  <h3 className="text-[13px] font-semibold text-[var(--color-heading)]">
                    UTM-метки — детально откуда
                  </h3>
                  <ul className="mt-2 space-y-1" data-testid="analytics-utm-sources">
                    {summary.utm_sources.map((u, i) => (
                      <li
                        key={`${u.source}-${u.medium}-${u.campaign}-${i}`}
                        className="flex items-center justify-between gap-2 text-sm"
                      >
                        <span
                          className="truncate text-[var(--color-body)]"
                          title={`${u.source} / ${u.medium} / ${u.campaign}`}
                        >
                          {u.source}
                          {u.medium && <span className="text-[var(--color-muted)]"> · {u.medium}</span>}
                          {u.campaign && <span className="text-[var(--color-muted)]"> · {u.campaign}</span>}
                        </span>
                        <span className="ml-3 shrink-0 font-medium text-[var(--color-heading)]">
                          {fmtNum(u.visits)} виз. / {fmtNum(u.visitors)} чел.
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          </div>
        </>
      )}

      {/* Task 163 (п.39): виджет Яндекс.Метрики для сверки */}
      {metricaUrl !== "" && (
        <section
          className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]"
          data-testid="analytics-metrica"
        >
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
            <div>
              <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
                Яндекс.Метрика
              </h2>
              <p className="text-xs text-[var(--color-muted)]">
                Внешний счётчик для сверки с собственной аналитикой выше — разошлись вдвое, ищи баг трекинга
              </p>
            </div>
            <a
              href="https://metrica.yandex.ru"
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs text-[var(--color-primary)] hover:underline"
            >
              Открыть Метрику →
            </a>
          </header>
          <div className="px-4 py-4">
            <iframe
              src={metricaUrl}
              title="Яндекс.Метрика"
              className="h-[520px] w-full rounded-lg border border-[var(--color-border)]"
            />
          </div>
        </section>
      )}

      {/* Посетители */}
      <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">Посетители</h2>
            <p className="text-xs text-[var(--color-muted)]">
              Сессии за период: откуда, сколько страниц, бот или человек
            </p>
          </div>
          <div
            className="flex overflow-hidden rounded-[10px] border border-[var(--color-border)] text-sm"
            data-testid="analytics-session-filter"
          >
            {(
              [
                ["all", "Все"],
                ["human", "Люди"],
                ["order", "Заказы"],
                ["bot", "Боты"],
                ["blocked", "Заблокированные"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setSessionFilter(key);
                  setSessionPage(1);
                }}
                className={`px-3 py-1.5 transition-colors ${
                  sessionFilter === key
                    ? "bg-[var(--color-primary)] text-white"
                    : "bg-[var(--color-card)] text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        {sessions.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--color-muted)]">
            {sessionFilter === "order" ? "Заказов за период нет." : "Сессий нет."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table data-testid="analytics-sessions" className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                    <th className="px-4 py-2 font-medium">Активность</th>
                    <th className="px-4 py-2 font-medium">IP</th>
                    <th className="px-4 py-2 font-medium">User-Agent</th>
                    <th className="px-4 py-2 font-medium">Источник</th>
                    {/* Task 170: заказы — отдельной графой, не внутри статуса */}
                    <th className="px-4 py-2 text-right font-medium">Заказы</th>
                    <th className="px-4 py-2 text-right font-medium">Стр.</th>
                    <th className="px-4 py-2 text-right font-medium">Событий</th>
                    <th className="px-4 py-2 font-medium">Статус</th>
                    <th className="px-4 py-2 text-right font-medium">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {sessions.map((s) => (
                    <tr
                      key={s.id}
                      data-testid="analytics-session-row"
                      className={`border-b border-[var(--color-border)] last:border-0 ${
                        /* Task 169: дошёл до заказа — подсвечиваем зелёным */
                        (s.orders ?? 0) > 0 ? "bg-[var(--color-order-soft)]" : ""
                      }`}
                    >
                      <td className="whitespace-nowrap px-4 py-2 text-[13px]">{fmtTime(s.last_seen)}</td>
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-[13px]">{s.ip_mask || "—"}</td>
                      <td className="max-w-[220px] truncate px-4 py-2 text-[13px] text-[var(--color-muted)]" title={s.user_agent}>
                        {shortUa(s.user_agent, 46) || "—"}
                      </td>
                      <td className="max-w-[160px] truncate px-4 py-2 text-[13px]">
                        {s.referrer ? hostOf(s.referrer) : <span className="text-[var(--color-muted)]">прямой</span>}
                      </td>
                      {/* Task 170: отдельная графа заказов — зелёный бейдж с числом,
                          пусто — тире; по клику на «Визит» видно всю цепочку кликов */}
                      <td className="px-4 py-2 text-right">
                        {(s.orders ?? 0) > 0 ? (
                          <span
                            data-testid="analytics-order-badge"
                            className="whitespace-nowrap rounded-full bg-green-600 px-2 py-0.5 text-xs font-medium text-white"
                            title="С этой сессии оформлен заказ (кука lk_vid совпала с заказом) — вся цепочка кликов в «Визите»"
                          >
                            ✓ Заказ: {s.orders}
                          </span>
                        ) : (
                          <span className="text-[var(--color-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">{s.views}</td>
                      <td className="px-4 py-2 text-right">{s.events}</td>
                      <td className="px-4 py-2">
                        {s.blocked === 1 ? (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                            Заблокирован
                          </span>
                        ) : s.is_bot === 1 ? (
                          <span
                            className="rounded-full bg-purple-100 px-2 py-0.5 text-xs font-medium text-purple-800"
                            title={s.bot_reason}
                          >
                            Бот
                            {s.bot_reason === "behavior"
                              ? " (поведение)"
                              : s.bot_reason.startsWith("fp:")
                                ? " (отпечаток)"
                                : ""}
                          </span>
                        ) : (s.bot_score ?? 0) >= SUSPICION_THRESHOLD ? (
                          <span
                            className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800"
                            title={`Балл похожести на бота: ${s.bot_score}`}
                          >
                            Подозрение {s.bot_score}
                          </span>
                        ) : (
                          <span className="rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800">
                            Человек
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void openTimeline(s)}
                          className="rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs hover:bg-[var(--color-bg-soft)]"
                          title="Показать визит по шагам: страницы, клики, корзина, заказ"
                        >
                          🧭 Визит
                        </button>{" "}
                        <button
                          type="button"
                          onClick={() => void toggleBlock(s)}
                          className={`rounded-lg border px-2 py-1 text-xs ${
                            s.blocked === 1
                              ? "border-green-200 text-green-700 hover:bg-green-50"
                              : "border-red-200 text-red-600 hover:bg-red-50"
                          }`}
                        >
                          {s.blocked === 1 ? "✅ Разблокировать" : "⛔ Блокировать"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {/* Task 170: пагинация — показаны не первые 60, а страницы */}
            <TablePager
              wrapTestid="analytics-sessions-pager"
              sizeTestid="analytics-session-page-size"
              prevTestid="analytics-sessions-prev"
              nextTestid="analytics-sessions-next"
              page={sessionPage}
              pages={sessionPages}
              total={sessionTotal}
              perPage={sessionPerPage}
              onPage={(pg) => setSessionPage(pg)}
              onPerPage={(n) => {
                setSessionPerPage(n);
                setSessionPage(1);
              }}
            />
          </>
        )}
      </section>

      {/* Task 162: постоянные посетители (кука lk_vid) */}
      <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
              Постоянные посетители
            </h2>
            <p className="text-xs text-[var(--color-muted)]">
              Кука lk_vid на 400 дней: сколько раз заходил, человек или бот, откуда пришёл.
              Нажмите на строку — откроется карточка с полным поведением посетителя.
            </p>
          </div>
          <div
            className="flex gap-1 rounded-[var(--radius-btn)] border border-[var(--color-border)] p-0.5"
            data-testid="analytics-visitor-filter"
          >
            {([
              ["all", "Все"],
              ["human", "Люди"],
              ["order", "Заказы"],
              ["bot", "Боты"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => {
                  setVisitorFilter(value);
                  setVisitorPage(1);
                }}
                className={`rounded-[calc(var(--radius-btn)-2px)] px-3 py-1 text-xs font-medium transition-colors ${
                  visitorFilter === value
                    ? "bg-[var(--color-primary)] text-white"
                    : "text-[var(--color-body)] hover:bg-[var(--color-bg-soft)]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        {visitorsLoading ? (
          <p className="animate-pulse px-4 py-6 text-sm text-[var(--color-muted)]">Загрузка…</p>
        ) : visitorRows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--color-muted)]">
            Пока нет посетителей с кукой lk_vid — они появятся после первых заходов на витрину.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="analytics-visitors" className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                  <th className="px-4 py-2 font-medium">ID</th>
                  <th className="px-4 py-2 text-right font-medium">Визиты</th>
                  <th className="px-4 py-2 text-right font-medium">Из них ботов</th>
                  <th className="px-4 py-2 text-right font-medium">Страниц</th>
                  {/* Task 169: заказы посетителя — зелёная подсветка дошедших */}
                  <th className="px-4 py-2 text-right font-medium">Заказы</th>
                  <th className="px-4 py-2 font-medium">Первый / последний заход</th>
                  <th className="px-4 py-2 font-medium">Источник</th>
                  <th className="px-4 py-2 font-medium">UTM</th>
                  <th className="px-4 py-2 font-medium">Браузер</th>
                  <th className="px-4 py-2 text-right font-medium">Карточка</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--color-border)]">
                {visitorRows.map((v) => {
                  const isBot = v.bot_visits >= v.visits;
                  const hasOrder = (v.orders ?? 0) > 0;
                  return (
                    <tr
                      key={v.vid}
                      data-testid="analytics-visitors-row"
                      onClick={() => void openVisitorCard(v)}
                      title="Открыть карточку посетителя"
                      className={`cursor-pointer transition-colors hover:bg-[var(--color-bg-soft)] ${
                        /* Task 169: дошёл до заказа — зелёная строка */
                        hasOrder
                          ? "bg-[var(--color-order-soft)]"
                          : isBot
                            ? "bg-red-50/40"
                            : ""
                      }`}
                    >
                      <td className="px-4 py-2 font-mono text-xs" title={v.vid}>
                        {v.vid.slice(0, 8)}…
                      </td>
                      <td className="px-4 py-2 text-right font-medium">{fmtNum(v.visits)}</td>
                      <td className="px-4 py-2 text-right">
                        {v.bot_visits > 0 ? (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs text-red-700">
                            {fmtNum(v.bot_visits)}
                          </span>
                        ) : (
                          <span className="text-[var(--color-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-right">{fmtNum(v.pageviews)}</td>
                      {/* Task 169: заказы этого посетителя */}
                      <td className="px-4 py-2 text-right">
                        {hasOrder ? (
                          <span
                            data-testid="analytics-visitor-orders-badge"
                            className="rounded-full bg-green-600 px-2 py-0.5 text-xs font-medium text-white"
                            title="Посетитель оформлял заказ — кука lk_vid совпала с заказом"
                          >
                            Заказ: {v.orders}
                          </span>
                        ) : (
                          <span className="text-[var(--color-muted)]">—</span>
                        )}
                      </td>
                      <td className="px-4 py-2 text-xs text-[var(--color-muted)]">
                        {fmtTime(v.first_seen)} · {fmtTime(v.last_seen)}
                      </td>
                      <td className="max-w-[160px] truncate px-4 py-2 text-xs" title={v.last_referrer}>
                        {v.last_referrer ? hostOf(v.last_referrer) || "—" : "Прямой заход"}
                      </td>
                      <td className="px-4 py-2 text-xs">
                        {v.utm_source ? (
                          <span title={`${v.utm_source} / ${v.utm_medium} / ${v.utm_campaign}`}>
                            {v.utm_source}
                          </span>
                        ) : (
                          <span className="text-[var(--color-muted)]">—</span>
                        )}
                      </td>
                      <td
                        className="max-w-[220px] truncate px-4 py-2 text-xs text-[var(--color-muted)]"
                        title={v.user_agent}
                      >
                        {shortUa(v.user_agent, 48)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        <span
                          className="rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs"
                          aria-hidden="true"
                        >
                          👤 Карточка
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {/* Task 170: пагинация с выбором количества строк 20/50/100 */}
        <TablePager
          wrapTestid="analytics-visitors-pager"
          sizeTestid="analytics-visitor-page-size"
          prevTestid="analytics-visitors-prev"
          nextTestid="analytics-visitors-next"
          page={visitorPage}
          pages={visitorPages}
          total={visitorTotal}
          perPage={visitorPerPage}
          onPage={(pg) => setVisitorPage(pg)}
          onPerPage={(n) => {
            setVisitorPerPage(n);
            setVisitorPage(1);
          }}
        />
      </section>

      {/* Боты и краулеры */}
      <section className="rounded-[14px] border border-[var(--color-border)] bg-[var(--color-card)]">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[var(--color-heading)]">
              Боты и краулеры
            </h2>
            <p className="text-xs text-[var(--color-muted)]">
              Автоматизированные запросы к публичным API (по User-Agent)
            </p>
          </div>
          <p className="text-xs text-[var(--color-muted)]">
            Заблокированных адресов: {summary?.blocked_ips ?? 0}
          </p>
        </header>
        {bots.length === 0 ? (
          <p className="px-4 py-6 text-sm text-[var(--color-muted)]">
            Автоматизированных запросов не зафиксировано.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table data-testid="analytics-bots" className="w-full text-sm">
              <thead>
                <tr className="border-b border-[var(--color-border)] text-left text-xs uppercase tracking-wide text-[var(--color-muted)]">
                  <th className="px-4 py-2 font-medium">User-Agent</th>
                  <th className="px-4 py-2 font-medium">IP</th>
                  <th className="px-4 py-2 text-right font-medium">Запросов</th>
                  <th className="px-4 py-2 text-right font-medium">Маршрутов</th>
                  <th className="px-4 py-2 font-medium">Последний</th>
                  <th className="px-4 py-2 text-right font-medium">Действие</th>
                </tr>
              </thead>
              <tbody>
                {bots.map((b) => (
                  <tr
                    key={`${b.ip_hash}-${b.ua}`}
                    className="border-b border-[var(--color-border)] last:border-0"
                  >
                    <td className="max-w-[260px] truncate px-4 py-2 font-mono text-[13px]" title={b.ua}>
                      {shortUa(b.ua, 60)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-[13px]">{b.ip_mask}</td>
                    <td className="px-4 py-2 text-right">{fmtNum(b.hits)}</td>
                    <td className="px-4 py-2 text-right">{b.paths}</td>
                    <td className="whitespace-nowrap px-4 py-2 text-[13px]">{fmtTime(b.last_seen)}</td>
                    <td className="px-4 py-2 text-right">
                      <button
                        type="button"
                        onClick={() => void blockBot(b)}
                        className="rounded-lg border border-red-200 px-2 py-1 text-xs text-red-600 hover:bg-red-50"
                      >
                        ⛔ Блокировать
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {/* Task 170: пагинация ботов — весь список по страницам, 20/50/100 строк */}
        <TablePager
          wrapTestid="analytics-bots-pager"
          sizeTestid="analytics-bot-page-size"
          prevTestid="analytics-bots-prev"
          nextTestid="analytics-bots-next"
          page={botsPage}
          pages={botsPages}
          total={botsTotal}
          perPage={botsPerPage}
          onPage={(pg) => setBotsPage(pg)}
          onPerPage={(n) => {
            setBotsPerPage(n);
            setBotsPage(1);
          }}
        />
        {blocks.length > 0 && (
          <div className="border-t border-[var(--color-border)] px-4 py-3">
            <h3 className="text-[13px] font-semibold text-[var(--color-heading)]">
              Блок-лист IP
            </h3>
            <ul className="mt-2 space-y-1" data-testid="analytics-blocks">
              {blocks.map((b) => (
                <li key={b.ip_hash} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="font-mono">{b.ip_mask || b.ip_hash.slice(0, 12) + "…"}</span>
                  <span className="truncate text-[var(--color-muted)]">{b.reason}</span>
                  <button
                    type="button"
                    onClick={() =>
                      void toggleBlock({ ip_hash: b.ip_hash, ip_mask: b.ip_mask, blocked: 1 })
                    }
                    className="shrink-0 rounded-lg border border-green-200 px-2 py-0.5 text-xs text-green-700 hover:bg-green-50"
                  >
                    ✅ Разблокировать
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Task 171: карточка визита (модалка) — шапка с понятными цифрами,
          источник/устройство по-человечески, ход визита ШАГАМИ по страницам. */}
      {timelineSession && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setTimelineSession(null)}
          role="presentation"
        >
          <div
            data-testid="analytics-timeline"
            className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-[14px] bg-[var(--color-card)] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            {/* Шапка: кто, статус, чем визит закончился */}
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Визит · {timelineSession.ip_mask || "IP скрыт"}
                  {(timelineSession.orders ?? 0) > 0 && (
                    <span
                      data-testid="analytics-timeline-order-badge"
                      className="ml-2 rounded-full bg-green-600 px-2 py-0.5 align-middle text-xs font-medium text-white"
                      title="Из этого визита оформлен заказ"
                    >
                      Заказ: {timelineSession.orders}
                    </span>
                  )}
                  {timelineSession.blocked === 1 ? (
                    <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 align-middle text-xs font-medium text-red-700">
                      Заблокирован
                    </span>
                  ) : timelineSession.is_bot === 1 ? (
                    <span
                      className="ml-2 rounded-full bg-purple-100 px-2 py-0.5 align-middle text-xs font-medium text-purple-800"
                      title={timelineSession.bot_reason}
                    >
                      Бот
                      {timelineSession.bot_reason === "behavior"
                        ? " (поведение)"
                        : timelineSession.bot_reason.startsWith("fp:")
                          ? " (отпечаток)"
                          : ""}
                    </span>
                  ) : (timelineSession.bot_score ?? 0) >= SUSPICION_THRESHOLD ? (
                    <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 align-middle text-xs font-medium text-amber-800">
                      Подозрение {timelineSession.bot_score}
                    </span>
                  ) : (
                    <span className="ml-2 rounded-full bg-green-100 px-2 py-0.5 align-middle text-xs font-medium text-green-800">
                      Человек
                    </span>
                  )}
                  {timelineSession.vid && (
                    <span
                      className="ml-2 rounded-full bg-sky-100 px-2 py-0.5 align-middle text-xs font-medium text-sky-800"
                      title="Заходил с того же браузера и раньше (кука lk_vid)"
                    >
                      постоянный посетитель
                    </span>
                  )}
                </h3>
                {/* Цифры визита: длительность + честные счётчики за ВЕСЬ визит */}
                <div
                  className="mt-2 flex flex-wrap items-center gap-1.5 text-xs"
                  data-testid="analytics-timeline-stats"
                >
                  <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[var(--color-body)]">
                    {fmtTime(timelineSession.first_seen)} → {fmtTime(timelineSession.last_seen)}
                    {timelineTotalSec != null ? ` · ${fmtDur(timelineTotalSec)}` : ""}
                  </span>
                  <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[var(--color-body)]">
                    страниц: {timelineSession.views}
                  </span>
                  <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[var(--color-body)]">
                    событий: {fmtNum(timelineTotal || timelineSession.events)}
                  </span>
                  {(tStats.click ?? 0) > 0 && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                      кликов: {fmtNum(tStats.click)}
                    </span>
                  )}
                  {(tStats.gift_view ?? 0) > 0 && (
                    <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-fuchsia-800">
                      подарков смотрел: {fmtNum(tStats.gift_view)}
                    </span>
                  )}
                  {(tStats.cart_add ?? 0) > 0 && (
                    <span className="rounded-full bg-green-600 px-2 py-0.5 font-medium text-white">
                      в корзину: {fmtNum(tStats.cart_add)}
                    </span>
                  )}
                  {(tStats.contact_click ?? 0) > 0 && (
                    <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-indigo-800">
                      контакты: {fmtNum(tStats.contact_click)}
                    </span>
                  )}
                </div>
                {/* Откуда пришёл и на чём сидит */}
                <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
                  <div>
                    <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                      Источник
                    </dt>
                    <dd className="break-all text-[var(--color-body)]">
                      {timelineSession.referrer ? (
                        <a
                          href={timelineSession.referrer}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline decoration-dotted"
                          title={timelineSession.referrer}
                        >
                          {hostOf(timelineSession.referrer) || timelineSession.referrer}
                        </a>
                      ) : (
                        <span className="text-[var(--color-muted)]">Прямой заход</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                      Начал со страницы
                    </dt>
                    <dd className="text-[var(--color-body)]" title={timelineSession.landing}>
                      {timelineSession.landing
                        ? pageTitleOf(timelineSession.landing, tGiftNames)
                        : "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                      Устройство
                    </dt>
                    <dd className="break-all text-[var(--color-body)]">
                      {parseUa(timelineSession.user_agent) || "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                      Экран
                    </dt>
                    <dd className="text-[var(--color-body)]">{timelineSession.screen || "—"}</dd>
                  </div>
                </dl>
                {(() => {
                  const fp = parseFp(timelineSession.fp);
                  if (!fp) return null;
                  return (
                    <p
                      data-testid="analytics-fp"
                      className="mt-2 rounded-lg bg-[var(--color-bg-soft)] px-2 py-1 text-[11px] text-[var(--color-muted)]"
                    >
                      Отпечаток: webdriver: {fp.wd === 1 ? "да" : "нет"} · Chrome-объект:{" "}
                      {fp.chrome === 1 ? "есть" : "нет"} · плагинов: {fp.plugins} · языков:{" "}
                      {fp.langs} · тач: {fp.touch === 1 ? "да" : "нет"} · мышь:{" "}
                      {timelineSession.mouse_moves ?? 0} · касания: {timelineSession.touches ?? 0} ·
                      клавиатура: {timelineSession.key_downs ?? 0} · Accept-Language:{" "}
                      {fp.al === 1 ? "есть" : "нет"}
                      {fp.tz ? ` · ${fp.tz}` : ""}
                    </p>
                  );
                })()}
                {timelineSession.user_agent && (
                  <details className="mt-1">
                    <summary className="cursor-pointer text-[11px] text-[var(--color-muted)] hover:underline">
                      Показать User-Agent целиком
                    </summary>
                    <p className="mt-1 break-all text-[11px] text-[var(--color-muted)]">
                      {timelineSession.user_agent}
                    </p>
                  </details>
                )}
              </div>
              <button
                type="button"
                onClick={() => setTimelineSession(null)}
                className="rounded-lg px-2 py-1 text-sm text-[var(--color-muted)] hover:bg-[var(--color-bg-soft)]"
                aria-label="Закрыть"
              >
                ✕
              </button>
            </div>

            {/* Ход визита: шаги по страницам — клики внутри своего шага */}
            <h4 className="mb-2 text-[13px] font-semibold text-[var(--color-heading)]">
              Ход визита
            </h4>
            {timelineLoading && (
              <p className="animate-pulse text-sm text-[var(--color-muted)]">Загружаем…</p>
            )}
            {timeline && timeline.length === 0 && (
              <p className="text-sm text-[var(--color-muted)]">Событий не записано.</p>
            )}
            {timeline && timeline.length > 0 && (
              <>
                {/* Валидное вложение: каждый шаг — свой <ol> c одним «li»
                    (pageview-событие) и вложенным списком действий; события
                    до первого маршрута — блок с заголовком-«div». Итого
                    «li» ровно по одному на каждое событие визита. */}
                <VisitStepsView
                  events={timeline}
                  lastSeen={timelineSession.last_seen}
                  fullyLoaded={timelineFullyLoaded}
                  clock
                />
                {/* Task 170: длинные визиты не обрезаются — догрузка по 100 */}
                {timeline.length < timelineTotal && (
                  <div className="mt-3 text-center">
                    <button
                      type="button"
                      data-testid="analytics-load-more"
                      onClick={() => void loadMoreTimeline()}
                      disabled={timelineLoadingMore}
                      className="rounded-[10px] border border-[var(--color-border)] bg-[var(--color-card)] px-4 py-1.5 text-sm text-[var(--color-body)] hover:bg-[var(--color-bg-soft)] disabled:opacity-50"
                    >
                      {timelineLoadingMore
                        ? "Загружаем…"
                        : `Показать ещё (${fmtNum(timelineTotal - timeline.length)})`}
                    </button>
                    <p className="mt-1 text-[11px] text-[var(--color-muted)]">
                      Загружено {fmtNum(timeline.length)} из {fmtNum(timelineTotal)} событий визита
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* Task 162: карточка посетителя (модалка) — клик по строке «Постоянные
          посетители». Показываем всё, что собрано: профиль, источники, UTM,
          технику и отпечаток, страницы и полный таймлайн всех визитов. */}
      {visitorCard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          onClick={() => setVisitorCard(null)}
          role="presentation"
        >
          <div
            data-testid="analytics-visitor-card"
            className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-[14px] bg-[var(--color-card)] p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            {/* Шапка: ID, статус, ключевые цифры */}
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-semibold text-[var(--color-heading)]">
                  Карточка посетителя
                </h3>
                <p
                  data-testid="analytics-visitor-card-vid"
                  className="mt-0.5 break-all font-mono text-xs text-[var(--color-muted)]"
                  title={visitorCard.vid}
                >
                  {visitorCard.vid}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                  {visitorCard.bot_visits >= visitorCard.visits ? (
                    <span className="rounded-full bg-purple-100 px-2 py-0.5 font-medium text-purple-800">
                      Бот
                    </span>
                  ) : (
                    <span className="rounded-full bg-green-100 px-2 py-0.5 font-medium text-green-800">
                      Человек
                    </span>
                  )}
                  {(visitorCard.orders ?? 0) > 0 && (
                    <span
                      data-testid="visitor-card-orders-badge"
                      className="rounded-full bg-green-600 px-2 py-0.5 font-medium text-white"
                      title="Кука lk_vid совпала с заказами на витрине"
                    >
                      заказов: {visitorCard.orders}
                    </span>
                  )}
                  {visitorCard.bot_visits > 0 && visitorCard.bot_visits < visitorCard.visits && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                      визитов ботом: {fmtNum(visitorCard.bot_visits)}
                    </span>
                  )}
                  <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[var(--color-muted)]">
                    визитов: {fmtNum(visitorCard.visits)}
                  </span>
                  <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[var(--color-muted)]">
                    страниц: {fmtNum(visitorCard.pageviews)}
                  </span>
                  <span className="text-[var(--color-muted)]">
                    {fmtTime(visitorCard.first_seen)} → {fmtTime(visitorCard.last_seen)}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVisitorCard(null)}
                className="rounded-lg px-2 py-1 text-sm text-[var(--color-muted)] hover:bg-[var(--color-bg-soft)]"
                aria-label="Закрыть карточку"
              >
                ✕
              </button>
            </div>

            {visitorDetailLoading && (
              <p className="animate-pulse text-sm text-[var(--color-muted)]">
                Собираем всё, что знаем о посетителе…
              </p>
            )}

            {visitorDetail && (
              <div className="space-y-4">
                {/* Task 169: заказы этого посетителя — дошёл до заказа */}
                {(visitorDetail.orders?.length ?? 0) > 0 && (
                  <section
                    className="rounded-[10px] border border-[var(--color-order-border)] bg-[var(--color-order-soft)] p-3"
                    data-testid="visitor-orders"
                  >
                    <h4 className="text-[13px] font-semibold text-[var(--color-heading)]">
                      Заказы этого посетителя
                    </h4>
                    <ul className="mt-2 space-y-1.5 text-[13px]">
                      {visitorDetail.orders.map((o) => (
                        <li key={o.id} className="flex flex-wrap items-center gap-x-2">
                          <a
                            href={`/admin/orders/view?id=${o.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="font-medium text-[var(--color-primary)] hover:underline"
                          >
                            {o.order_number}
                          </a>
                          <span className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[11px] text-[var(--color-body)]">
                            {ORDER_STATUS_LABELS[o.status] ?? o.status}
                          </span>
                          <span className="text-[var(--color-body)]">
                            {fmtPrice(o.total_kopecks)}
                          </span>
                          <span className="text-[11px] text-[var(--color-muted)]">
                            {fmtTime(o.created_at)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-[11px] text-[var(--color-muted)]">
                      Связка по куке lk_vid (последние 20 заказов)
                    </p>
                  </section>
                )}
                {/* Task 163: бейдж «заходил в админку» — кука lk_vid совпала
                    с журналом входов (связка владельца с витринным браузером) */}
                {(visitorDetail.admin_logins?.length ?? 0) > 0 && (
                  <div
                    className="rounded-[10px] border border-amber-300 bg-amber-50 p-3 text-[13px] text-amber-800 dark:border-amber-900/40 dark:bg-amber-950/30 dark:text-amber-400"
                    data-testid="visitor-admin-logins"
                  >
                    <strong>Входил в админку:</strong> с этого браузера (кука lk_vid) были успешные
                    входы — последние {visitorDetail.admin_logins.length}. Это ваш аккаунт или взлом?
                    Проверьте журнал входов на странице «Пользователи».
                  </div>
                )}
                {/* Откуда приходил */}
                <section className="rounded-[10px] border border-[var(--color-border)] p-3">
                  <h4 className="text-[13px] font-semibold text-[var(--color-heading)]">
                    Откуда приходил
                  </h4>
                  <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2">
                    <div data-testid="analytics-visitor-card-source">
                      <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                        Первый источник
                      </dt>
                      <dd className="break-all">
                        {visitorDetail.visitor.first_referrer ? (
                          <a
                            href={visitorDetail.visitor.first_referrer}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--color-body)] underline decoration-dotted"
                            title={visitorDetail.visitor.first_referrer}
                          >
                            {hostOf(visitorDetail.visitor.first_referrer) ||
                              visitorDetail.visitor.first_referrer}
                          </a>
                        ) : (
                          <span className="text-[var(--color-muted)]">Прямой заход</span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                        Последний источник
                      </dt>
                      <dd className="break-all">
                        {visitorDetail.visitor.last_referrer ? (
                          <a
                            href={visitorDetail.visitor.last_referrer}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[var(--color-body)] underline decoration-dotted"
                            title={visitorDetail.visitor.last_referrer}
                          >
                            {hostOf(visitorDetail.visitor.last_referrer) ||
                              visitorDetail.visitor.last_referrer}
                          </a>
                        ) : (
                          <span className="text-[var(--color-muted)]">Прямой заход</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(
                      [
                        ["utm_source", visitorDetail.visitor.utm_source],
                        ["utm_medium", visitorDetail.visitor.utm_medium],
                        ["utm_campaign", visitorDetail.visitor.utm_campaign],
                        ["utm_content", visitorDetail.visitor.utm_content],
                        ["utm_term", visitorDetail.visitor.utm_term],
                      ] as const
                    )
                      .filter(([, value]) => value)
                      .map(([key, value]) => (
                        <span
                          key={key}
                          title={key}
                          className="rounded-full bg-[var(--color-bg-soft)] px-2 py-0.5 text-[11px] text-[var(--color-body)]"
                        >
                          {key.replace("utm_", "")}: {value}
                        </span>
                      ))}
                    {!visitorDetail.visitor.utm_source &&
                      !visitorDetail.visitor.utm_medium &&
                      !visitorDetail.visitor.utm_campaign &&
                      !visitorDetail.visitor.utm_content &&
                      !visitorDetail.visitor.utm_term && (
                        <span className="text-xs text-[var(--color-muted)]">
                          UTM-меток не было — заходил по прямой ссылке или их не передали
                        </span>
                      )}
                  </div>
                </section>

                {/* Техника и отпечаток (максимум по всем визитам) */}
                <section className="rounded-[10px] border border-[var(--color-border)] p-3">
                  <h4 className="text-[13px] font-semibold text-[var(--color-heading)]">
                    Техника и отпечаток
                  </h4>
                  {(() => {
                    const ss = visitorDetail.sessions;
                    const maxOf = (pick: (s: SessionRow) => number | null): number =>
                      ss.reduce((acc, s) => Math.max(acc, Number(pick(s) ?? 0)), 0);
                    const fps = ss.map((s) => parseFp(s.fp)).filter((f): f is Fingerprint => f !== null);
                    const tzs = uniqOf(fps.map((f) => f.tz));
                    const screens = uniqOf(ss.map((s) => s.screen));
                    const ips = uniqOf(ss.map((s) => s.ip_mask));
                    const wd = ss.some((s) => s.webdriver === 1);
                    const maxScore = maxOf((s) => s.bot_score);
                    const al = ss.some((s) => s.accept_lang === 1);
                    return (
                      <dl
                        data-testid="analytics-visitor-card-tech"
                        className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-[13px] sm:grid-cols-2"
                      >
                        <div className="sm:col-span-2">
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            User-Agent
                          </dt>
                          <dd className="break-all text-[var(--color-body)]">
                            {visitorDetail.visitor.user_agent || "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            Экраны (по визитам)
                          </dt>
                          <dd>{screens.length > 0 ? screens.join(", ") : "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            IP (маска)
                          </dt>
                          <dd className="font-mono">{ips.length > 0 ? ips.join(", ") : "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            Часовой пояс
                          </dt>
                          <dd>{tzs.length > 0 ? tzs.join(", ") : "—"}</dd>
                        </div>
                        <div>
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            Признаки бота
                          </dt>
                          <dd>
                            webdriver: {wd ? "да" : "нет"} · макс. балл: {maxScore} ·
                            Accept-Language: {al ? "есть" : "нет"}
                          </dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="text-[11px] uppercase tracking-wide text-[var(--color-muted)]">
                            Человеческий ввод (максимум за визит)
                          </dt>
                          <dd>
                            мышь: {maxOf((s) => s.mouse_moves)} · касания: {maxOf((s) => s.touches)} ·
                            клавиатура: {maxOf((s) => s.key_downs)}
                            {ss.some((s) => s.no_input === 1) ? " · были визиты без ввода" : ""}
                          </dd>
                        </div>
                      </dl>
                    );
                  })()}
                </section>

                {/* Какие страницы смотрел */}
                {visitorDetail.pages.length > 0 && (
                  <section className="rounded-[10px] border border-[var(--color-border)] p-3">
                    <h4 className="text-[13px] font-semibold text-[var(--color-heading)]">
                      Какие страницы смотрел
                    </h4>
                    <ul className="mt-2 space-y-1" data-testid="analytics-visitor-card-pages">
                      {visitorDetail.pages.slice(0, 10).map((p) => (
                        <li key={p.path} className="flex items-center justify-between gap-3 text-[13px]">
                          {/* Task 172: название страницы по-русски (как в «Ходе визита»), сырой путь — в title */}
                          <span
                            className="min-w-0 truncate text-[var(--color-body)]"
                            title={p.path}
                          >
                            {pageTitleOf(p.path, giftNamesOf(visitorDetail.timeline))}
                          </span>
                          <span className="shrink-0 text-[11px] text-[var(--color-muted)]">
                            {fmtNum(p.views)} раз в {fmtNum(p.visits)}{" "}
                            {p.visits === 1 ? "визите" : "визитах"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {/* Таймлайн: все визиты по порядку, внутри — события */}
                <section>
                  <h4 className="mb-2 text-[13px] font-semibold text-[var(--color-heading)]">
                    Что он делал — все визиты по порядку
                  </h4>
                  {visitorDetail.sessions.length === 0 ? (
                    <p className="text-sm text-[var(--color-muted)]">
                      Сессии не сохранились (старше 180 дней или витрина без localStorage) —
                      но счётчики визитов и страниц выше остаются.
                    </p>
                  ) : (
                    <div className="space-y-3" data-testid="analytics-visitor-card-timeline">
                      {visitorDetail.sessions.map((s, si) => {
                        const evs = visitorDetail.timeline.filter((e) => e.session_id === s.id);
                        const sBot = s.is_bot === 1;
                        return (
                          <div
                            key={s.id}
                            className="rounded-[10px] border border-[var(--color-border)] p-3"
                          >
                            <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                              <span className="font-semibold text-[var(--color-heading)]">
                                Визит {si + 1} из {visitorDetail.sessions.length}
                              </span>
                              <span className="text-[var(--color-muted)]">
                                {fmtTime(s.first_seen)} → {fmtTime(s.last_seen)}
                              </span>
                              <span
                                className="text-[var(--color-muted)]"
                                title={s.landing || undefined}
                              >
                                заходил на{" "}
                                {s.landing ? pageTitleOf(s.landing, giftNamesOf(evs)) : "—"}
                              </span>
                              <span className="text-[var(--color-muted)]">
                                страниц: {s.views} · событий: {s.events}
                              </span>
                              {sBot ? (
                                <span
                                  className="rounded-full bg-purple-100 px-2 py-0.5 text-purple-800"
                                  title={s.bot_reason}
                                >
                                  Бот{s.bot_reason ? ` (${s.bot_reason})` : ""}
                                </span>
                              ) : (s.bot_score ?? 0) >= SUSPICION_THRESHOLD ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-amber-800">
                                  Подозрение {s.bot_score}
                                </span>
                              ) : (
                                <span className="rounded-full bg-green-100 px-2 py-0.5 text-green-800">
                                  Человек
                                </span>
                              )}
                              {s.referrer && (
                                <span className="text-[var(--color-muted)]" title={s.referrer}>
                                  с {hostOf(s.referrer)}
                                </span>
                              )}
                            </div>
                            {evs.length === 0 ? (
                              <p className="text-xs text-[var(--color-muted)]">
                                Событий не записано.
                              </p>
                            ) : (
                              /* Task 172: тот же «Ход визита» по шагам, что и в
                                 карточке «🧭 Визит», — блок с кликами стал
                                 наглядным (просьба владельца) */
                              <VisitStepsView
                                events={evs}
                                lastSeen={s.last_seen}
                                fullyLoaded={evs.length >= s.events}
                                clock={false}
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {visitorDetail.timeline.length >= 1000 && (
                    <p className="mt-2 text-xs text-[var(--color-muted)]">
                      Показаны первые 1000 событий — их у посетителя больше.
                    </p>
                  )}
                </section>

                <p className="text-[11px] text-[var(--color-muted)]">
                  Кука lk_vid — случайный UUID без личных данных: по ней видно только
                  поведение на витрине, не личность.
                </p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
