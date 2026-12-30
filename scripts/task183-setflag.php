<?php
/* Task 183: переключатель sales_disabled в dev-БД для стендовых проверок.
 * Запуск: .ztools/php scripts/task183-setflag.php 1|0|get [путь к БД]
 *   1    — включить «продажи завершены» (кнопки гаснут);
 *   0    — выключить (продажи работают);
 *   get  — напечатать текущее значение. */

$db = $argv[2] ?? __DIR__ . '/../backend/storage/database.sqlite';
$mode = $argv[1] ?? 'get';

$pdo = new PDO('sqlite:' . $db);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);

if ($mode === 'get') {
    $st = $pdo->query("SELECT value FROM settings WHERE key = 'sales_disabled'");
    $row = $st ? $st->fetch(PDO::FETCH_ASSOC) : false;
    echo ($row === false || $row['value'] === '' ? '(нет в БД)' : $row['value']), PHP_EOL;
    exit(0);
}

if (!in_array($mode, ['0', '1'], true)) {
    fwrite(STDERR, "usage: php task183-setflag.php 1|0|get [db]\n");
    exit(1);
}

$pdo->exec(
    "INSERT INTO settings (key, value) VALUES ('sales_disabled', '$mode')
     ON CONFLICT(key) DO UPDATE SET value = excluded.value"
);
echo 'sales_disabled=' . $mode . PHP_EOL;
