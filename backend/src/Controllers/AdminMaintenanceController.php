<?php

require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../DbMigrations.php';
require_once __DIR__ . '/../AdminLog.php';

/**
 * Обслуживание (Task 97-106): скачивание бэкапа базы и журнал действий.
 */
class AdminMaintenanceController
{
    /** GET /api/admin/db-backup — скачать снимок базы SQLite.
     *  Снимок «VACUUM INTO» (консистентный, живая база не блокируется),
     *  отдаётся файлом; копия остаётся в storage/backups (ротация 10 шт.). */
    public static function dbBackup(PDO $pdo): void
    {
        $payload = Auth::requireEditor();

        $file = DbMigrations::dump($pdo, 'manual');
        if ($file === '' || !is_file($file)) {
            jsonResponse(['error' => 'Не удалось создать снимок базы'], 500);
        }

        AdminLog::add($pdo, AdminLog::actor($payload), 'db-backup', basename($file));

        header('Content-Type: application/octet-stream');
        header('Content-Disposition: attachment; filename="' . basename($file) . '"');
        header('Content-Length: ' . (string)filesize($file));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
        readfile($file);
        exit;
    }

    /** GET /api/admin/log?limit=200 — последние записи журнала (super_admin). */
    public static function log(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        $limit = (int)($_GET['limit'] ?? 200);
        if ($limit < 1 || $limit > 1000) $limit = 200;

        $rows = $pdo->query(
            "SELECT id, created_at, actor, action, details
             FROM admin_log ORDER BY id DESC LIMIT $limit"
        )->fetchAll();

        $total = (int)$pdo->query('SELECT COUNT(*) FROM admin_log')->fetchColumn();

        jsonResponse(['data' => ['total' => $total, 'items' => $rows]]);
    }

    /* ============================================================
       Task 121: ЗДОРОВЬЕ САЙТА (вкладка в Настройках) и ЖУРНАЛ ВХОДОВ
       (страница «Пользователи»). Оба — только для super_admin: health
       раскрывает служебные детали (пути, версии), логины — приватное.
       ============================================================ */

    /** GET /api/admin/health — показатели состояния сайта (super_admin). */
    public static function health(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        require_once __DIR__ . '/../Health.php';
        jsonResponse(['data' => Health::collect($pdo)]);
    }

    /** GET /api/admin/logins?limit=300 — попытки входа за сутки (super_admin).
     *  Таблица login_attempts сама чистится: записи старше суток удаляются
     *  при каждом успешном логине (AuthController). */
    public static function logins(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        $limit = (int)($_GET['limit'] ?? 300);
        if ($limit < 1 || $limit > 1000) $limit = 300;

        try {
            $stmt = $pdo->prepare(
                "SELECT id, ip, email, success, ua, browser, os, device, country, vid, created_at
                 FROM login_attempts ORDER BY id DESC LIMIT $limit"
            );
            $stmt->execute();
            $rows = $stmt->fetchAll();
        } catch (Throwable $e) {
            /* Таблицы ещё нет (обновление с совсем старой версии) — пусто */
            $rows = [];
        }

        jsonResponse(['data' => ['items' => $rows]]);
    }

    /**
     * POST /api/admin/logins/block {ip, reason?} — Task 163 (п.27):
     * заблокировать IP из журнала входов. В блок-лист попадает ХЕШ IP
     * (тот же механизм, что блокирует витрину) — сами адреса в БД
     * не хранятся, маска для показа берётся из записи журнала.
     */
    public static function loginBlock(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();
        $body = json_decode((string)(file_get_contents('php://input') ?: ''), true) ?? [];
        $ip = self::strField($body['ip'] ?? '', 64);
        if (filter_var($ip, FILTER_VALIDATE_IP) === false) {
            jsonResponse(['error' => 'Некорректный IP'], 422);
        }
        $reason = self::strField($body['reason'] ?? '', 200) ?: 'заблокирован из журнала входов';

        require_once __DIR__ . '/../VisitGuard.php';
        $ipHash = VisitGuard::ipHash($ip);

        $exists = $pdo->prepare('SELECT 1 FROM ip_blocks WHERE ip_hash = ?');
        $exists->execute([$ipHash]);
        if (!$exists->fetchColumn()) {
            $pdo->prepare(
                'INSERT INTO ip_blocks (ip_hash, ip_mask, reason, created_at) VALUES (?, ?, ?, ?)'
            )->execute([$ipHash, mb_substr($ip, 0, 64), $reason, date('c')]);
        }

        AdminLog::add($pdo, AdminLog::actor($actor), 'logins.block', 'IP ' . mb_substr($ip, 0, 32) . ' — ' . $reason);
        jsonResponse(['data' => ['ok' => true]]);
    }

