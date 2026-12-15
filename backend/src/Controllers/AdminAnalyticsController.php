<?php

require_once __DIR__ . '/../Auth.php';
require_once __DIR__ . '/../AdminLog.php';
require_once __DIR__ . '/../VisitGuard.php';

/**
 * Task 133: аналитика посещений в админке (вкладка «Аналитика»).
 *
 * Читает visit_sessions / visit_events / bot_hits, которые наполняет
 * VisitGuard (сбор с витрины + щит публичных API). Просмотр — всем
 * авторизованным ролям; блокировка IP и очистка — операции изменения
 * (редактор и супер-админ; очистка — только супер-админ).
 */
class AdminAnalyticsController
{
    /** Разрешённые окна периода (сутки). */
    private const DAYS = [1, 3, 7, 30];

    /** Разрешённые размеры страницы таблиц (Task 170: выбор 20/50/100 в UI). */
    private const PAGE_SIZES = [20, 50, 100];

    /* ============================ СВОДКА ============================ */

    /** GET /api/admin/analytics/summary?days=7[&from=YYYY-MM-DD&to=YYYY-MM-DD]
     *  Task 152: произвольный период — from/to имеют приоритет над days. */
    public static function summary(PDO $pdo): void
    {
        Auth::requireAuth();
        $range = self::rangeParam();
        $cutoff = $range['from'];
        $upper  = $range['to'];
        $today = date('c', strtotime('today'));

        /* Сессии и события за период */
        $s = $pdo->prepare(
            "SELECT COUNT(*) total,
                    SUM(CASE WHEN is_bot = 0 THEN 1 ELSE 0 END) humans,
                    SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) bots,
                    SUM(views) views
             FROM visit_sessions WHERE first_seen >= ? AND first_seen <= ?"
        );
        $s->execute([$cutoff, $upper]);
        $sess = $s->fetch() ?: [];

        $e = $pdo->prepare(
            "SELECT COUNT(*) events,
                    SUM(CASE WHEN type = 'pageview' THEN 1 ELSE 0 END) pageviews,
                    SUM(CASE WHEN type = 'click' THEN 1 ELSE 0 END) clicks,
                    SUM(CASE WHEN type = 'gift_view' THEN 1 ELSE 0 END) gift_views,
                    SUM(CASE WHEN type = 'cart_add' THEN 1 ELSE 0 END) cart_adds,
                    SUM(CASE WHEN type = 'contact_click' THEN 1 ELSE 0 END) contact_clicks,
                    SUM(CASE WHEN type = 'pdf_open' THEN 1 ELSE 0 END) pdf_opens
             FROM visit_events WHERE created_at >= ? AND created_at <= ?"
        );
        $e->execute([$cutoff, $upper]);
        $ev = $e->fetch() ?: [];

        $s2 = $pdo->prepare(
            "SELECT COUNT(*) sessions, SUM(views) views FROM visit_sessions WHERE first_seen >= ?"
        );
        $s2->execute([$today]);
        $todayRow = $s2->fetch() ?: [];

        $e2 = $pdo->prepare(
            "SELECT COUNT(*) events FROM visit_events WHERE created_at >= ?"
        );
        $e2->execute([$today]);

        $blocked = (int)$pdo->query('SELECT COUNT(*) FROM ip_blocks')->fetchColumn();

        /* Task 134: люди с высоким баллом «похожести на бота» (30…59) —
           например ИИ-агент, замазавший webdriver. Владелец видит их
           с бейджем «Подозрение» и может разобрать таймлайн. */
        try {
            $sp = $pdo->prepare(
                "SELECT COUNT(*) FROM visit_sessions
                 WHERE first_seen >= ? AND first_seen <= ? AND is_bot = 0 AND bot_score >= ?"
            );
            $sp->execute([$cutoff, $upper, VisitGuard::SUSPICION_THRESHOLD]);
            $suspected = (int)$sp->fetchColumn();
        } catch (Throwable $err) {
            error_log('[analytics suspected] ' . $err->getMessage());
            $suspected = 0;
        }

        /* Task 162: постоянные посетители (кука lk_vid) за период.
           Человек = хотя бы один не-бот визит (bot_visits < visits). */
        $visitors = ['total' => 0, 'humans' => 0, 'bots' => 0, 'returned' => 0];
        try {
            $v = $pdo->prepare(
                "SELECT COUNT(*) total,
                        SUM(CASE WHEN bot_visits >= visits THEN 1 ELSE 0 END) bots,
                        SUM(CASE WHEN bot_visits < visits THEN 1 ELSE 0 END) humans,
                        SUM(CASE WHEN visits > 1 THEN 1 ELSE 0 END) returned
                 FROM visitors WHERE last_seen >= ? AND last_seen <= ?"
            );
            $v->execute([$cutoff, $upper]);
            $vrow = $v->fetch() ?: [];
            $visitors = [
                'total' => (int)($vrow['total'] ?? 0),
                'humans' => (int)($vrow['humans'] ?? 0),
                'bots' => (int)($vrow['bots'] ?? 0),
                'returned' => (int)($vrow['returned'] ?? 0),
            ];
        } catch (Throwable $err) {
            error_log('[analytics visitors] ' . $err->getMessage());
        }

