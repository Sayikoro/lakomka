<?php

require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../Crypto.php';

/**
 * Task 152: данные для дашборда админки.
 *
 * daily()  — динамика по дням: заказы, сумма, визиты (люди/боты, просмотры).
 *            Один эндпоинт обслуживает и дашборд, и график в «Аналитике».
 * alerts() — плитки-тревоги: письма клиенту не ушли (email_sent = 0) и
 *            опубликованные товары с остатком ниже порога.
 */
class AdminDashboardController
{
    /** Дефолтный порог «заканчивается», если нет настройки low_stock_threshold. */
    private const DEFAULT_STOCK_THRESHOLD = 5;

    /* ========================= ГРАФИК ПО ДНЯМ ======================= */

    /**
     * GET /api/admin/dashboard/daily?days=14[&from=YYYY-MM-DD&to=YYYY-MM-DD]
     * Ответ: {data: {days: [{date, orders, orders_sum_kopecks, sessions,
     *          humans, bots, views}], from, to}} — пропущенные дни заполнены нулями.
     */
    public static function daily(PDO $pdo): void
    {
        Auth::requireAuth();

        $from = trim($_GET['from'] ?? '');
        $to   = trim($_GET['to'] ?? '');
        if (!preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $to) || $from > $to) {
            $days = (int)($_GET['days'] ?? 14);
            if ($days < 1 || $days > 365) $days = 14;
            $to = date('Y-m-d');
            $from = date('Y-m-d', strtotime($to) - ($days - 1) * 86400);
        }

        $fromISO = $from . 'T00:00:00+10:00';
        $toISO   = $to . 'T23:59:59+10:00';

        /* Заказы по дням: количество и деньги.
           Task 169: created_at хранится в хабаровском времени (date('c'),
           миграция 016 перевела старые строки) — substr(1,10) даёт
           хабаровский день. */
        $o = $pdo->prepare(
            "SELECT substr(created_at, 1, 10) d, COUNT(*) n, COALESCE(SUM(total_kopecks), 0) s
             FROM orders WHERE created_at >= ? AND created_at <= ? GROUP BY d"
        );
        $o->execute([$fromISO, $toISO]);
        $ordersByDay = [];
        foreach ($o->fetchAll() as $r) {
            $ordersByDay[$r['d']] = [(int)$r['n'], (int)$r['s']];
        }