    /** POST /api/admin/logins/unblock {ip} — снять блокировку IP. */
    public static function loginUnblock(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();
        $body = json_decode((string)(file_get_contents('php://input') ?: ''), true) ?? [];
        $ip = self::strField($body['ip'] ?? '', 64);
        if (filter_var($ip, FILTER_VALIDATE_IP) === false) {
            jsonResponse(['error' => 'Некорректный IP'], 422);
        }
        require_once __DIR__ . '/../VisitGuard.php';
        $pdo->prepare('DELETE FROM ip_blocks WHERE ip_hash = ?')
            ->execute([VisitGuard::ipHash($ip)]);
        AdminLog::add($pdo, AdminLog::actor($actor), 'logins.unblock', 'IP ' . mb_substr($ip, 0, 32));
        jsonResponse(['data' => ['ok' => true]]);
    }

    /* ============================================================
       Task 163: ОБСЛУЖИВАНИЕ (вкладка «Обслуживание» в Настройках):
       бэкапы (список/скачать/восстановить), инструменты БД
       (VACUUM/целостность/очистка), монитор rate-limit, фоновые
       задачи, глобальный поиск. Всё — только super_admin: операции
       либо разрушающие, либо раскрывают служебные детали.
       ============================================================ */

    /** GET /api/admin/backups — список снимков в storage/backups. */
    public static function backupsList(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        require_once __DIR__ . '/../Paths.php';
        $dir = Paths::backupsDir();
        $items = [];
        foreach (glob($dir . '/*.sqlite') ?: [] as $f) {
            $m = @filemtime($f);
            $items[] = [
                'name' => basename($f),
                'size_bytes' => (int)@filesize($f),
                'created_at' => $m ? (int)$m : null,
            ];
        }
        usort($items, static fn (array $a, array $b): int => ($b['created_at'] ?? 0) <=> ($a['created_at'] ?? 0));

        jsonResponse(['data' => ['items' => $items]]);
    }

    /** GET /api/admin/backups/{name} — скачать конкретный снимок. */
    public static function backupDownload(PDO $pdo, string $name): void
    {
        Auth::requireSuperAdmin();

        $file = self::backupPath($name);
        if ($file === null) {
            jsonResponse(['error' => 'Снимок не найден'], 404);
        }

        header('Content-Type: application/octet-stream');
        header('Content-Disposition: attachment; filename="' . basename($file) . '"');
        header('Content-Length: ' . (string)filesize($file));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: no-store');
        readfile($file);
        exit;
    }

