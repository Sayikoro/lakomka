-- Task 169: каноническое «хабаровское» время в базе.
--
-- Все метки, по которым админка строит периоды, фильтры, графики и «Сегодня»,
-- приводятся к одному виду: ISO-8601 с разделителем 'T' и явным суффиксом
-- смещения '+10:00' (Asia/Vladivostok, UTC+10 — Хабаровск, без летнего времени).
--
-- Почему так: строки date('c') до сих пор хранились в таймзоне СЕРВЕРА
-- (у кого-то +00:00, у кого-то +03:00), а заказы и журналы — наивными
-- строками datetime('now') в UTC со пробелом вместо 'T'. Лексикографическое
-- сравнение смешанных форматов ломает границы периодов и разбивку графика
-- по дням. После миграции одна колонка — один формат.
--
-- Формула: SQLite datetime(...) сначала приводит значение к UTC (понимая
-- и наивные строки datetime('now'), и строки с любым смещением, и суффикс Z),
-- затем добавляет +10 часов. Новые строки штампует PHP date('c') при
-- date_default_timezone_set('Asia/Vladivostok') — тот же формат.
--
-- Повторный запуск безопасен: строки с суффиксом +10:00 не трогаются,
-- а неразбираемые значения (datetime → NULL) пропускаются.

UPDATE orders SET created_at =
    replace(datetime(created_at, '+10 hours'), ' ', 'T') || '+10:00'
WHERE created_at IS NOT NULL AND created_at != ''
  AND datetime(created_at, '+10 hours') IS NOT NULL
  AND substr(created_at, -6) != '+10:00';

UPDATE visit_sessions SET first_seen =
    replace(datetime(first_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE first_seen IS NOT NULL AND first_seen != ''
  AND datetime(first_seen, '+10 hours') IS NOT NULL
  AND substr(first_seen, -6) != '+10:00';

UPDATE visit_sessions SET last_seen =
    replace(datetime(last_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE last_seen IS NOT NULL AND last_seen != ''
  AND datetime(last_seen, '+10 hours') IS NOT NULL
  AND substr(last_seen, -6) != '+10:00';

UPDATE visit_events SET created_at =
    replace(datetime(created_at, '+10 hours'), ' ', 'T') || '+10:00'
WHERE created_at IS NOT NULL AND created_at != ''
  AND datetime(created_at, '+10 hours') IS NOT NULL
  AND substr(created_at, -6) != '+10:00';

UPDATE bot_hits SET first_seen =
    replace(datetime(first_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE first_seen IS NOT NULL AND first_seen != ''
  AND datetime(first_seen, '+10 hours') IS NOT NULL
  AND substr(first_seen, -6) != '+10:00';

UPDATE bot_hits SET last_seen =
    replace(datetime(last_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE last_seen IS NOT NULL AND last_seen != ''
  AND datetime(last_seen, '+10 hours') IS NOT NULL
  AND substr(last_seen, -6) != '+10:00';

UPDATE visitors SET first_seen =
    replace(datetime(first_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE first_seen IS NOT NULL AND first_seen != ''
  AND datetime(first_seen, '+10 hours') IS NOT NULL
  AND substr(first_seen, -6) != '+10:00';

UPDATE visitors SET last_seen =
    replace(datetime(last_seen, '+10 hours'), ' ', 'T') || '+10:00'
WHERE last_seen IS NOT NULL AND last_seen != ''
  AND datetime(last_seen, '+10 hours') IS NOT NULL
  AND substr(last_seen, -6) != '+10:00';

UPDATE login_attempts SET created_at =
    replace(datetime(created_at, '+10 hours'), ' ', 'T') || '+10:00'
WHERE created_at IS NOT NULL AND created_at != ''
  AND datetime(created_at, '+10 hours') IS NOT NULL
  AND substr(created_at, -6) != '+10:00';

UPDATE ip_blocks SET created_at =
    replace(datetime(created_at, '+10 hours'), ' ', 'T') || '+10:00'
WHERE created_at IS NOT NULL AND created_at != ''
  AND datetime(created_at, '+10 hours') IS NOT NULL
  AND substr(created_at, -6) != '+10:00';
