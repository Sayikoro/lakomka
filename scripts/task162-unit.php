<?php
/**
 * Task 162: юнит SQL-семантики upsert посетителей + классификация бот/человек
 * + versionNewer. Отдельный файл, чтобы не воевать с кавычками bash-heredoc
 * (в heredoc-варианте \u0027 в SQL не раскрывался и весь юнит падал).
 *
 * Запуск: php scripts/task162-unit.php <ROOT> <TMPDB>
 */
$root = $argv[1];
$tmpdb = $argv[2];

require $root . '/backend/src/DbMigrations.php';

$pdo = new PDO('sqlite:' . $tmpdb);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

// база с нуля: 006 (visit_sessions/events) + 007 (отпечаток) + 011 (visitors)
foreach (['006_analytics.sql', '007_analytics_fingerprint.sql', '011_visitors.sql'] as $mig) {
    $pdo->exec(file_get_contents($root . '/backend/migrations/' . $mig));
}
echo 'migrated:', (int) in_array(
    'vid',
    array_map(fn ($c) => $c['name'], $pdo->query('PRAGMA table_info(visit_sessions)')->fetchAll()),
), "\n";

// upsert — точь-в-точь как в VisitGuard::visitorUpsert
$up = $pdo->prepare(
    "INSERT INTO visitors
       (vid, visits, bot_visits, pageviews, first_seen, last_seen,
        first_referrer, last_referrer,
        utm_source, utm_medium, utm_campaign, utm_content, utm_term,
        user_agent, ip_hash, ip_mask)
     VALUES (?, 1, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(vid) DO UPDATE SET
        visits = visits + 1,
        bot_visits = bot_visits + excluded.bot_visits,
        last_seen = excluded.last_seen,
        last_referrer = excluded.last_referrer,
        utm_source = CASE WHEN excluded.utm_source != '' THEN excluded.utm_source ELSE utm_source END,
        utm_medium = CASE WHEN excluded.utm_medium != '' THEN excluded.utm_medium ELSE utm_medium END,
        utm_campaign = CASE WHEN excluded.utm_campaign != '' THEN excluded.utm_campaign ELSE utm_campaign END,
        utm_content = CASE WHEN excluded.utm_content != '' THEN excluded.utm_content ELSE utm_content END,
        utm_term = CASE WHEN excluded.utm_term != '' THEN excluded.utm_term ELSE utm_term END,
        user_agent = excluded.user_agent,
        ip_hash = excluded.ip_hash,
        ip_mask = excluded.ip_mask"
);
$now = date('c');
$up->execute(['vidA', 0, $now, $now, 'https://ya.ru/x', 'https://ya.ru/x', 'yandex', 'cpc', 'wint', '', '', 'UA', 'h1', 'm1']);
$up->execute(['vidA', 0, $now, $now, '', 'https://vk.com/y', '', '', '', '', '', 'UA', 'h1', 'm1']); // второй визит, UTM пустой
$r = $pdo->query("SELECT visits, bot_visits, first_referrer, last_referrer, utm_source, utm_medium FROM visitors WHERE vid = 'vidA'")->fetch(PDO::FETCH_ASSOC);
echo 'visits2:', $r['visits'], ';utm2:', $r['utm_source'], '/', $r['utm_medium'], "\n"; // пустой UTM второго визита не перетёр первый
$up->execute(['vidA', 1, $now, $now, '', 'https://t.me/z', 'telegram', '', '', '', '', 'UA', 'h1', 'm1']); // визит бота с новым источником
$r = $pdo->query("SELECT visits, bot_visits, first_referrer, last_referrer, utm_source, utm_medium FROM visitors WHERE vid = 'vidA'")->fetch(PDO::FETCH_ASSOC);
echo 'visits:', $r['visits'], ';bot:', $r['bot_visits'], ';first:', $r['first_referrer'], ';last:', $r['last_referrer'], ';utm:', $r['utm_source'], '/', $r['utm_medium'], "\n";
$up->execute(['vidB', 1, $now, $now, '', 'https://scanner.io/', '', '', '', '', '', 'Bot UA', 'h2', 'm2']); // только боты
$up->execute(['vidB', 1, $now, $now, '', 'https://scanner.io/', '', '', '', '', '', 'Bot UA', 'h2', 'm2']); // второй визит бота (2/2)
// классификация как в summary/visitors
$q = $pdo->query(
    'SELECT SUM(CASE WHEN bot_visits >= visits THEN 1 ELSE 0 END) bots,
            SUM(CASE WHEN bot_visits < visits THEN 1 ELSE 0 END) humans,
            SUM(CASE WHEN visits > 1 THEN 1 ELSE 0 END) returned FROM visitors'
)->fetch(PDO::FETCH_ASSOC);
echo 'cls:', $q['bots'], '/', $q['humans'], '/', $q['returned'], "\n";

// normVersion + versionNewer как в AdminSiteUpdateController
function normVersion(?string $v): string
{
    $v = strtolower(trim((string) $v));
    if ($v === '') {
        return '0';
    }
    $v = str_replace('-', '.', $v);
    $v = (string) preg_replace('/[^0-9.]/', '', $v);
    return trim($v, '.') ?: '0';
}
echo 'newer:', (int) (version_compare(normVersion('2026.12.12-1211'), normVersion('2026.11.24-0357'), '>')),
    ';same:', (int) (version_compare(normVersion('2026.12.12-1211'), normVersion('2026.12.12-1211'), '>')), "\n";