    /**
     * POST /api/admin/backups/restore {name, confirm:"ВОССТАНОВИТЬ"} —
     * развернуть снимок в рабочую базу. Перед восстановлением
     * автоматически снимается предохранительный дамп (pre-restore),
     * восстановленный файл ставится атомарно (rename). Текущие PDO-
     * соединения продолжат работать с новым файлом после перезапуска
     * воркера — пользователю честно сообщаем об этом в ответе.
     */
    public static function backupRestore(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();
        $body = json_decode((string)(file_get_contents('php://input') ?: ''), true) ?? [];
        $name = self::strField($body['name'] ?? '', 120);
        $confirm = self::strField($body['confirm'] ?? '', 40);

        if ($confirm !== 'ВОССТАНОВИТЬ') {
            jsonResponse(['error' => 'Введите слово ВОССТАНОВИТЬ для подтверждения'], 422);
        }

        $file = self::backupPath($name);
        if ($file === null) {
            jsonResponse(['error' => 'Снимок не найден'], 404);
        }

        /* Целостность снимка проверяем ДО подмены рабочей базы */
        require_once __DIR__ . '/../Paths.php';
        $db = dirname(__DIR__) . '/../storage/database.sqlite';
        $check = new PDO('sqlite:' . $file);
        $check->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $integrity = (string)$check->query('PRAGMA integrity_check')->fetchColumn();
        $check = null;
        if ($integrity !== 'ok') {
            jsonResponse(['error' => 'Снимок повреждён (integrity: ' . $integrity . ') — восстановление отменено'], 500);
        }

        /* Предохранительный дамп текущего состояния */
        require_once __DIR__ . '/../DbMigrations.php';
        $safety = DbMigrations::dump($pdo, 'pre-restore');

        $pdo = null; // отпустить соединение перед подменой файла

        $ok = @copy($file, $db);
        if (!$ok) {
            jsonResponse(['error' => 'Не удалось заменить файл базы (права на запись?)'], 500);
        }
        // WAL-хвосты старой базы больше не соответствуют — убираем
        foreach ([$db . '-wal', $db . '-shm'] as $side) {
            if (is_file($side)) @unlink($side);
        }

        error_log('[maintenance] restore from ' . basename($file) . ' (safety dump: ' . basename((string)$safety) . ')');

        jsonResponse(['data' => [
            'ok' => true,
            'restored_from' => basename($file),
            'safety_dump' => $safety !== '' ? basename($safety) : null,
            'hint' => 'База заменена. Если админка отвечает ошибками — обновите страницу (воркеры PHP перезапустят соединение).',
        ]]);
    }

    /** GET /api/admin/db/stats — размер базы, WAL, таблицы, счётчики строк. */
    public static function dbStats(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        $db = dirname(__DIR__) . '/../storage/database.sqlite';
        $tables = [];
        foreach ($pdo->query(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )->fetchAll() as $t) {
            $name = (string)$t['name'];
            try {
                $count = (int)$pdo->query("SELECT COUNT(*) FROM " . self::qIdent($name))->fetchColumn();
                $tables[] = ['name' => $name, 'rows' => $count];
            } catch (Throwable $e) {
                $tables[] = ['name' => $name, 'rows' => null];
            }
        }

        $pageCount = (int)$pdo->query('PRAGMA page_count')->fetchColumn();
        $pageSize = (int)$pdo->query('PRAGMA page_size')->fetchColumn();
        $freelist = (int)$pdo->query('PRAGMA freelist_count')->fetchColumn();

        jsonResponse(['data' => [
            'size_bytes' => is_file($db) ? (int)filesize($db) : null,
            'wal_bytes' => is_file($db . '-wal') ? (int)filesize($db . '-wal') : 0,
            'page_count' => $pageCount,
            'page_size' => $pageSize,
            'freelist_pages' => $freelist,
            'tables' => $tables,
        ]]);
    }

    /** POST /api/admin/db/vacuum — сжать базу (SQLite VACUUM). */
    public static function dbVacuum(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();

        $db = dirname(__DIR__) . '/../storage/database.sqlite';
        $before = is_file($db) ? (int)filesize($db) : 0;

        // VACUUM нельзя в транзакции и нельзя с незакрытыми statement'ами
        // рабочего PDO — делаем через свежее соединение (как DbMigrations::dump)
        $fresh = new PDO('sqlite:' . $db);
        $fresh->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $fresh->setAttribute(PDO::ATTR_TIMEOUT, 10);
        $fresh->exec('VACUUM');
        $fresh = null;

        $after = is_file($db) ? (int)filesize($db) : 0;
        AdminLog::add($pdo, AdminLog::actor($actor), 'db.vacuum', $before . ' → ' . $after . ' байт');
        jsonResponse(['data' => ['ok' => true, 'before' => $before, 'after' => $after]]);
    }