        /* Визиты по дням: сессии, люди, боты, просмотры */
        $v = $pdo->prepare(
            "SELECT substr(first_seen, 1, 10) d, COUNT(*) n,
                    SUM(CASE WHEN is_bot = 0 THEN 1 ELSE 0 END) humans,
                    SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) bots,
                    COALESCE(SUM(views), 0) views
             FROM visit_sessions WHERE first_seen >= ? AND first_seen <= ? GROUP BY d"
        );
        $v->execute([$fromISO, $toISO]);
        $visitsByDay = [];
        foreach ($v->fetchAll() as $r) {
            $visitsByDay[$r['d']] = [(int)$r['n'], (int)$r['humans'], (int)$r['bots'], (int)$r['views']];
        }

        /* Собираем непрерывную шкалу дней с нулями в пропусках */
        $days = [];
        $cur = strtotime($from);
        $end = strtotime($to);
        while ($cur <= $end) {
            $d = date('Y-m-d', $cur);
            [$on, $os] = $ordersByDay[$d] ?? [0, 0];
            [$vn, $vh, $vb, $vw] = $visitsByDay[$d] ?? [0, 0, 0, 0];
            $days[] = [
                'date' => $d,
                'orders' => $on,
                'orders_sum_kopecks' => $os,
                'sessions' => $vn,
                'humans' => $vh,
                'bots' => $vb,
                'views' => $vw,
            ];
            $cur = strtotime('+1 day', $cur);
        }

        jsonResponse(['data' => ['from' => $from, 'to' => $to, 'days' => $days]]);
    }

    /* ======================== ПЛИТКИ-ТРЕВОГИ ======================== */

    /**
     * GET /api/admin/dashboard/alerts
     * Task 163 (п.20): к письмам и остаткам добавлены аномалии трафика —
     * всплеск визитов (сегодня втрое выше среднего за прошлую неделю),
     * доля ботов, давление rate-limit и всплеск неудачных входов.
     * Ответ: {data: {
     *   emails_failed: {count, latest: [...]},
     *   low_stock: {count, threshold, items: [...]},
     *   traffic: {sessions_today, humans_today, bots_today,
     *             week_avg_sessions, spike, bot_share, bot_share_high,
     *             rate_limit_hits, logins_failed_24h}
     * }}
     */
    public static function alerts(PDO $pdo): void
    {
        Auth::requireAuth();

        /* Письма клиенту, которые не ушли (email_sent = 0 после создания заказа
         * или повторной попытки). Пять свежих — чтобы сразу видеть какие. */
        $emailCount = (int)$pdo->query(
            'SELECT COUNT(*) FROM orders WHERE email_sent = 0'
        )->fetchColumn();
        $latest = $pdo->query(
            'SELECT id, order_number, customer_name, created_at FROM orders
             WHERE email_sent = 0 ORDER BY id DESC LIMIT 5'
        )->fetchAll();
        foreach ($latest as &$row) {
            $row['customer_name'] = Crypto::decrypt($row['customer_name']);
        }
        unset($row);

        /* Порог «заканчивается» — настройка low_stock_threshold (default 5) */
        $threshold = self::DEFAULT_STOCK_THRESHOLD;
        $st = $pdo->prepare("SELECT value FROM settings WHERE key = 'low_stock_threshold'");
        $st->execute();
        if ($row = $st->fetch()) {
            $custom = (int)$row['value'];
            if ($custom >= 0 && $custom <= 1000) $threshold = $custom;
        }

        $lowStmt = $pdo->prepare(
            'SELECT id, name, type, stock_qty FROM products
             WHERE is_published = 1 AND stock_qty <= ?
             ORDER BY stock_qty ASC, id ASC LIMIT 8'
        );
        $lowStmt->execute([$threshold]);
        $lowItems = [];
        foreach ($lowStmt->fetchAll() as $r) {
            $lowItems[] = [
                'id' => (int)$r['id'],
                'name' => $r['name'],
                'type' => $r['type'],
                'stock_qty' => (int)$r['stock_qty'],
            ];
        }
        $lowCountStmt = $pdo->prepare(
            'SELECT COUNT(*) FROM products WHERE is_published = 1 AND stock_qty <= ?'
        );
        $lowCountStmt->execute([$threshold]);

        /* Task 163 (п.20): аномалии трафика.
           Сегодня (с полуночи) против среднего дня прошлой недели. */
        /* Task 169: «сегодня» — хабаровская полночь (date_default_timezone_set
           Asia/Vladivostok), в том же формате +10:00, что и строки в базе. */
        $todayStart = date('c', strtotime('today'));
        $weekStart = date('c', strtotime('-7 days', strtotime('today') - 7 * 86400));
        $weekEnd = date('c', strtotime('today') - 1); // до начала сегодня

        $t = $pdo->prepare(
            "SELECT COUNT(*) sessions,
                    SUM(CASE WHEN is_bot = 0 THEN 1 ELSE 0 END) humans,
                    SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) bots
             FROM visit_sessions WHERE first_seen >= ?"
        );
        $t->execute([$todayStart]);
        $today = $t->fetch() ?: [];

        $w = $pdo->prepare(
            "SELECT COUNT(*) sessions FROM visit_sessions WHERE first_seen >= ? AND first_seen <= ?"
        );
        $w->execute([$weekStart, $weekEnd]);
        $weekSessions = (int)$w->fetchColumn();
        $weekAvg = $weekSessions > 0 ? $weekSessions / 7.0 : 0.0;

        $sessionsToday = (int)($today['sessions'] ?? 0);
        $humansToday = (int)($today['humans'] ?? 0);
        $botsToday = (int)($today['bots'] ?? 0);
        // Всплеск: сегодня уже ≥3× среднего дня прошлой недели (и день ещё идёт)
        $spike = $weekAvg > 0 && $sessionsToday >= max(10, (int)ceil($weekAvg * 3));

        $botShare = $sessionsToday > 0 ? (int)round($botsToday * 100 / $sessionsToday) : 0;

        /* Давление rate-limit: сколько bucket'ов обновлялось за последний час.
           Task 169: updated_at — строка date('c'), граница в том же формате. */
        $rlHits = 0;
        try {
            $st = $pdo->prepare('SELECT COUNT(*) FROM rate_limits WHERE updated_at > ?');
            $st->execute([date('c', time() - 3600)]);
            $rlHits = (int)$st->fetchColumn();
        } catch (Throwable $e) {
            $rlHits = 0;
        }

        /* Неудачные входы за сутки — всплеск может значить перебор пароля */
        $loginsFailed = 0;
        try {
            $st = $pdo->prepare(
                'SELECT COUNT(*) FROM login_attempts WHERE success = 0 AND created_at > ?'
            );
            $st->execute([date('c', time() - 86400)]);
            $loginsFailed = (int)$st->fetchColumn();
        } catch (Throwable $e) {
            $loginsFailed = 0;
        }

        jsonResponse(['data' => [
            'emails_failed' => ['count' => $emailCount, 'latest' => $latest],
            'low_stock' => ['count' => (int)$lowCountStmt->fetchColumn(), 'threshold' => $threshold, 'items' => $lowItems],
            'traffic' => [
                'sessions_today' => $sessionsToday,
                'humans_today' => $humansToday,
                'bots_today' => $botsToday,
                'week_avg_sessions' => $weekAvg > 0 ? (int)round($weekAvg) : 0,
                'spike' => $spike,
                'bot_share' => $botShare,
                'bot_share_high' => $sessionsToday >= 10 && $botShare >= 60,
                'rate_limit_hits' => $rlHits,
                'rate_limit_pressure' => $rlHits >= 50,
                'logins_failed_24h' => $loginsFailed,
            ],
        ]]);
    }

    /* ==================== ЧЕК-ЛИСТ ЗДОРОВЬЯ ========================= */

    /**
     * GET /api/admin/dashboard/checklist — Task 163 (п.46): автоматический
     * список «что в магазине не в порядке». Система находит проблемы до
     * покупателей: товары без фото/цены/описания, черновики, бэкап старше
     * интервала, база новее бэкапа, зависшие письма, неудачные входы.
     * Каждый пункт — счётчик + ссылка на раздел, где это чинить.
     */
    public static function checklist(PDO $pdo): void
    {
        Auth::requireAuth();

        $items = [];

        $q = static function (string $sql, array $params = []) use ($pdo): int {
            try {
                $st = $pdo->prepare($sql);
                $st->execute($params);
                return (int)$st->fetchColumn();
            } catch (Throwable $e) {
                return 0;
            }
        };

        $noPhoto = $q(
            "SELECT COUNT(*) FROM products p
             WHERE p.deleted_at IS NULL AND p.is_published = 1 AND p.type != 'recipe'
               AND NOT EXISTS (SELECT 1 FROM product_images pi WHERE pi.product_id = p.id AND pi.media_type = 'image')"
        );
        if ($noPhoto > 0) {
            $items[] = ['key' => 'no_photo', 'count' => $noPhoto,
                'label' => 'опубликованных подарков без фото', 'href' => '/admin/products?filter=no_photo', 'severity' => 'warn'];
        }

        $noPrice = $q(
            "SELECT COUNT(*) FROM products
             WHERE deleted_at IS NULL AND is_published = 1 AND type != 'recipe' AND price_kopecks <= 0"
        );
        if ($noPrice > 0) {
            $items[] = ['key' => 'no_price', 'count' => $noPrice,
                'label' => 'опубликованных подарков без цены', 'href' => '/admin/products?filter=no_price', 'severity' => 'warn'];
        }

        $noDesc = $q(
            "SELECT COUNT(*) FROM products
             WHERE deleted_at IS NULL AND is_published = 1 AND type != 'recipe'
               AND (description IS NULL OR description = '')"
        );
        if ($noDesc > 0) {
            $items[] = ['key' => 'no_description', 'count' => $noDesc,
                'label' => 'подарков без описания', 'href' => '/admin/products', 'severity' => 'info'];
        }

        $drafts = $q(
            "SELECT COUNT(*) FROM products WHERE deleted_at IS NULL AND is_published = 0"
        );
        if ($drafts > 0) {
            $items[] = ['key' => 'drafts', 'count' => $drafts,
                'label' => 'черновиков ждут публикации', 'href' => '/admin/products?filter=drafts', 'severity' => 'info'];
        }

        $ordersNew = $q("SELECT COUNT(*) FROM orders WHERE status = 'new'");
        if ($ordersNew > 0) {
            $items[] = ['key' => 'orders_new', 'count' => $ordersNew,
                'label' => 'новых заказов ждут подтверждения', 'href' => '/admin/orders', 'severity' => 'warn'];
        }

        $emailsFailed = $q('SELECT COUNT(*) FROM orders WHERE email_sent = 0');
        if ($emailsFailed > 0) {
            $items[] = ['key' => 'emails_failed', 'count' => $emailsFailed,
                'label' => 'писем клиенту не ушло', 'href' => '/admin/orders?email=0', 'severity' => 'warn'];
        }

        /* Бэкап: старше интервала или база новее снимка */
        $interval = 3;
        $st = $pdo->prepare("SELECT value FROM settings WHERE key = 'backup_interval_days'");
        $st->execute();
        $row = $st->fetch();
        if ($row && (int)$row['value'] > 0) $interval = (int)$row['value'];

        $lastBackupTime = 0;
        require_once __DIR__ . '/../Paths.php';
        foreach (glob(Paths::backupsDir() . '/*.sqlite') ?: [] as $f) {
            $m = @filemtime($f);
            if ($m && $m > $lastBackupTime) $lastBackupTime = $m;
        }
        $dbFile = dirname(__DIR__) . '/../storage/database.sqlite';
        $dbMtime = is_file($dbFile) ? (int)@filemtime($dbFile) : 0;

        if ($lastBackupTime === 0) {
            $items[] = ['key' => 'no_backup', 'count' => 1,
                'label' => 'резервных копий нет вообще', 'href' => '/admin/settings?tab=health', 'severity' => 'warn'];
        } else {
            $ageDays = (int)floor((time() - $lastBackupTime) / 86400);
            if ($ageDays > $interval) {
                $items[] = ['key' => 'backup_old', 'count' => $ageDays,
                    'label' => 'суток с последнего бэкапа (интервал: ' . $interval . ')', 'href' => '/admin/settings?tab=health', 'severity' => 'warn'];
            }
            if ($dbMtime > $lastBackupTime) {
                $items[] = ['key' => 'backup_stale', 'count' => 1,
                    'label' => 'база изменена позже последнего бэкапа', 'href' => '/admin/settings?tab=health', 'severity' => 'info'];
            }
        }

        $loginsFailed = $q(
            'SELECT COUNT(*) FROM login_attempts WHERE success = 0 AND created_at > ' .
            $pdo->quote(date('c', time() - 86400))
        );
        if ($loginsFailed > 0) {
            $items[] = ['key' => 'logins_failed', 'count' => $loginsFailed,
                'label' => 'неудачных попыток входа за сутки', 'href' => '/admin/users?tab=logins', 'severity' => 'warn'];
        }

        $bots = $q(
            'SELECT COUNT(*) FROM bot_hits WHERE last_seen > ' .
            $pdo->quote(date('c', time() - 86400))
        );
        if ($bots > 0) {
            $items[] = ['key' => 'bots_24h', 'count' => $bots,
                'label' => 'обращений ботов за сутки', 'href' => '/admin/analytics', 'severity' => 'info'];
        }

        jsonResponse(['data' => ['items' => $items]]);
    }
}
