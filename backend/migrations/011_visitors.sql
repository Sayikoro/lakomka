-- Task 162: постоянные посетители по куке lk_vid.
--
-- visit_sessions (Task 133) живут максимум 180 дней и ключуются
-- (sid, ip_hash) — по ним нельзя посчитать возвраты конкретного человека.
-- Теперь витрина выдаёт посетителю случайный UUID в куке lk_vid (без
-- имени/почты/IP — только неперсональный случайный идентификатор), и
-- таблица visitors накапливает его визиты бессрочно:
--   visits     — сколько раз заходил (новая сессия = +1);
--   bot_visits — сколько из этих визитов помечены ботом (по UA/поведению/
--                отпечатку); человек = bot_visits < visits;
--   pageviews  — суммарные просмотры страниц за все визиты;
--   utm_*      — источник захода (первое касание: непустое значение
--                перезаписывается только новым непустым).
-- Сессии связываются с посетителем через visit_sessions.vid.

CREATE TABLE IF NOT EXISTS visitors (
    vid TEXT PRIMARY KEY,
    visits INTEGER NOT NULL DEFAULT 0,
    bot_visits INTEGER NOT NULL DEFAULT 0,
    pageviews INTEGER NOT NULL DEFAULT 0,
    first_seen TEXT NOT NULL,
    last_seen TEXT NOT NULL,
    first_referrer TEXT NOT NULL DEFAULT '',
    last_referrer TEXT NOT NULL DEFAULT '',
    utm_source TEXT NOT NULL DEFAULT '',
    utm_medium TEXT NOT NULL DEFAULT '',
    utm_campaign TEXT NOT NULL DEFAULT '',
    utm_content TEXT NOT NULL DEFAULT '',
    utm_term TEXT NOT NULL DEFAULT '',
    user_agent TEXT NOT NULL DEFAULT '',
    ip_hash TEXT NOT NULL DEFAULT '',
    ip_mask TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_visitors_last_seen ON visitors (last_seen);

ALTER TABLE visit_sessions ADD COLUMN vid TEXT NOT NULL DEFAULT '';
CREATE INDEX IF NOT EXISTS idx_sessions_vid ON visit_sessions (vid);