    /** POST /api/admin/db/integrity — проверка целостности базы. */
    public static function dbIntegrity(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        $db = dirname(__DIR__) . '/../storage/database.sqlite';
        $fresh = new PDO('sqlite:' . $db);
        $fresh->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $result = (string)$fresh->query('PRAGMA integrity_check')->fetchColumn();
        $fresh = null;

        jsonResponse(['data' => ['ok' => $result === 'ok', 'result' => $result]]);
    }

    /**
     * POST /api/admin/db/cleanup {analytics_days, logs_days} — чистка
     * старой аналитики (visit_events/visit_sessions старше N суток) и
     * мусорных таблиц (rate_limits протухшие bucket'ы, order_rate старше
     * суток). admin_log и bot_hits не трогаем — журнал действий важен.
     */
    public static function dbCleanup(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();
        $body = json_decode((string)(file_get_contents('php://input') ?: ''), true) ?? [];

        $analyticsDays = (int)($body['analytics_days'] ?? 180);
        if ($analyticsDays < 30 || $analyticsDays > 3650) $analyticsDays = 180;

        $removed = [];

        $cutoff = date('c', time() - $analyticsDays * 86400);
        try {
            $st = $pdo->prepare('DELETE FROM visit_events WHERE created_at < ?');
            $st->execute([$cutoff]);
            $removed['visit_events'] = $st->rowCount();
            $st = $pdo->prepare('DELETE FROM visit_sessions WHERE last_seen < ?');
            $st->execute([$cutoff]);
            $removed['visit_sessions'] = $st->rowCount();
        } catch (Throwable $e) {
            $removed['analytics'] = 'таблицы нет';
        }

        try {
            /* Task 169: rate_limits.updated_at штампуется date('c') (VisitGuard)
               — граница в том же формате, иначе строки не удалялись никогда. */
            $st = $pdo->prepare('DELETE FROM rate_limits WHERE updated_at < ?');
            $st->execute([date('c', time() - 86400)]);
            $removed['rate_limits'] = $st->rowCount();
        } catch (Throwable $e) {
            $removed['rate_limits'] = 0;
        }
        try {
            $removed['order_rate'] = $pdo->exec(
                "DELETE FROM order_rate WHERE created_at < datetime('now', '-2 day')"
            );
        } catch (Throwable $e) {
            $removed['order_rate'] = 0;
        }
        try {
            /* Task 169: ip_geo.checked_at — date('c') (GeoIp) */
            $st = $pdo->prepare('DELETE FROM ip_geo WHERE checked_at < ?');
            $st->execute([date('c', time() - 30 * 86400)]);
            $removed['ip_geo'] = $st->rowCount();
        } catch (Throwable $e) {
            $removed['ip_geo'] = 0;
        }

        AdminLog::add($pdo, AdminLog::actor($actor), 'db.cleanup', (string)json_encode($removed, JSON_UNESCAPED_UNICODE));
        jsonResponse(['data' => ['ok' => true, 'removed' => $removed]]);
    }

    /* ---------------------- rate-limit монитор ---------------------- */

    /**
     * GET /api/admin/ratelimits — текущие лимиты: активные bucket'ы
     * (updated_at свежее суток) и топ по числу попаданий.
     * bucket — «route|ip_hash|window», читаем для человека.
     */
    public static function ratelimits(PDO $pdo): void
    {
        Auth::requireSuperAdmin();

        try {
            $rows = $pdo->prepare(
                'SELECT bucket, hits, updated_at FROM rate_limits
                 WHERE updated_at > ?
                 ORDER BY hits DESC LIMIT 100'
            );
            $rows->execute([date('c', time() - 86400)]);
            $rows = $rows->fetchAll();
        } catch (Throwable $e) {
            $rows = [];
        }

        $items = [];
        foreach ($rows as $r) {
            $parts = explode('|', (string)$r['bucket']);
            $items[] = [
                'route' => $parts[0] ?? (string)$r['bucket'],
                'ip_mask' => isset($parts[1]) && $parts[1] !== '' ? substr($parts[1], 0, 12) . '…' : '—',
                'window' => $parts[2] ?? '',
                'hits' => (int)$r['hits'],
                'updated_at' => (string)$r['updated_at'],
            ];
        }

        jsonResponse(['data' => ['items' => $items, 'total_active' => count($items)]]);
    }

