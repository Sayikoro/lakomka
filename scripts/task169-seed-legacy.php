<?php
/**
 * Task 169 E2E: вставка строк в СТАРЫХ форматах времени до старта стенда.
 * Миграция 016_khabarovsk_time.sql применяется при первом запросе к API —
 * e2e проверяет, что эти строки сконвертировались в хабаровский формат
 * 'T' + '+10:00':
 *   visit_sessions.first_seen  "2026-12-13T02:30:00+03:00" (старый date('c')
 *                              сервера в Москве) → "2026-12-13T09:30:00+10:00";
 *   visit_events.created_at    "2026-12-13 05:00:00" (наивный UTC от
 *                              datetime('now'))    → "2026-12-13T15:00:00+10:00";
 *   orders.created_at          "2026-12-13 05:00:00"     → "2026-12-13T15:00:00+10:00";
 *   visitors.first_seen        как visit_sessions.
 *
 * Запуск: php scripts/task169-seed-legacy.php  (ПОСЛЕ task153-e2e-seed,
 * ДО старта сервера стенда)
 */
declare(strict_types=1);

$pkg = dirname(__DIR__) . '/.deploy-package/backend';
if (!is_file($pkg . '/storage/database.sqlite')) {
    fwrite(STDERR, "нет .deploy-package — сначала MODE=both bash scripts/build-static.sh\n");
    exit(1);
}

require $pkg . '/src/Database.php';
require $pkg . '/src/Crypto.php';

$pdo = Database::get();

/* ── уборка от прошлых прогонов ── */
foreach ($pdo->query("SELECT id FROM orders WHERE order_number LIKE 'ЛК-T169%'") as $r) {
    $pdo->prepare('DELETE FROM order_items WHERE order_id = ?')->execute([$r['id']]);
    $pdo->prepare('DELETE FROM order_status_history WHERE order_id = ?')->execute([$r['id']]);
}
$pdo->prepare("DELETE FROM orders WHERE order_number LIKE 'ЛК-T169%'")->execute();
$pdo->prepare("DELETE FROM visit_events WHERE session_id IN (SELECT id FROM visit_sessions WHERE sid LIKE 't169%')")->execute();
$pdo->prepare("DELETE FROM visit_sessions WHERE sid LIKE 't169%'")->execute();
$pdo->prepare("DELETE FROM visitors WHERE vid LIKE 't169%'")->execute();

/* ── сессия-«визит» со старым date('c') московского сервера (+03:00) ── */
$pdo->prepare(
    "INSERT INTO visit_sessions
       (sid, ip_hash, ip_mask, user_agent, is_bot, bot_reason, blocked,
        referrer, landing, screen, views, events, first_seen, last_seen,
        webdriver, mouse_moves, touches, key_downs, accept_lang, fp, vid)
     VALUES (?, ?, ?, ?, 0, '', 0, ?, ?, '1920x1080', 1, 1, ?, ?, 0, 0, 0, 0, 1, '', ?)"
)->execute([
    't169legacy01',
    hash('sha256', 't169-legacy-ip'),
    '203.0.113.9',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'https://yandex.ru/',
    '/',
    '2026-12-13T02:30:00+03:00',
    '2026-12-13T02:31:00+03:00',
    't169legacyvid',
]);
$sessionId = (int)$pdo->lastInsertId();

/* событие с наивной UTC-меткой datetime('now') */
$pdo->prepare(
    "INSERT INTO visit_events (session_id, type, path, gift_id, gift_slug, gift_name, meta, created_at)
     VALUES (?, 'pageview', '/', NULL, '', '', '', '2026-12-13 05:00:00')"
)->execute([$sessionId]);

/* постоянный посетитель в старом формате */
$pdo->prepare(
    "INSERT INTO visitors
       (vid, visits, bot_visits, pageviews, first_seen, last_seen,
        first_referrer, last_referrer, utm_source, utm_medium, utm_campaign,
        utm_content, utm_term, user_agent, ip_hash, ip_mask)
     VALUES ('t169legacyvid', 1, 0, 1, '2026-12-13T02:30:00+03:00', '2026-12-13T02:31:00+03:00',
        'https://yandex.ru/', 'https://yandex.ru/', '', '', '', '', '',
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0 Safari/537.36',
        ?, '203.0.113.9')"
)->execute([hash('sha256', 't169-legacy-ip')]);

/* заказ со старой наивной UTC-меткой created_at (бывший дефолт таблицы) */
$orderNumber = 'ЛК-T169LEG';
$pdo->prepare(
    "INSERT INTO orders (order_number, customer_name, customer_phone, customer_phone_hash,
         customer_email, delivery_method, address, comment, total_kopecks, status,
         visitor_vid, created_at, email_sent, email_error)
     VALUES (?, ?, ?, ?, NULL, 'pickup', NULL, NULL, 150000, 'new', 't169legacyvid', '2026-12-13 05:00:00', NULL, NULL)"
)->execute([
    $orderNumber,
    Crypto::encrypt('Т169 Легаси'),
    Crypto::encrypt('+7 914 300-16-90'),
    Crypto::phoneHash('+7 914 300-16-90'),
]);

echo "seeded legacy rows\n";

/* ── Пере-применение миграции 016 — как в проде ──
 * Сборка уже применяет 016 к пакетной БД (первое открытие при очистке).
 * В проде строки существуют ДО деплоя и миграция конвертирует их при
 * первом запросе НОВОГО кода. Симулируем: снимаем маркер 016 и гоняем
 * DbMigrations::run — UPDATE перепишет legacy-строки в '+10:00'. */
$pdo->prepare("DELETE FROM schema_migrations WHERE version LIKE '016%'")->execute();
require $pkg . '/src/DbMigrations.php';
$res = DbMigrations::run($pdo);
echo "re-applied migrations: " . implode(',', $res['applied'] ?: []) . "\n";

