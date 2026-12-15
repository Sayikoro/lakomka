/* ============================================================
   Task 169: единое «хабаровское» время для всей админки.

   Владелец находится в Хабаровске (Asia/Vladivostok, UTC+10, без
   перехода на летнее время). Всё «время магазина» в базе и в API
   теперь хабаровское (см. backend/migrations/016_khabarovsk_time.sql
   и date_default_timezone_set в public/index.php), поэтому любую
   метку показываем с timeZone: "Asia/Vladivostok" — независимо от
   того, в какой таймзоне открыт браузер.

   Два формата штампов в базе:
   - "2026-12-14T16:12:33+10:00" (или с другим смещением / Z) —
     строки, поставленные date('c'): парсим как есть, смещение
     честно превращается в момент времени;
   - "2026-12-14 06:12:33" — наивные строки datetime('now') (UTC)
     из старых записей журналов/удалений: считаем их UTC.
   ============================================================ */

/** Таймзона магазина (владелец — Хабаровск). */
export const SHOP_TZ = "Asia/Vladivostok";

/** Строка-штамп из БД → момент времени (см. форматы выше). */
export function parseStamp(s: string | null | undefined): Date {
  if (!s) return new Date(NaN);
  const str = String(s).trim();
  if (/(?:Z|[+-]\d{2}:\d{2})$/i.test(str)) {
    return new Date(str);
  }
  return new Date(str.replace(" ", "T") + "Z");
}

const khabDTF = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("ru-RU", { timeZone: SHOP_TZ, ...opts });

/** «16.12.26, 14:05» — списки заказов, карточка заказа, журналы. */
export function fmtKhab(s: string | null | undefined): string {
  const d = parseStamp(s);
  if (Number.isNaN(d.getTime())) return s ?? "—";
  return khabDTF({
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** «16.12, 14:05» — таблицы аналитики, таймлайны визитов. */
export function fmtKhabShort(s: string | null | undefined): string {
  const d = parseStamp(s);
  if (Number.isNaN(d.getTime())) return s ?? "—";
  return khabDTF({
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

/** «14:05:33» — точное время шага в карточке визита (Task 171):
 *  секунды видны, когда человек кликает по страницам подряд. */
export function fmtKhabClock(s: string | null | undefined): string {
  const d = parseStamp(s);
  if (Number.isNaN(d.getTime())) return s ?? "—";
  return khabDTF({ hour: "2-digit", minute: "2-digit", second: "2-digit" }).format(d);
}

/** «16.12.2026» — просто дата. */
export function fmtKhabDate(s: string | null | undefined): string {
  const d = parseStamp(s);
  if (Number.isNaN(d.getTime())) return s ?? "—";
  return khabDTF({ day: "2-digit", month: "2-digit", year: "numeric" }).format(d);
}