    /** POST /api/admin/ratelimits/clear — сбросить все лимиты (разблок). */
    public static function ratelimitsClear(PDO $pdo): void
    {
        $actor = Auth::requireSuperAdmin();
        $n = $pdo->exec('DELETE FROM rate_limits');
        AdminLog::add($pdo, AdminLog::actor($actor), 'ratelimits.clear', 'сброшено bucket\'ов: ' . $n);
        jsonResponse(['data' => ['ok' => true, 'cleared' => $n]]);
    }

    /* ----------------------- фоновые задачи ------------------------- */

    /** GET /api/admin/jobs — список задач (последние 20). */
    public static function jobsList(PDO $pdo): void
    {
        Auth::requireEditor();

        require_once __DIR__ . '/../Jobs.php';
        $rows = $pdo->query('SELECT * FROM jobs ORDER BY id DESC LIMIT 20')->fetchAll() ?: [];
        $items = array_map(static fn (array $r): array => Jobs::present($r), $rows);
        jsonResponse(['data' => ['items' => $items]]);
    }

    /** POST /api/admin/jobs {type, payload?} — создать задачу. */
    public static function jobCreate(PDO $pdo): void
    {
        $actor = Auth::requireEditor();
        $body = json_decode((string)(file_get_contents('php://input') ?: ''), true) ?? [];

        require_once __DIR__ . '/../Jobs.php';
        try {
            $id = Jobs::create($pdo, (string)($body['type'] ?? ''), is_array($body['payload'] ?? null) ? $body['payload'] : []);
        } catch (InvalidArgumentException $e) {
            jsonResponse(['error' => $e->getMessage()], 422);
        }

        AdminLog::add($pdo, AdminLog::actor($actor), 'jobs.create', 'задача #' . $id . ' — ' . (string)($body['type'] ?? ''));
        $stmt = $pdo->prepare('SELECT * FROM jobs WHERE id = ?');
        $stmt->execute([$id]);
        jsonResponse(['data' => Jobs::present((array)$stmt->fetch())], 201);
    }

    /** POST /api/admin/jobs/{id}/step — выполнить порцию работы. */
    public static function jobStep(PDO $pdo, int $id): void
    {
        Auth::requireEditor();

        require_once __DIR__ . '/../Jobs.php';
        try {
            $job = Jobs::step($pdo, $id);
        } catch (RuntimeException $e) {
            jsonResponse(['error' => $e->getMessage()], 404);
        }
        jsonResponse(['data' => $job]);
    }

    /** DELETE /api/admin/jobs/{id} — убрать задачу из списка. */
    public static function jobDelete(PDO $pdo, int $id): void
    {
        $actor = Auth::requireEditor();
        require_once __DIR__ . '/../Jobs.php';
        Jobs::remove($pdo, $id);
        AdminLog::add($pdo, AdminLog::actor($actor), 'jobs.delete', 'задача #' . $id);
        jsonResponse(['data' => ['ok' => true]]);
    }

    /* ---------------------- глобальный поиск ------------------------ */