        jsonResponse(['data' => [
            'days' => $range['days'],
            'from' => $_GET['from'] ?? null,
            'to' => $_GET['to'] ?? null,
            'period' => [
                'sessions' => (int)($sess['total'] ?? 0),
                'humans' => (int)($sess['humans'] ?? 0),
                'bots' => (int)($sess['bots'] ?? 0),
                'suspected' => $suspected,
                'views' => (int)($sess['views'] ?? 0),
                'events' => (int)($ev['events'] ?? 0),
                'pageviews' => (int)($ev['pageviews'] ?? 0),
                'clicks' => (int)($ev['clicks'] ?? 0),
                'gift_views' => (int)($ev['gift_views'] ?? 0),
                'cart_adds' => (int)($ev['cart_adds'] ?? 0),
                'contact_clicks' => (int)($ev['contact_clicks'] ?? 0),
                'pdf_opens' => (int)($ev['pdf_opens'] ?? 0),
            ],
            'today' => [
                'sessions' => (int)($todayRow['sessions'] ?? 0),
                'views' => (int)($todayRow['views'] ?? 0),
                'events' => (int)$e2->fetchColumn(),
            ],
            'blocked_ips' => $blocked,
            'visitors' => $visitors,
            'funnel' => self::funnel($pdo, $cutoff, $upper),
            'micro' => self::microConversions($pdo, $cutoff, $upper),
            'gifts' => self::topGifts($pdo, $cutoff, $upper),
            'pages' => self::topPages($pdo, $cutoff, $upper),
            'sources' => self::sources($pdo, $cutoff, $upper),
            'utm_sources' => self::utmSources($pdo, $cutoff, $upper),
        ]]);
    }

    /* ================== ВОРОНКА И МИКРО-КОНВЕРСИИ =================== */

    /**
     * Task 163 (п.16): воронка конверсии за период — визиты (люди) →
     * смотрели подарок → «в корзину» → оформили заказ. Все ступени
     * считаются по УНИКАЛЬНЫМ сессиям людей (боты воронку не надувают);
     * заказы — все за период, из них с известным vid (связка с куки).
     */
    private static function funnel(PDO $pdo, string $cutoff, string $upper): array
    {
        $st = $pdo->prepare(
            "SELECT COUNT(*) FROM visit_sessions
             WHERE first_seen >= ? AND first_seen <= ? AND is_bot = 0"
        );
        $st->execute([$cutoff, $upper]);
        $sessions = (int)$st->fetchColumn();

        $steps = [
            'gift_view' => "SELECT COUNT(DISTINCT session_id) FROM visit_events
                            WHERE type = 'gift_view' AND created_at >= ? AND created_at <= ?
                              AND session_id IN (SELECT id FROM visit_sessions WHERE is_bot = 0)",
            'cart_add'  => "SELECT COUNT(DISTINCT session_id) FROM visit_events
                            WHERE type = 'cart_add' AND created_at >= ? AND created_at <= ?
                              AND session_id IN (SELECT id FROM visit_sessions WHERE is_bot = 0)",
        ];

        $giftViews = 0;
        $cartAdds = 0;
        foreach ($steps as $key => $sql) {
            $st = $pdo->prepare($sql);
            $st->execute([$cutoff, $upper]);
            if ($key === 'gift_view') $giftViews = (int)$st->fetchColumn();
            else $cartAdds = (int)$st->fetchColumn();
        }

        $orders = 0;
        $ordersWithVid = 0;
        try {
            $st = $pdo->prepare(
                "SELECT COUNT(*), SUM(CASE WHEN visitor_vid IS NOT NULL AND visitor_vid != '' THEN 1 ELSE 0 END)
                 FROM orders WHERE created_at >= ? AND created_at <= ?"
            );
            $st->execute([$cutoff, $upper]);
            $row = $st->fetch() ?: [];
            $orders = (int)($row[0] ?? 0);
            $ordersWithVid = (int)($row[1] ?? 0);
        } catch (Throwable $e) {
            /* колонки ещё нет (миграция не применилась) — честный ноль */
        }

        $pct = static function (int $part, int $base): ?int {
            return $base > 0 ? (int)round($part * 100 / $base) : null;
        };

        return [
            'sessions' => $sessions,
            'gift_views' => $giftViews,
            'cart_adds' => $cartAdds,
            'orders' => $orders,
            'orders_with_vid' => $ordersWithVid,
            'conv_view' => $pct($giftViews, $sessions),
            'conv_cart' => $pct($cartAdds, $sessions),
            'conv_order' => $pct($orders, $sessions),
        ];
    }

    /**
     * Task 163 (п.18): микро-конверсии — клики по контактам и открытие
     * PDF-каталогов. Группировка по meta.kind (phone/whatsapp/email/max)
     * и по алиасу документа.
     */
    private static function microConversions(PDO $pdo, string $cutoff, string $upper): array
    {
        $contacts = [];
        $pdfs = [];
        try {
            $st = $pdo->prepare(
                "SELECT COALESCE(json_extract(meta, '$.kind'), 'другое') kind, COUNT(*) c,
                        COUNT(DISTINCT session_id) sessions
                 FROM visit_events
                 WHERE type = 'contact_click' AND created_at >= ? AND created_at <= ?
                 GROUP BY kind ORDER BY c DESC LIMIT 10"
            );
            $st->execute([$cutoff, $upper]);
            foreach ($st->fetchAll() ?: [] as $r) {
                $contacts[] = ['kind' => (string)$r['kind'], 'count' => (int)$r['c'], 'sessions' => (int)$r['sessions']];
            }

            $st = $pdo->prepare(
                "SELECT COALESCE(json_extract(meta, '$.alias'), '') alias,
                        COALESCE(MAX(json_extract(meta, '$.title')), '') title, COUNT(*) c,
                        COUNT(DISTINCT session_id) sessions
                 FROM visit_events
                 WHERE type = 'pdf_open' AND created_at >= ? AND created_at <= ?
                 GROUP BY alias ORDER BY c DESC LIMIT 10"
            );
            $st->execute([$cutoff, $upper]);
            foreach ($st->fetchAll() ?: [] as $r) {
                $pdfs[] = ['alias' => (string)$r['alias'], 'title' => (string)$r['title'], 'count' => (int)$r['c'], 'sessions' => (int)$r['sessions']];
            }
        } catch (Throwable $e) {
            /* SQLite без JSON1 — блок пустой, сводка жива */
        }

        return ['contacts' => $contacts, 'pdfs' => $pdfs];
    }

    /* ========================== ПОДАРКИ ============================= */

    /** Популярность подарков: просмотры карточки, уникальные сессии, «в корзину». */
    private static function topGifts(PDO $pdo, string $cutoff, string $upper): array
    {
        $views = [];
        try {
            $stmt = $pdo->prepare(
                "SELECT gift_slug slug, MAX(gift_name) name,
                        SUM(CASE WHEN type = 'gift_view' THEN 1 ELSE 0 END) views,
                        SUM(CASE WHEN type = 'cart_add' THEN 1 ELSE 0 END) cart_adds,
                        COUNT(DISTINCT CASE WHEN type = 'gift_view' THEN session_id END) sessions
                 FROM visit_events
                 WHERE gift_slug != '' AND created_at >= ? AND created_at <= ?
                 GROUP BY gift_slug ORDER BY views DESC LIMIT 20"
            );
            $stmt->execute([$cutoff, $upper]);
            $views = $stmt->fetchAll() ?: [];
        } catch (Throwable $err) {
            error_log('[analytics gifts] ' . $err->getMessage());
        }
        if ($views === []) {
            return [];
        }

        /* Обложка и цена: из товаров по slug (одним запросом). */
        $slugs = array_map(static fn ($r) => (string)$r['slug'], $views);
        $ph = implode(',', array_fill(0, count($slugs), '?'));
        $prodStmt = $pdo->prepare(
            "SELECT id, slug, price_kopecks FROM products WHERE slug IN ($ph) AND deleted_at IS NULL"
        );
        $prodStmt->execute($slugs);
        $prodBySlug = [];
        foreach ($prodStmt->fetchAll() as $p) {
            $prodBySlug[$p['slug']] = $p;
        }
        $coverStmt = $pdo->prepare(
            "SELECT product_id, url FROM product_images
             WHERE media_type = 'image' AND product_id IN (
                 SELECT id FROM products WHERE slug IN ($ph)
             )
             ORDER BY product_id, sort_order, id"
        );
        $coverStmt->execute($slugs);
        $coverByPid = [];
        foreach ($coverStmt->fetchAll() as $img) {
            $pid = (int)$img['product_id'];
            if (!isset($coverByPid[$pid])) {
                $coverByPid[$pid] = $img['url'];
            }
        }

        $out = [];
        foreach ($views as $r) {
            $slug = (string)$r['slug'];
            $p = $prodBySlug[$slug] ?? null;
            $viewsN = (int)$r['views'];
            $cartN = (int)$r['cart_adds'];
            $out[] = [
                'slug' => $slug,
                'name' => $p['name'] ?? (string)$r['name'] ?: $slug,
                'views' => $viewsN,
                'cart_adds' => $cartN,
                /* Task 139: конверсия просмотр → «в корзину», % (0 просмотров → null) */
                'conv' => $viewsN > 0 ? (int)round($cartN * 100 / $viewsN) : null,
                'sessions' => (int)$r['sessions'],
                'price_kopecks' => $p !== null ? (int)$p['price_kopecks'] : null,
                'cover' => $p !== null ? ($coverByPid[(int)$p['id']] ?? null) : null,
            ];
        }
        return $out;
    }

    /* ========================== СТРАНИЦЫ ============================ */

    /** Страницы: просмотры, средний доскролл, среднее время. */
    private static function topPages(PDO $pdo, string $cutoff, string $upper): array
    {
        $map = [];
        try {
            $stmt = $pdo->prepare(
                "SELECT path, COUNT(*) v FROM visit_events
                 WHERE type = 'pageview' AND created_at >= ? AND created_at <= ?
                 GROUP BY path ORDER BY v DESC LIMIT 15"
            );
            $stmt->execute([$cutoff, $upper]);
            foreach ($stmt->fetchAll() as $r) {
                $map[$r['path']] = ['path' => $r['path'], 'views' => (int)$r['v'], 'scroll' => null, 'time' => null];
            }
        } catch (Throwable $err) {
            error_log('[analytics pages] ' . $err->getMessage());
        }
        if ($map === []) {
            return [];
        }

        /* Доскролл (meta.pct) и время (meta.sec) — через json_extract.
           Если в сборке SQLite нет JSON1 — колонки останутся null, сводка жива. */
        try {
            $stmt = $pdo->prepare(
                "SELECT path, ROUND(AVG(CAST(json_extract(meta, '$.pct') AS REAL))) s
                 FROM visit_events WHERE type = 'scroll' AND created_at >= ? AND created_at <= ? GROUP BY path"
            );
            $stmt->execute([$cutoff, $upper]);
            foreach ($stmt->fetchAll() as $r) {
                if (isset($map[$r['path']])) {
                    $map[$r['path']]['scroll'] = $r['s'] !== null ? (int)$r['s'] : null;
                }
            }
            $stmt = $pdo->prepare(
                "SELECT path, ROUND(AVG(CAST(json_extract(meta, '$.sec') AS REAL))) t
                 FROM visit_events WHERE type = 'leave' AND created_at >= ? AND created_at <= ? GROUP BY path"
            );
            $stmt->execute([$cutoff, $upper]);
            foreach ($stmt->fetchAll() as $r) {
                if (isset($map[$r['path']])) {
                    $map[$r['path']]['time'] = $r['t'] !== null ? (int)$r['t'] : null;
                }
            }
        } catch (Throwable $err) {
            error_log('[analytics json1] ' . $err->getMessage());
        }

        $out = array_values($map);
        usort($out, static fn ($a, $b) => $b['views'] <=> $a['views']);
        return $out;
    }

    /** Откуда приходят: группировка referrer по домену (в PHP). */
    private static function sources(PDO $pdo, string $cutoff, string $upper): array
    {
        $stmt = $pdo->prepare(
            "SELECT referrer, COUNT(*) c FROM visit_sessions
             WHERE first_seen >= ? AND first_seen <= ? GROUP BY referrer ORDER BY c DESC LIMIT 200"
        );
        $stmt->execute([$cutoff, $upper]);

        $hosts = [];
        foreach ($stmt->fetchAll() as $r) {
            $ref = trim((string)$r['referrer']);
            $host = $ref === '' ? '' : ((string)(parse_url($ref, PHP_URL_HOST) ?? ''));
            if ($host === '') {
                $host = $ref === '' ? '' : mb_substr($ref, 0, 60);
            }
            if ($host === '') {
                $host = 'Прямые заходы';
            }
            $hosts[$host] = ($hosts[$host] ?? 0) + (int)$r['c'];
        }
        arsort($hosts);

        $out = [];
        foreach (array_slice($hosts, 0, 10, true) as $host => $c) {
            $out[] = ['source' => $host, 'sessions' => $c];
        }
        return $out;
    }

    /** Task 162: UTM-метки постоянных посетителей (кука lk_vid) за период —
     *  «детально откуда заходили»: campaign/объявления и их визиты. */
    private static function utmSources(PDO $pdo, string $cutoff, string $upper): array
    {
        try {
            $stmt = $pdo->prepare(
                "SELECT utm_source source, utm_medium medium, utm_campaign campaign,
                        COUNT(*) visitors, SUM(visits) visits
                 FROM visitors
                 WHERE utm_source != '' AND last_seen >= ? AND last_seen <= ?
                 GROUP BY utm_source, utm_medium, utm_campaign
                 ORDER BY visits DESC LIMIT 10"
            );
            $stmt->execute([$cutoff, $upper]);
            $out = [];
            foreach ($stmt->fetchAll() ?: [] as $r) {
                $out[] = [
                    'source' => (string)$r['source'],
                    'medium' => (string)$r['medium'],
                    'campaign' => (string)$r['campaign'],
                    'visitors' => (int)$r['visitors'],
                    'visits' => (int)$r['visits'],
                ];
            }
            return $out;
        } catch (Throwable $err) {
            error_log('[analytics utm] ' . $err->getMessage());
            return [];
        }
    }

    /* ========================== СЕССИИ ============================== */

    /** GET /api/admin/analytics/sessions?days=7&bot=all|human|bot|blocked|order&page=1&per_page=20
     *  [&from=YYYY-MM-DD&to=YYYY-MM-DD]
     *
     *  Task 170: серверная пагинация — page/per_page (выбор 20/50/100 в UI)
     *  + total/pages; раньше список жёстко резался 60 сессиями и «ранние
     *  визиты» посмотреть было нельзя. Легаси limit= (старые клиенты,
     *  task134/task169) трактуется как размер страницы — прежние вызовы
     *  не обрезаются двадцатью строками. Фильтр bot=order — только
     *  сессии покупателей (с getOrder-связкой orders.visitor_vid).
     */
    public static function sessions(PDO $pdo): void
    {
        Auth::requireAuth();
        $range = self::rangeParam();
        $cutoff = $range['from'];
        $upper  = $range['to'];
        $bot = (string)($_GET['bot'] ?? 'all');
        if (isset($_GET['per_page'])) {
            $perPage = (int)$_GET['per_page'];
            if (!in_array($perPage, self::PAGE_SIZES, true)) {
                $perPage = 20;
            }
        } else {
            $perPage = max(1, min(200, (int)($_GET['limit'] ?? 20)));
        }
        $page = max(1, (int)($_GET['page'] ?? 1));

        $where = ['last_seen >= ?', 'last_seen <= ?'];
        $params = [$cutoff, $upper];
        if ($bot === 'bot') {
            $where[] = 'is_bot = 1';
        } elseif ($bot === 'human') {
            $where[] = 'is_bot = 0';
        } elseif ($bot === 'blocked') {
            $where[] = 'blocked = 1';
        } elseif ($bot === 'order') {
            $where[] = "EXISTS (SELECT 1 FROM orders o
                       WHERE o.visitor_vid IS NOT NULL AND o.visitor_vid != ''
                         AND o.visitor_vid = visit_sessions.vid)";
        }
        $whereSql = implode(' AND ', $where);

        $countStmt = $pdo->prepare("SELECT COUNT(*) FROM visit_sessions WHERE $whereSql");
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();
        $pages = max(1, (int)ceil($total / $perPage));
        if ($page > $pages) {
            $page = $pages;
        }
        $offset = ($page - 1) * $perPage;

        $stmt = $pdo->prepare(
            "SELECT id, sid, ip_hash, ip_mask, user_agent, is_bot, bot_reason, blocked,
                    referrer, landing, screen, views, events, first_seen, last_seen,
                    bot_score, webdriver, mouse_moves, touches, key_downs, no_input,
                    accept_lang, fp, vid,
                    /* Task 169: дошёл ли посетитель до заказа — связка
                       orders.visitor_vid с кукой lk_vid (колонка с миграции
                       015). Для подсветки строки зелёным в таблице. */
                    COALESCE((SELECT COUNT(*) FROM orders o
                              WHERE o.visitor_vid IS NOT NULL AND o.visitor_vid != ''
                                AND o.visitor_vid = visit_sessions.vid), 0) AS orders
             FROM visit_sessions WHERE $whereSql
             ORDER BY last_seen DESC LIMIT $perPage OFFSET $offset"
        );
        $stmt->execute($params);

        jsonResponse(['data' => [
            'items' => $stmt->fetchAll() ?: [],
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'pages' => $pages,
        ]]);
    }

    /** GET /api/admin/analytics/visitors?days=7&bot=all|human|bot|order&page=1&per_page=20
     *  Task 162: постоянные посетители (кука lk_vid) — сколько раз заходил,
     *  человек или бот, откуда. Пагинация по страницам.
     *  Task 170: фильтр bot=order — только покупатели; per_page из UI
     *  (20/50/100) проходит как есть. */
    public static function visitors(PDO $pdo): void
    {
        Auth::requireAuth();
        $range = self::rangeParam();
        $bot = (string)($_GET['bot'] ?? 'all');
        $page = max(1, (int)($_GET['page'] ?? 1));
        $perPage = (int)($_GET['per_page'] ?? 20);
        if ($perPage < 1 || $perPage > 100) {
            $perPage = 20;
        }

        $where = ['last_seen >= ?', 'last_seen <= ?'];
        $params = [$range['from'], $range['to']];
        if ($bot === 'bot') {
            $where[] = 'bot_visits >= visits';
        } elseif ($bot === 'human') {
            $where[] = 'bot_visits < visits';
        } elseif ($bot === 'order') {
            $where[] = "EXISTS (SELECT 1 FROM orders o
                       WHERE o.visitor_vid IS NOT NULL AND o.visitor_vid != ''
                         AND o.visitor_vid = visitors.vid)";
        }
        $whereSql = implode(' AND ', $where);

        $st = $pdo->prepare("SELECT COUNT(*) FROM visitors WHERE $whereSql");
        $st->execute($params);
        $total = (int)$st->fetchColumn();
        $pages = max(1, (int)ceil($total / $perPage));
        if ($page > $pages) {
            $page = $pages;
        }
        $offset = ($page - 1) * $perPage;

        $stmt = $pdo->prepare(
            "SELECT vid, visits, bot_visits, pageviews, first_seen, last_seen,
                    first_referrer, last_referrer,
                    utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                    user_agent,
                    /* Task 169: заказы этого постоянного посетителя —
                       подсветка зелёным и карточка. */
                    COALESCE((SELECT COUNT(*) FROM orders o
                              WHERE o.visitor_vid IS NOT NULL AND o.visitor_vid != ''
                                AND o.visitor_vid = visitors.vid), 0) AS orders
             FROM visitors WHERE $whereSql
             ORDER BY last_seen DESC
             LIMIT $perPage OFFSET $offset"
        );
        $stmt->execute($params);

        jsonResponse(['data' => [
            'items' => $stmt->fetchAll() ?: [],
            'page' => $page,
            'pages' => $pages,
            'total' => $total,
        ]]);
    }

    /* ====================== КАРТОЧКА ПОСЕТИТЕЛЯ ====================== */

    /** GET /api/admin/analytics/visitors/{vid} — карточка постоянного
     *  посетителя (Task 162): весь профиль из visitors + все его визиты
     *  (visit_sessions.vid) + полный таймлайн событий всех визитов +
     *  агрегаты (страницы, типы событий). Ничего не вычисляем заново —
     *  показываем ровно то, что уже собрано. */
    public static function visitorDetail(PDO $pdo, string $vid): void
    {
        Auth::requireAuth();
        if (preg_match('/^[A-Za-z0-9_-]{8,64}$/', $vid) !== 1) {
            jsonResponse(['error' => 'Некорректный идентификатор посетителя'], 422);
        }

        $st = $pdo->prepare('SELECT * FROM visitors WHERE vid = ?');
        $st->execute([$vid]);
        $visitor = $st->fetch();
        if ($visitor === false) {
            jsonResponse(['error' => 'Посетитель не найден'], 404);
        }
        /* Счётчики — целыми (в некоторых сборках PDO приходят строками) */
        foreach (['visits', 'bot_visits', 'pageviews'] as $k) {
            if (isset($visitor[$k])) {
                $visitor[$k] = (int)$visitor[$k];
            }
        }

        /* Все визиты (сессии) посетителя — со всем, что на них накоплено:
           бот-детект, отпечаток, счётчики ввода, экран, IP-маска. */
        $sess = $pdo->prepare(
            "SELECT id, sid, ip_hash, ip_mask, user_agent, is_bot, bot_reason, blocked,
                    referrer, landing, screen, views, events, first_seen, last_seen,
                    bot_score, webdriver, mouse_moves, touches, key_downs, no_input,
                    accept_lang, fp
             FROM visit_sessions WHERE vid = ?
             ORDER BY first_seen ASC, id ASC LIMIT 200"
        );
        $sess->execute([$vid]);
        $sessions = $sess->fetchAll() ?: [];

        /* Таймлайн: события всех визитов по порядку + агрегаты по путям
           и типам событий (для блоков «страницы» и «поведение»). */
        $timeline = [];
        $pages = [];
        $types = [];
        $ids = array_map(static fn ($r) => (int)$r['id'], $sessions);
        if ($ids !== []) {
            $ph = implode(',', array_fill(0, count($ids), '?'));
            $ev = $pdo->prepare(
                "SELECT session_id, type, path, gift_slug, gift_name, meta, created_at
                 FROM visit_events WHERE session_id IN ($ph) ORDER BY id ASC LIMIT 1000"
            );
            $ev->execute($ids);
            foreach ($ev->fetchAll() ?: [] as $r) {
                $meta = json_decode((string)$r['meta'], true);
                $r['meta'] = is_array($meta) ? $meta : [];
                $timeline[] = $r;
                $type = (string)$r['type'];
                $types[$type] = ($types[$type] ?? 0) + 1;
                if ($type === 'pageview') {
                    $path = (string)$r['path'];
                    if ($path === '') {
                        $path = '/';
                    }
                    if (!isset($pages[$path])) {
                        $pages[$path] = ['path' => $path, 'views' => 0, 'visit_ids' => []];
                    }
                    $pages[$path]['views']++;
                    $pages[$path]['visit_ids'][(int)$r['session_id']] = true;
                }
            }
        }
        $pageList = [];
        foreach ($pages as $p) {
            $pageList[] = ['path' => $p['path'], 'views' => $p['views'], 'visits' => count($p['visit_ids'])];
        }
        usort($pageList, static fn ($a, $b) => $b['views'] <=> $a['views']);
        $pageList = array_slice($pageList, 0, 20);

        /* Task 163: входы в админку с этой куки lk_vid — бейдж в «досье».
           login_attempts чистится за сутки, поэтому показываем свежие. */
        $adminLogins = [];
        try {
            $st = $pdo->prepare(
                "SELECT ip, email, browser, os, device, country, created_at
                 FROM login_attempts WHERE vid = ? AND success = 1
                 ORDER BY id DESC LIMIT 5"
            );
            $st->execute([$vid]);
            $adminLogins = $st->fetchAll() ?: [];
        } catch (Throwable $e) {
            $adminLogins = [];
        }

        /* Task 169: заказы этого посетителя — блок «Заказы» в карточке:
           номер, статус, сумма, дата (хабаровское время), ссылка в админку. */
        $orders = [];
        try {
            $st = $pdo->prepare(
                'SELECT id, order_number, status, total_kopecks, created_at
                 FROM orders WHERE visitor_vid = ?
                 ORDER BY id DESC LIMIT 20'
            );
            $st->execute([$vid]);
            foreach ($st->fetchAll() ?: [] as $r) {
                $orders[] = [
                    'id' => (int)$r['id'],
                    'order_number' => (string)$r['order_number'],
                    'status' => (string)$r['status'],
                    'total_kopecks' => (int)$r['total_kopecks'],
                    'created_at' => (string)$r['created_at'],
                ];
            }
        } catch (Throwable $e) {
            $orders = [];
        }

        jsonResponse(['data' => [
            'visitor' => $visitor,
            'sessions' => $sessions,
            'timeline' => $timeline,
            'pages' => $pageList,
            'event_types' => $types,
            'admin_logins' => $adminLogins,
            'orders' => $orders,
            'totals' => ['sessions' => count($sessions), 'events' => count($timeline)],
        ]]);
    }

    /** GET /api/admin/analytics/sessions/{id}/events?limit=100&offset=0 — таймлайн визита.
     *  Task 170: offset-пагинация + total — длинные визиты больше не
     *  обрезаются тремя сотнями событий, UI подгружает «Показать ещё». */
    public static function sessionEvents(PDO $pdo, int $id): void
    {
        Auth::requireAuth();
        $limit = (int)($_GET['limit'] ?? 100);
        if ($limit < 1 || $limit > 200) {
            $limit = 100;
        }
        $offset = max(0, (int)($_GET['offset'] ?? 0));

        $countStmt = $pdo->prepare('SELECT COUNT(*) FROM visit_events WHERE session_id = ?');
        $countStmt->execute([$id]);
        $total = (int)$countStmt->fetchColumn();

        $stmt = $pdo->prepare(
            "SELECT type, path, gift_slug, gift_name, meta, created_at
             FROM visit_events WHERE session_id = ?
             ORDER BY id ASC LIMIT $limit OFFSET $offset"
        );
        $stmt->execute([$id]);
        $items = [];
        foreach ($stmt->fetchAll() ?: [] as $r) {
            $meta = json_decode((string)$r['meta'], true);
            $r['meta'] = is_array($meta) ? $meta : [];
            $items[] = $r;
        }

        $s = $pdo->prepare('SELECT id, sid, ip_hash, ip_mask, user_agent, is_bot, bot_reason, blocked, referrer, landing, screen, views, events, first_seen, last_seen, bot_score, webdriver, mouse_moves, touches, key_downs, no_input, accept_lang, fp, vid FROM visit_sessions WHERE id = ?');
        $s->execute([$id]);
        $session = $s->fetch();

        /* Task 171: счётчики по типам событий ЗА ВЕСЬ визит — шапка карточки
           («кликов: N», «в корзину: N») показывает честные числа даже когда
           загружена только первая страница таймлайна (100 событий). */
        $statStmt = $pdo->prepare(
            'SELECT type, COUNT(*) c FROM visit_events WHERE session_id = ? GROUP BY type'
        );
        $statStmt->execute([$id]);
        $stats = new stdClass();
        foreach ($statStmt->fetchAll() ?: [] as $r) {
            $stats->{$r['type']} = (int)$r['c'];
        }

        jsonResponse(['data' => [
            'session' => $session ?: null,
            'items' => $items,
            'total' => $total,
            'offset' => $offset,
            'limit' => $limit,
            'stats' => $stats,
        ]]);
    }

    /* ============================ БОТЫ ============================== */

    /** GET /api/admin/analytics/bots?days=7[&from&to]&page=1&per_page=20 — краулеры
     *  на публичных API. Task 170: серверная пагинация (page/per_page/total/pages)
     *  вместо жёсткого LIMIT 60 — весь список бот-хитов доступен по страницам. */
    public static function bots(PDO $pdo): void
    {
        Auth::requireAuth();
        $range = self::rangeParam();
        $perPage = (int)($_GET['per_page'] ?? 20);
        if (!in_array($perPage, self::PAGE_SIZES, true)) {
            $perPage = 20;
        }
        $page = max(1, (int)($_GET['page'] ?? 1));

        $countStmt = $pdo->prepare(
            'SELECT COUNT(*) FROM (SELECT 1 FROM bot_hits WHERE last_seen >= ? AND last_seen <= ? GROUP BY ua, ip_hash)'
        );
        $countStmt->execute([$range['from'], $range['to']]);
        $total = (int)$countStmt->fetchColumn();
        $pages = max(1, (int)ceil($total / $perPage));
        if ($page > $pages) {
            $page = $pages;
        }
        $offset = ($page - 1) * $perPage;

        /* Группируем по ip_hash (а не по маске): маска обобщает соседние
           адреса, а блокировка должна работать по точному хешу. */
        $stmt = $pdo->prepare(
            "SELECT ua, ip_hash, MAX(ip_mask) ip_mask, SUM(hits) hits, MAX(last_seen) last_seen,
                    COUNT(DISTINCT path) paths
             FROM bot_hits WHERE last_seen >= ? AND last_seen <= ?
             GROUP BY ua, ip_hash ORDER BY hits DESC LIMIT $perPage OFFSET $offset"
        );
        $stmt->execute([$range['from'], $range['to']]);

        jsonResponse(['data' => [
            'items' => $stmt->fetchAll() ?: [],
            'page' => $page,
            'per_page' => $perPage,
            'total' => $total,
            'pages' => $pages,
        ]]);
    }

    /* ====================== БЛОКИРОВКА IP =========================== */

    /** POST /api/admin/analytics/block {ip_hash, reason?} — редактор+. */
    public static function block(PDO $pdo): void
    {
        $payload = Auth::requireEditor();
        $body = self::jsonBody();

        $ipHash = (string)($body['ip_hash'] ?? '');
        if (!preg_match('/^[a-f0-9]{64}$/', $ipHash)) {
            jsonResponse(['error' => 'Некорректный ip_hash'], 422);
        }
        $reason = self::str($body['reason'] ?? '', 200);

        $pdo->prepare(
            'INSERT INTO ip_blocks (ip_hash, ip_mask, reason, created_at) VALUES (?, ?, ?, ?)
             ON CONFLICT(ip_hash) DO NOTHING'
        )->execute([$ipHash, self::str($body['ip_mask'] ?? '', 64), $reason, date('c')]);

        /* Пометить существующие сессии этого IP */
        $pdo->prepare('UPDATE visit_sessions SET blocked = 1 WHERE ip_hash = ?')
            ->execute([$ipHash]);

        AdminLog::add($pdo, AdminLog::actor($payload), 'analytics.block', 'IP ' . self::str($body['ip_mask'] ?? '', 32) . ' ' . $reason);
        jsonResponse(['ok' => true]);
    }

    /** POST /api/admin/analytics/unblock {ip_hash} — редактор+. */
    public static function unblock(PDO $pdo): void
    {
        $payload = Auth::requireEditor();
        $body = self::jsonBody();

        $ipHash = (string)($body['ip_hash'] ?? '');
        if (!preg_match('/^[a-f0-9]{64}$/', $ipHash)) {
            jsonResponse(['error' => 'Некорректный ip_hash'], 422);
        }

        $pdo->prepare('DELETE FROM ip_blocks WHERE ip_hash = ?')->execute([$ipHash]);
        $pdo->prepare('UPDATE visit_sessions SET blocked = 0 WHERE ip_hash = ?')
            ->execute([$ipHash]);

        AdminLog::add($pdo, AdminLog::actor($payload), 'analytics.unblock', 'hash ' . substr($ipHash, 0, 12) . '…');
        jsonResponse(['ok' => true]);
    }

    /** GET /api/admin/analytics/blocks — текущий блок-лист. */
    public static function blocks(PDO $pdo): void
    {
        Auth::requireAuth();
        $rows = $pdo->query(
            'SELECT ip_hash, ip_mask, reason, created_at FROM ip_blocks ORDER BY created_at DESC LIMIT 200'
        )->fetchAll() ?: [];
        jsonResponse(['data' => ['items' => $rows]]);
    }

    /* ========================== ОЧИСТКА ============================= */

    /** POST /api/admin/analytics/wipe — удалить всю аналитику (super_admin). */
    public static function wipe(PDO $pdo): void
    {
        $payload = Auth::requireSuperAdmin();

        $events = (int)$pdo->query('SELECT COUNT(*) FROM visit_events')->fetchColumn();
        $sessions = (int)$pdo->query('SELECT COUNT(*) FROM visit_sessions')->fetchColumn();
        $bots = (int)$pdo->query('SELECT COUNT(*) FROM bot_hits')->fetchColumn();

        $pdo->beginTransaction();
        $pdo->exec('DELETE FROM visit_events');
        $pdo->exec('DELETE FROM visit_sessions');
        $pdo->exec('DELETE FROM bot_hits');
        $pdo->commit();

        AdminLog::add(
            $pdo,
            AdminLog::actor($payload),
            'analytics.wipe',
            "события: $events, сессии: $sessions, боты: $bots"
        );
        jsonResponse(['ok' => true, 'removed' => ['events' => $events, 'sessions' => $sessions, 'bot_hits' => $bots]]);
    }

    /* ========================= ХЕЛПЕРЫ ============================== */

    private static function daysParam(): int
    {
        $days = (int)($_GET['days'] ?? 7);
        return in_array($days, self::DAYS, true) ? $days : 7;
    }

    /**
     * Период выборки (Task 152): from/to (YYYY-MM-DD) имеют приоритет над
     * days (1/3/7/30). Верхняя граница всегда конкретная строка — запросы
     * статичны, недостающая граница заменяется «дальним будущим».
     * @return array{days:int, from:string, to:string}
     */
    private static function rangeParam(): array
    {
        $from = trim($_GET['from'] ?? '');
        $to   = trim($_GET['to'] ?? '');
        $okFrom = preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) === 1;
        $okTo   = preg_match('/^\d{4}-\d{2}-\d{2}$/', $to) === 1;

        if ($okFrom || $okTo) {
            return [
                'days' => self::daysParam(),
                /* Task 169: границы произвольного периода — хабаровские сутки
                   (Asia/Vladivostok). Суффикс обязателен: строки в базе
                   хранятся с тем же суффиксом +10:00, лексикографическое
                   сравнение строк одного формата корректно. */
                'from' => $okFrom ? $from . 'T00:00:00+10:00' : '1970-01-01T00:00:00',
                'to'   => $okTo   ? $to . 'T23:59:59+10:00' : '9999-12-31T23:59:59',
            ];
        }

        $days = self::daysParam();
        /* date_default_timezone_set('Asia/Vladivostok') в index.php:
           date('c') даёт строку с +10:00 — тот же формат, что в базе. */
        return [
            'days' => $days,
            'from' => date('c', time() - $days * 86400),
            'to'   => '9999-12-31T23:59:59',
        ];
    }

    private static function jsonBody(): array
    {
        $raw = (string)(file_get_contents('php://input') ?: '');
        $body = json_decode($raw, true);
        return is_array($body) ? $body : [];
    }

    private static function str(mixed $v, int $max): string
    {
        if (!is_string($v)) {
            return '';
        }
        return mb_substr(trim($v), 0, $max);
    }
}
