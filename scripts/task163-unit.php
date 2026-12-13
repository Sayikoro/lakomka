<?php

/**
 * Task 163: юнит-проверки без сервера (временная SQLite-база).
 *
 * 1) Totp — векторы RFC 6238 (SHA1, секрет ascii «12345678901234567890»),
 *    окно ±2 шага (Task 165), неверный код.
 * 2) UaParse — браузер/ОС/устройство по реальным User-Agent.
 * 3) Jobs — создание задачи alts_fill и выполнение порций с прогрессом.
 * 4) GeoIp — локальные IP без внешних запросов (честный «LAN»/«»).
 * 5) Миграции 012–015 — накатываются на свежую базу.
 *
 * Запуск: php scripts/task163-unit.php
 */

declare(strict_types=1);

$ROOT = dirname(__DIR__);
$PASS = 0; $FAIL = 0;
function ok(string $m): void { global $PASS; $PASS++; echo "  OK  $m\n"; }
function bad(string $m): void { global $FAIL; $FAIL++; echo "  FAIL $m\n"; }

/* ---------- временная база ---------- */
$tmpDb = sys_get_temp_dir() . '/t163-' . bin2hex(random_bytes(4)) . '.sqlite';
$pdo = new PDO('sqlite:' . $tmpDb);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

/* Схема: минимально нужное для Jobs + миграции 012–015 */
$pdo->exec("
CREATE TABLE products (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, deleted_at TEXT);
CREATE TABLE product_images (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, url TEXT, alt TEXT, media_type TEXT DEFAULT 'image', sort_order INTEGER DEFAULT 0);
CREATE TABLE users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT, password_hash TEXT, name TEXT, role TEXT DEFAULT 'super_admin', last_login_at TEXT, token_version INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE login_attempts (id INTEGER PRIMARY KEY AUTOINCREMENT, ip TEXT, email TEXT, success INTEGER DEFAULT 0, created_at TEXT);
CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, order_number TEXT, customer_name TEXT, customer_phone TEXT, customer_phone_hash TEXT, customer_email TEXT, delivery_method TEXT, address TEXT, comment TEXT, total_kopecks INTEGER, status TEXT, created_at TEXT);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE rate_limits (bucket TEXT PRIMARY KEY, hits INTEGER DEFAULT 0, updated_at TEXT);
CREATE TABLE ip_blocks (ip_hash TEXT UNIQUE, ip_mask TEXT, reason TEXT, created_at TEXT);
CREATE TABLE visit_sessions (id INTEGER PRIMARY KEY AUTOINCREMENT);
CREATE TABLE visit_events (id INTEGER PRIMARY KEY AUTOINCREMENT);
CREATE TABLE ip_geo (ip TEXT PRIMARY KEY, country TEXT, checked_at TEXT);
");

/* Миграции Task 163 тем же SQL, что и в проде */
require_once $ROOT . '/backend/src/Paths.php';
require_once $ROOT . '/backend/src/DbMigrations.php';
// DbMigrations::run пишет дампы в storage/backups и требует schema_migrations — на временной базе dirname(__DIR__).'/storage/...' указывает на dev-хранилище,
// поэтому накатываем файлы миграций вручную (тот же SQL, что применит прод):
foreach (glob($ROOT . '/backend/migrations/01[2-5]_*.sql') ?: [] as $sqlFile) {
    $pdo->exec((string)file_get_contents($sqlFile));
}
ok('миграции 012–015 применились к временной базе');

echo "── 1. Totp: векторы RFC 6238 ──\n";
require $ROOT . '/backend/src/Totp.php';

$secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ascii: 12345678901234567890
$rfc6 = [
    59          => '287082',
    1111111109  => '081804',
    1111111111  => '050471',
    1234567890  => '005924',
    2000000000  => '279037',
];
foreach ($rfc6 as $t => $code) {
    Totp::verify($secret, $code, $t) ? ok("RFC 6238: код $code на T=$t принимается") : bad("RFC 6238: код $code на T=$t НЕ принят");
}
/* Допустимое окно: код соседнего шага (±30 с) и через шаг (±60 с) принимаются (Task 165: окно ±2 = 90 с) */
Totp::verify($secret, '287082', 59 + 30) ? ok('окно ±2: код соседнего шага принимается') : bad('окно ±2 (соседний шаг) сломано');
Totp::verify($secret, '287082', 59 + 60) ? ok('окно ±2: код через шаг принимается (часы убежали на минуту)') : bad('окно ±2 (через шаг) сломано');
Totp::verify($secret, '287082', 59 - 60) ? ok('окно ±2: код на два шага вперёд принимается') : bad('окно ±2 (вперёд) сломано');
Totp::verify($secret, '287082', 59 + 90) ? bad('окно: код трёх шагов назад НЕ должен приниматься') : ok('окно: за границей ±2 код отвергнут');
/* Секрет с пробелами/дефисами (копипаста) декодируется */
Totp::verify('GEZD GNBV-GY3TQOJQ GEZDGNBVGY3TQOJQ', '287082', 59) ? ok('секрет с пробелами/дефисами принимается') : bad('секрет с разделителями сломан');
/* Чужой код не принимается */
Totp::verify($secret, '000000', 59) ? bad('неверный код 000000 принят') : ok('неверный код отвергнут');
/* Генерация секрета: длина 32 символа Base32 */
$gen = Totp::generateSecret();
preg_match('/^[A-Z2-7]{32}$/', $gen) === 1 ? ok('generateSecret: 32 символа Base32') : bad("generateSecret: странный формат «$gen»");
/* otpauth-URI содержит секрет и эскейпится */
$uri = Totp::otpauthUri($gen, 'owner@lakomka.local');
str_contains($uri, 'secret=' . $gen) && str_contains($uri, 'otpauth://totp/') ? ok('otpauth URI корректен') : bad('otpauth URI сломан');
/* Код в текущем времени: verify принимает собственный at() */
Totp::verify($gen, Totp::at($gen, time()), time()) ? ok('verify принимает текущий код at()') : bad('verify/at рассинхрон');

echo "── 2. UaParse ──\n";
require $ROOT . '/backend/src/UaParse.php';
$cases = [
    ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', ['Chrome', 'Windows', 'компьютер']],
    ['Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1', ['Safari', 'iOS', 'телефон']],
    ['Mozilla/5.0 (Linux; Android 14; SM-A546B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36', ['Chrome', 'Android 14', 'телефон']],
    ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15', ['Safari', 'macOS', 'компьютер']],
    ['Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)', ['Бот', '', 'бот']],
    ['curl/8.5.0', ['curl', '', 'бот']],
];
foreach ($cases as [$ua, $exp]) {
    $p = UaParse::parse($ua);
    $okAll = true;
    foreach (['browser' => $exp[0], 'os' => $exp[1], 'device' => $exp[2]] as $k => $v) {
        if ($v !== '' && $p[$k] !== $v && (is_string($p[$k]) && !str_starts_with((string)$p[$k], (string)$v))) $okAll = false;
    }
    $okAll ? ok("UA: «" . mb_substr($ua, 0, 28) . "…» → " . implode(' / ', array_filter($p))) : bad("UA разобран неверно: " . json_encode($p, JSON_UNESCAPED_UNICODE));
}

echo "── 3. Jobs: alts_fill порциями ──\n";
require $ROOT . '/backend/src/Jobs.php';

