-- Task 163: баннеры/акции на главной (п.25).
-- Владелец управляет промо-блоками из админки: картинка, ссылка,
-- период показа, сортировка. Витрина показывает активные сейчас.
CREATE TABLE IF NOT EXISTS banners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT '',
    image_url TEXT NOT NULL,
    link_url TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT 'home_top',
    sort_order INTEGER NOT NULL DEFAULT 0,
    active INTEGER NOT NULL DEFAULT 1,
    starts_at TEXT,
    ends_at TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_banners_place ON banners(place, active, sort_order);