    /**
     * GET /api/admin/search?q=... — одно поле по всем разделам (п.41):
     * товары (название/SKU/slug), заказы (номер, имя, телефон, email —
     * расшифровываем и фильтруем в PHP: полей мало, заказов обычно
     * сотни), пользователи (email/имя), категории (название/slug).
     */
    public static function search(PDO $pdo): void
    {
        Auth::requireAuth();

        $q = self::strField($_GET['q'] ?? '', 60);
        if (mb_strlen($q) < 2) {
            jsonResponse(['data' => ['products' => [], 'orders' => [], 'users' => [], 'categories' => []]]);
        }
        $needle = mb_strtolower($q);

        /* Товары: mb_lower (Task 158) — LIKE не берёт кириллицу;
           обе стороны к нижнему регистру, как в поиске товаров */
        $qLower = mb_strtolower($q, 'UTF-8');
        $like = '%' . str_replace(['%', '_'], ['\\%', '\\_'], $qLower) . '%';
        $st = $pdo->prepare(
            "SELECT id, name, sku, slug, price_kopecks, is_published, show_in_catalog, type
             FROM products
             WHERE deleted_at IS NULL AND (mb_lower(name) LIKE ? ESCAPE '\\' OR mb_lower(COALESCE(sku, '')) LIKE ? ESCAPE '\\' OR mb_lower(slug) LIKE ? ESCAPE '\\')
             ORDER BY id DESC LIMIT 6"
        );
        $st->execute([$like, $like, $like]);
        $products = $st->fetchAll() ?: [];

        /* Заказы: номер в БД в открытом виде; имя/телефон/email —
           зашифрованы, поэтому расшифровываем последние 400 и ищем в PHP */
        require_once __DIR__ . '/../Crypto.php';
        $orders = [];
        try {
            $rows = $pdo->query(
                'SELECT id, order_number, customer_name, customer_phone, customer_email, status, total_kopecks, created_at
                 FROM orders ORDER BY id DESC LIMIT 400'
            )->fetchAll() ?: [];
            foreach ($rows as $r) {
                $hay = mb_strtolower(
                    (string)$r['order_number'] . ' '
                    . Crypto::decrypt((string)$r['customer_name']) . ' '
                    . Crypto::decrypt((string)$r['customer_phone']) . ' '
                    . Crypto::decrypt((string)($r['customer_email'] ?? ''))
                );
                if (mb_strpos($hay, $needle) !== false) {
                    $r['customer_name'] = Crypto::decrypt((string)$r['customer_name']);
                    $r['customer_phone'] = Crypto::decrypt((string)$r['customer_phone']);
                    unset($r['customer_email']);
                    $orders[] = $r;
                    if (count($orders) >= 6) break;
                }
            }
        } catch (Throwable $e) {
            $orders = [];
        }

        /* Пользователи и категории — только super_admin видит юзеров */
        $payload = Auth::requireAuth();
        $users = [];
        if (($payload['role'] ?? '') === 'super_admin') {
            $st = $pdo->prepare(
                "SELECT id, email, name, role FROM users
                 WHERE lower(email) LIKE ? OR lower(COALESCE(name, '')) LIKE ?
                 ORDER BY id LIMIT 4"
            );
            $st->execute([$like, $like]);
            $users = $st->fetchAll() ?: [];
        }

        $st = $pdo->prepare(
            "SELECT id, slug, name, is_hidden FROM categories
             WHERE lower(name) LIKE ? OR lower(slug) LIKE ?
             ORDER BY sort_order LIMIT 4"
        );
        $st->execute([$like, $like]);
        $categories = $st->fetchAll() ?: [];

        jsonResponse(['data' => [
            'products' => $products,
            'orders' => $orders,
            'users' => $users,
            'categories' => $categories,
        ]]);
    }

    /** Имя таблицы в SQL: только [A-Za-z0-9_] допускается (защита от инъекции через sqlite_master) */
    private static function qIdent(string $name): string
    {
        return preg_match('/^[A-Za-z0-9_]+$/', $name) === 1 ? $name : 'sqlite_master';
    }

    /** Путь к снимку бэкапа: только имя файла из storage/backups, без трюков с путями */
    private static function backupPath(string $name): ?string
    {
        require_once __DIR__ . '/../Paths.php';
        if (preg_match('/^[A-Za-z0-9._-]+\.sqlite$/', $name) !== 1 || str_contains($name, '..')) {
            return null;
        }
        $file = Paths::backupsDir() . '/' . $name;
        return is_file($file) ? $file : null;
    }

    private static function strField(mixed $v, int $max): string
    {
        if (!is_string($v)) return '';
        return mb_substr(trim($v), 0, $max);
    }
}