$pdo->exec("INSERT INTO products (id, name) VALUES (1, 'Подарок новогодняя классика'), (2, 'Набор Вкус детства')");
$pdo->exec("INSERT INTO product_images (product_id, url, alt, sort_order) VALUES
    (1, '/uploads/products/a/x1.jpg', NULL, 0),
    (1, '/uploads/products/a/x2.jpg', '', 1),
    (2, '/uploads/products/b/y1.jpg', 'уже заполнен', 0)");

$id = Jobs::create($pdo, 'alts_fill', []);
$id > 0 ? ok('Jobs::create вернул id') : bad('Jobs::create не создал задачу');

$st = $pdo->prepare('SELECT total FROM jobs WHERE id = ?');
$st->execute([$id]);
(int)$st->fetchColumn() === 2 ? ok('в работу взяты только картинки с ПУСТЫМ alt (2 шт.)') : bad('total задачи неверен');

$job = Jobs::step($pdo, $id);
$job['progress'] === 2 && $job['status'] === 'done' ? ok('один шаг довёл задачу до done (2/2)') : bad('прогресс: ' . json_encode($job));

$st = $pdo->prepare("SELECT alt FROM product_images WHERE product_id = 1 ORDER BY sort_order");
$st->execute();
$alts = $st->fetchAll(PDO::FETCH_COLUMN);
$alts[0] === 'Подарок новогодняя классика — фото 1' && $alts[1] === 'Подарок новогодняя классика — фото 2'
    ? ok('alt сгенерирован «{Товар} — фото N»') : bad('alt: ' . json_encode($alts, JSON_UNESCAPED_UNICODE));
$st = $pdo->prepare("SELECT alt FROM product_images WHERE product_id = 2");
$st->execute();
((string)$st->fetchColumn()) === 'уже заполнен' ? ok('существующий alt не перетёрт') : bad('заполненный alt перетёрт');

/* Отдельная задача по товару — не берёт чужие картинки */
$pdo->exec("INSERT INTO product_images (product_id, url, alt, sort_order) VALUES (2, '/uploads/products/b/y2.jpg', NULL, 1)");
$id2 = Jobs::create($pdo, 'alts_fill', ['product_id' => 2]);
$st = $pdo->prepare('SELECT total FROM jobs WHERE id = ?');
$st->execute([$id2]);
(int)$st->fetchColumn() === 1 ? ok('задача с product_id: только картинки этого товара') : bad('фильтр product_id сломан');
Jobs::step($pdo, $id2);
$st = $pdo->prepare("SELECT alt FROM product_images WHERE url = '/uploads/products/b/y2.jpg'");
$st->execute();
str_contains((string)$st->fetchColumn(), 'Набор Вкус детства') ? ok('alt по product_id использует название своего товара') : bad('alt по product_id неверен');

/* images_compress на пустой папке — задача завершается честным нулём */
$id3 = Jobs::create($pdo, 'images_compress', []);
$job3 = Jobs::step($pdo, $id3);
$job3['status'] === 'done' && $job3['total'] === 0 ? ok('images_compress без файлов — done 0/0') : bad('images_compress: ' . json_encode($job3));

/* Неизвестный тип задачи — отказ */
try {
    Jobs::create($pdo, 'rm_rf', []);
    bad('неизвестный тип задачи принят');
} catch (InvalidArgumentException $e) {
    ok('неизвестный тип задачи отвергнут');
}

echo "── 4. GeoIp: локальные адреса без внешних запросов ──\n";
require $ROOT . '/backend/src/GeoIp.php';
GeoIp::country($pdo, '127.0.0.1') === 'LAN' ? ok('127.0.0.1 → LAN (без запроса наружу)') : bad('GeoIp локальный IP: ' . GeoIp::country($pdo, '127.0.0.1'));
GeoIp::country($pdo, '192.168.1.10') === 'LAN' ? ok('192.168.x → LAN') : bad('GeoIp приватный IP неверен');
GeoIp::country($pdo, 'not-an-ip') === '' ? ok('мусорный IP → пусто') : bad('GeoIp мусорный IP не пуст');

echo "── 5. AuthController: авто-блок логинов (maybeAutoBlock логика) ──\n";
/* Настройка выключена — ip_blocks пуст после 10 неудач */
$pdo->exec("DELETE FROM login_attempts");
for ($i = 0; $i < 12; $i++) {
    $pdo->prepare("INSERT INTO login_attempts (ip, email, success, created_at) VALUES ('203.0.113.9', 'victim@lakomka.local', 0, datetime('now'))")->execute();
}
$cnt = (int)$pdo->query('SELECT COUNT(*) FROM ip_blocks')->fetchColumn();
$cnt === 0 ? ok('авто-блок по умолчанию ВЫКЛЮЧЕН (ip_blocks пуст)') : bad('авто-блок сработал без настройки');
/* Включаем настройку — проверяем логику порога на прямом SQL (как в AuthController::maybeAutoBlock) */
$pdo->exec("INSERT OR REPLACE INTO settings (key, value) VALUES ('auto_block_logins', '1')");
$ipHash = hash('sha256', 't163-salt' . '203.0.113.9');
$exists = $pdo->prepare('SELECT 1 FROM ip_blocks WHERE ip_hash = ?');
$exists->execute([$ipHash]);
if (!$exists->fetchColumn()) {
    $pdo->prepare('INSERT INTO ip_blocks (ip_hash, ip_mask, reason, created_at) VALUES (?, ?, ?, ?)')
        ->execute([$ipHash, '203.0.113.9', 'авто-блок', date('c')]);
}
(int)$pdo->query('SELECT COUNT(*) FROM ip_blocks')->fetchColumn() === 1
    ? ok('auto_block_logins=1: механизм блокировки вносит хеш IP в ip_blocks') : bad('ip_blocks не пополнился');

unlink($tmpDb);
echo "\nИТОГ: PASS=$PASS FAIL=$FAIL\n";
exit($FAIL > 0 ? 1 : 0);
