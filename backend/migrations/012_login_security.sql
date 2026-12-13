-- Task 163: безопасность входа и обогащённый журнал входов.
-- 1) TOTP (двухфакторка) для пользователей админки.
-- 2) login_attempts: кто входил — браузер/ОС/устройство из User-Agent,
--    страна по IP (кеш ip_geo), кука постоянного посетителя lk_vid
--    (просил владелец: «куки токен входившего»).
ALTER TABLE users ADD COLUMN totp_secret TEXT;
ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0;

ALTER TABLE login_attempts ADD COLUMN ua TEXT NOT NULL DEFAULT '';
ALTER TABLE login_attempts ADD COLUMN browser TEXT NOT NULL DEFAULT '';
ALTER TABLE login_attempts ADD COLUMN os TEXT NOT NULL DEFAULT '';
ALTER TABLE login_attempts ADD COLUMN device TEXT NOT NULL DEFAULT '';
ALTER TABLE login_attempts ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE login_attempts ADD COLUMN vid TEXT NOT NULL DEFAULT '';

-- Кеш страны по IP (GeoIp): ip → страна, обновляется раз в 7 суток.
-- Внешний запрос ip-api.com делаем только когда кеша нет или он протух.
CREATE TABLE IF NOT EXISTS ip_geo (
    ip TEXT PRIMARY KEY,
    country TEXT NOT NULL DEFAULT '',
    checked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
