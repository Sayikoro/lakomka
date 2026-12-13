-- Task 163: очередь фоновых задач (п.33).
-- Долгие операции (заполнение alt, пакетное сжатие картинок) идут
-- порциями по POST /api/admin/jobs/{id}/step — вкладка админки не
-- блокируется, прогресс виден, сбой одной позиции не роняет задачу.
CREATE TABLE IF NOT EXISTS jobs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT NOT NULL,
    payload TEXT NOT NULL DEFAULT '{}',
    status TEXT NOT NULL DEFAULT 'queued',
    progress INTEGER NOT NULL DEFAULT 0,
    total INTEGER NOT NULL DEFAULT 0,
    result TEXT,
    error TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
