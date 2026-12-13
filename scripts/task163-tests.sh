#!/bin/bash
# Task 163: 24 улучшения админки (пункты 7,12,14,16,18,20,25,26,27,28,30(+vid),
# 31,32,33,34,35,36,39,41,44,45,46,50 из списка от 13.12.2026).
#
# Состав:
#  1. php -l, tsc, eslint (изменённые файлы; часть легаси-файлов падала
#     на react-hooks v6 и до Task 163 — они вне набора).
#  2. Маркеры фич в коде (бэкенд + админка + витрина).
#  3. Юнит без сервера: scripts/task163-unit.php — Totp (векторы RFC 6238),
#     UaParse, Jobs (alts_fill/images_compress), GeoIp LAN, авто-блок.
#  4. Живой dev-сервер :8011 — API-функционал:
#     TOTP-вход (setup/enable/428/верный код/disable), обогащённый журнал
#     входов (браузер/страна/vid), блокировка IP из журнала, баннеры
#     (CRUD + публичный список + период), черновики (публичная витрина vs
#     админ-фильтр), alt (автогенерация при attach + правка), Jobs через
#     API (создать→шаг→done), глобальный поиск, чек-лист, аномалии-алерты,
#     funnel/micro в summary, rate-limit монитор, бэкапы (список/404/рестор),
#     шаблоны писем (лог-драйвер пишет тему из настройки).
#  5. E2E интерфейса — отдельно: task163-e2e.sh (стенд :8100, после сборки).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── 1. Синтаксис, типы, линт ──"
PHP_FILES="backend/public/index.php backend/src/Totp.php backend/src/UaParse.php backend/src/GeoIp.php backend/src/Jobs.php backend/src/Mailer.php backend/src/VisitGuard.php backend/src/Controllers/AuthController.php backend/src/Controllers/AdminBannersController.php backend/src/Controllers/AdminMaintenanceController.php backend/src/Controllers/AdminDashboardController.php backend/src/Controllers/AdminAnalyticsController.php backend/src/Controllers/AdminImagesController.php backend/src/Controllers/AdminProductsController.php backend/src/Controllers/AdminSettingsController.php backend/src/Controllers/OrderController.php"
for f in $PHP_FILES; do
  "$PHP" -l "$f" > /dev/null 2>&1 && ok "php -l $(basename "$f")" || bad "php -l $(basename "$f")"
done
if ./node_modules/.bin/tsc --noEmit > /tmp/tsc163.log 2>&1; then
  ok "tsc --noEmit без ошибок"
else
  bad "tsc --noEmit: $(head -3 /tmp/tsc163.log)"
fi
# Линт только файлов Task 163 (часть легаси-файлов не проходила
# react-hooks v6 и до задачи — правки Task 163 их не касаются)
LINT_FILES="src/lib/visit-tracker.ts src/lib/banners.ts src/components/home/Banners.tsx src/components/pdf/PdfButtons.tsx src/components/layout/Footer.tsx src/components/admin/Feedback.tsx src/components/admin/ProductsTable.tsx src/components/admin/UserForm.tsx src/components/admin/useFormDraft.ts src/components/admin/SettingsTabs.tsx src/components/admin/MailTemplatesTab.tsx src/components/admin/MaintenanceTab.tsx src/components/admin/LoginAttemptsTab.tsx src/components/admin/AccountSecurity.tsx src/components/admin/BannersManager.tsx src/components/admin/GlobalSearch.tsx src/app/admin/layout.tsx src/app/admin/login/page.tsx src/app/admin/page.tsx src/app/admin/analytics/page.tsx src/app/admin/settings/page.tsx src/components/admin/SettingsForm.tsx src/components/admin/SiteUpdateTab.tsx src/app/admin/banners/page.tsx"
if ./node_modules/.bin/eslint $LINT_FILES > /tmp/eslint163.log 2>&1; then
  ok "eslint файлов Task 163 без замечаний"
else
  bad "eslint: $(head -4 /tmp/eslint163.log)"
fi

echo "── 2. Маркеры фич ──"
M(){
  grep -q "$2" "$1" && ok "$3" || bad "$3"
}
M backend/src/Totp.php "RFC 6238" "TOTP: класс с окном ±1 и hash_equals"
M backend/src/Controllers/AuthController.php "totp_required" "вход: 428 + totp_required после верного пароля"
M backend/src/Controllers/AuthController.php "VisitGuard::isBlocked" "вход: блок-лист IP проверяется до пароля"
M backend/src/Controllers/AuthController.php "lk_vid" "вход: кука постоянного посетителя пишется в журнал"
M backend/src/UaParse.php "Яндекс.Браузер" "UA-разбор: Яндекс.Браузер/Edge/Opera приоритетнее Chrome"
M backend/src/GeoIp.php "ip-api.com" "GeoIp: страна по IP с кешем ip_geo"
M backend/src/Controllers/AdminMaintenanceController.php "backupRestore" "обслуживание: восстановление из бэкапа с предохранительным дампом"
M backend/src/Controllers/AdminMaintenanceController.php "dbVacuum" "обслуживание: VACUUM"
M backend/src/Controllers/AdminMaintenanceController.php "ratelimitsClear" "обслуживание: сброс rate-limit"
M backend/src/Controllers/AdminMaintenanceController.php "jobStep" "обслуживание: шаг фоновых задач"
M backend/src/Controllers/AdminMaintenanceController.php "loginBlock" "журнал входов: блокировка IP"
M backend/src/Jobs.php "alts_fill" "задачи: alts_fill"
M backend/src/Jobs.php "GLOB_BRACE в некоторых сборках" "задачи: обход GLOB_BRACE (статический PHP)"
M backend/src/Controllers/AdminDashboardController.php "spike" "алерты: аномалии трафика (всплеск/боты/rate-limit)"
M backend/src/Controllers/AdminDashboardController.php "checklist" "дашборд: чек-лист здоровья"
M backend/src/Controllers/AdminAnalyticsController.php "microConversions" "аналитика: микро-конверсии (контакты/PDF)"
M backend/src/Controllers/AdminAnalyticsController.php "admin_logins" "карточка посетителя: бейдж входов в админку (vid)"
M backend/src/VisitGuard.php "contact_click" "трекер-белый список: contact_click и pdf_open"
M backend/src/Mailer.php "mail_tpl_order_admin_subject" "письма: шаблоны из настроек с {{order_number}}/{{sum}}"
M backend/src/Controllers/OrderController.php "visitor_vid" "заказ: visitor_vid для воронки"
M backend/src/Controllers/AdminProductsController.php "filter === 'drafts'" "товары: фильтр черновиков (+no_photo/no_price)"
M backend/src/Controllers/AdminImagesController.php "autoAlt" "медиа: автогенерация alt при загрузке"
M backend/src/Controllers/AdminBannersController.php "publicShow" "баннеры: публичный список активных «сейчас»"
M backend/migrations/012_login_security.sql "totp_secret" "миграция 012: users.totp + login_attempts браузер/страна/vid"
M backend/migrations/013_banners.sql "CREATE TABLE IF NOT EXISTS banners" "миграция 013: баннеры"
M backend/migrations/014_jobs.sql "CREATE TABLE IF NOT EXISTS jobs" "миграция 014: задачи"
M backend/migrations/015_orders_vid.sql "visitor_vid" "миграция 015: orders.visitor_vid"
M backend/public/index.php "'/api/banners'" "роутер: /api/banners под щитом public-read"
M backend/public/index.php "auth/totp/setup" "роутер: TOTP-эндпоинты"
M backend/public/index.php "admin/backups/restore" "роутер: восстановление бэкапа"
M src/lib/visit-tracker.ts "trackContactClick" "витрина: трекер кликов по контактам (троттлинг 1/мин)"
M src/lib/visit-tracker.ts "trackPdfOpen" "витрина: трекер открытия PDF"
M src/components/home/ContactDrawer.tsx "trackContactClick(c.kind)" "шторка контактов: клики считаются"
M src/components/layout/Footer.tsx "trackContactClick" "футер: клики по телефонам считаются"
M src/components/pdf/PdfButtons.tsx "trackPdfOpen" "PDF-кнопки: открытия считаются"
M src/components/home/Banners.tsx "home-banners" "витрина: блок баннеров с живым обновлением"
M src/components/admin/Feedback.tsx "imageUrl" "подтверждения: фото удаляемого в диалоге"
M src/components/admin/ProductsTable.tsx "value=\"drafts\"" "товары: фильтр «Черновики» в UI"
M src/components/admin/ProductsTable.tsx "imageUrl: typeof p.thumb" "удаление навсегда: с названием и фото"
M src/components/admin/MediaGallery.tsx "minSizeKb" "медиагалерея: фильтры размер/дата/сортировка"
M src/components/admin/MediaUploader.tsx "alt-btn-" "медиатовара: кнопка правки alt (жёлтая если пусто)"
M src/components/admin/MaintenanceTab.tsx "backups-table" "обслуживание: список бэкапов"
M src/components/admin/MaintenanceTab.tsx "restoreConfirm" "восстановление: подтверждение словом ВОССТАНОВИТЬ"
M src/components/admin/RateLimitsPanel.tsx "rl-clear" "rate-limit: кнопка сброса (Безопасность, Task 164)"
M src/components/admin/MaintenanceTab.tsx "job-run-" "задачи: запуск из UI с прогрессом"
M src/components/admin/MailTemplatesTab.tsx "mail_tpl_status_confirmed_body" "письма: редактор шаблонов"
M src/components/admin/LoginAttemptsTab.tsx "country" "журнал входов: браузер/ОС/страна/vid колонки"
M src/components/admin/AccountSecurity.tsx "totp-start" "2FA: самообслуживание на «Обзоре»"
M src/app/admin/login/page.tsx "login-totp" "вход: поле кода двухфакторки"
M src/components/admin/GlobalSearch.tsx "admin/search" "глобальный поиск в шапке (Ctrl+K)"
M src/app/admin/page.tsx "data-testid=\"checklist\"" "дашборд: чек-лист + плитка аномалий + 2FA-карточка"
M src/app/admin/analytics/page.tsx "analytics-funnel" "аналитика: воронка + микро-конверсии + Метрика-виджет"
M src/app/admin/analytics/page.tsx "analytics-metrica" "аналитика: iframe Метрики для сверки"
M src/components/admin/SiteUpdateTab.tsx "reinstall-current" "обновления: переустановка текущей сборки"
M src/components/admin/SettingsForm.tsx "metrica_embed_url" "настройки: ссылка «встроить виджет» Метрики"
M src/app/admin/banners/page.tsx "BannersManager" "админка: раздел «Баннеры»"
M src/app/admin/layout.tsx "/admin/banners" "навигация: «Баннеры» с ролями"

echo "── 3. Юнит без сервера ──"
if "$PHP" scripts/task163-unit.php; then ok "task163-unit.php (Totp/UaParse/Jobs/GeoIp/авто-блок)"; else bad "task163-unit.php упал"; fi

echo "── 4. Живой dev-сервер :8011 — API Task 163 ──"
PORT=8011
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.5
( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:$PORT -t public >/tmp/t163-devsrv.log 2>&1 & )
UP=0
for i in $(seq 1 30); do curl -s "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q ok && { UP=1; break; }; sleep 0.3; done
[ "$UP" = 1 ] && ok "dev-сервер :$PORT поднялся (миграции 012–015 применены)" || { echo "  FAIL dev-сервер не поднялся: $(tail -3 /tmp/t163-devsrv.log)"; pkill -f "127.0.0.1:$PORT"; exit 1; }

# Подготовка: чистим следы + создаём тест-пользователя и данные
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
require $argv[1]."/backend/src/VisitGuard.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->exec("DELETE FROM banners WHERE title LIKE \"t163%\"");
$pdo->exec("DELETE FROM product_images WHERE url LIKE \"%t163-%\"");
$pdo->exec("DELETE FROM bundle_items WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163%\")");
$pdo->exec("DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163%\")");
$pdo->exec("DELETE FROM products WHERE name LIKE \"t163%\"");
$pdo->exec("DELETE FROM orders WHERE order_number LIKE \"%t163%\" OR customer_email LIKE \"%t163%\"");
$pdo->exec("DELETE FROM jobs");
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t163%\"");
$pdo->exec("DELETE FROM users WHERE email LIKE \"t163%\"");
$pdo->exec("DELETE FROM visit_sessions WHERE sid LIKE \"t163%\"");
$pdo->exec("DELETE FROM visit_events WHERE session_id IN (SELECT id FROM visit_sessions WHERE sid LIKE \"t163%\")");
$pdo->exec("DELETE FROM visit_sessions WHERE sid LIKE \"t163%\"");
$pdo->prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)")
    ->execute(["t163@lakomka.local", password_hash("T163-Admin-2026!", PASSWORD_DEFAULT), "Тест 163", "super_admin"]);
$pdo->prepare("INSERT INTO products (name, slug, type, price_kopecks, stock_qty, is_published, show_in_catalog) VALUES (?, ?, ?, ?, ?, ?, ?)")
    ->execute(["t163 Публичный подарок", "t163-public", "simple", 150000, 10, 1, 1]);
$pdo->prepare("INSERT INTO products (name, slug, type, price_kopecks, stock_qty, is_published, show_in_catalog) VALUES (?, ?, ?, ?, ?, ?, ?)")
    ->execute(["t163 Черновик на Новый год", "t163-draft", "simple", 0, 0, 0, 0]);
$pdo->prepare("INSERT INTO products (name, slug, type, price_kopecks, stock_qty, is_published, show_in_catalog) VALUES (?, ?, ?, ?, ?, ?, ?)")
    ->execute(["t163 Без цены (чек-лист)", "t163-noprice", "simple", 0, 5, 1, 1]);
$pdo->exec("INSERT INTO product_images (product_id, url, alt, sort_order) SELECT id, \"/uploads/media/t163-attach.jpg\", NULL, 0 FROM products WHERE slug = \"t163-public\"");
echo "seeded\n";
' "$ROOT" > /dev/null && ok "seed: пользователь/товары/картинки" || bad "seed упал"

TOKEN=$(curl -s -X POST -H "Content-Type: application/json" \
  -d '{"email":"t163@lakomka.local","password":"T163-Admin-2026!"}' \
  "http://127.0.0.1:$PORT/api/auth/login" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["token"] ?? "";')
[ -n "$TOKEN" ] && ok "логин тест-пользователя (Bearer)" || bad "логин не удался"
AUTH="Authorization: Bearer $TOKEN"

json(){ "$PHP" -r '$j=json_decode(stream_get_contents(STDIN),true); $p=explode(".", $argv[1]); $v=$j; foreach($p as $k){ if($k==="*"){$v=array_column(is_array($v)?$v:[],isset($p[1])&&$p[1]===$k?$p[1]:null);} elseif(is_numeric($k)){$v=$v[(int)$k]??null;}elseif(is_array($v)){$v=$v[$k]??null;}else{$v=null;} if($v===null&&isset($j)){} } echo $v===null?"":(is_scalar($v)?$v:json_encode($v,JSON_UNESCAPED_UNICODE));' "$1"; }

echo "── 4.1 TOTP: setup → enable → вход с кодом → disable ──"
TOTP_JSON=$(curl -s -X POST -H "$AUTH" "http://127.0.0.1:$PORT/api/auth/totp/setup")
SECRET=$(echo "$TOTP_JSON" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["secret"] ?? "";')
[ -n "$SECRET" ] && ok "totp/setup выдал секрет" || bad "totp/setup: $TOTP_JSON"
echo "$TOTP_JSON" | grep -q "otpauth://totp/" && ok "otpauth URI в ответе" || bad "otpauth URI отсутствует"
CODE_BAD=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"code":"000000"}' "http://127.0.0.1:$PORT/api/auth/totp/enable")
[ "$CODE_BAD" = "422" ] && ok "enable с неверным кодом → 422" || bad "enable неверный код: $CODE_BAD"
CODE_OK=$("$PHP" -r "require '$ROOT/backend/src/Totp.php'; echo Totp::at('$SECRET', time());")
CODE_EN=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"code\":\"$CODE_OK\"}" "http://127.0.0.1:$PORT/api/auth/totp/enable")
[ "$CODE_EN" = "200" ] && ok "enable с верным кодом → 200" || bad "enable верный код: $CODE_EN"
CODE_428=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d '{"email":"t163@lakomka.local","password":"T163-Admin-2026!"}' \
  "http://127.0.0.1:$PORT/api/auth/login")
[ "$CODE_428" = "428" ] && ok "вход без кода при включённой 2FA → 428 totp_required" || bad "вход без кода: $CODE_428"
CODE_401=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d '{"email":"t163@lakomka.local","password":"T163-Admin-2026!","totp":"111111"}' \
  "http://127.0.0.1:$PORT/api/auth/login")
[ "$CODE_401" = "401" ] && ok "вход с чужим кодом → 401" || bad "вход чужой код: $CODE_401"
CODE_2FA=$("$PHP" -r "require '$ROOT/backend/src/Totp.php'; echo Totp::at('$SECRET', time());")
LOGIN2=$(curl -s -X POST -H "Content-Type: application/json" \
  -H "Cookie: lk_vid=t163vidcookie12" \
  -d "{\"email\":\"t163@lakomka.local\",\"password\":\"T163-Admin-2026!\",\"totp\":\"$CODE_2FA\"}" \
  "http://127.0.0.1:$PORT/api/auth/login")
echo "$LOGIN2" | grep -q '"token"' && ok "вход с верным кодом → токен (кука lk_vid отправлена)" || bad "вход с кодом: $LOGIN2"
DISABLED=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"password\":\"T163-Admin-2026!\",\"code\":\"$CODE_2FA\"}" "http://127.0.0.1:$PORT/api/auth/totp/disable")
[ "$DISABLED" = "200" ] && ok "disable (пароль+код) → 200" || bad "disable: $DISABLED"
STATUS_OFF=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/auth/totp/status" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["enabled"] ?? "x";')
[ "$STATUS_OFF" = "" ] && ok "статус после disable: выключена" || bad "статус после disable: $STATUS_OFF"

echo "── 4.2 Обогащённый журнал входов (браузер/страна/vid) ──"
sleep 0.3
LA=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/logins?limit=5")
echo "$LA" | grep -q '"browser"' && ok "логины отдают browser" || bad "browser в логинах нет"
echo "$LA" | grep -q '"vid"' && ok "логины отдают vid" || bad "vid в логинах нет"
echo "$LA" | grep -q 't163vidcookie12' && ok "кука lk_vid входившего записана" || bad "lk_vid не записан"
echo "$LA" | grep -q '"country"' && ok "логины отдают country" || bad "country в логинах нет"

echo "── 4.3 Блокировка IP из журнала (п.27) ──"
BLOCK=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"ip":"198.51.100.7","reason":"t163 тест"}' "http://127.0.0.1:$PORT/api/admin/logins/block")
[ "$BLOCK" = "200" ] && ok "login/block → 200" || bad "login/block: $BLOCK"
BLIST=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/analytics/blocks")
echo "$BLIST" | grep -q 't163 тест' && ok "IP в блок-листе аналитики" || bad "IP не в блок-листе"
# Заблокированный IP не входит в админку (IP подделываем заголовком X-Real-IP —
# AuthController::clientIp доверяет ему за прокси, как в проде)
B_LOGIN=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -H "X-Real-IP: 198.51.100.7" \
  -d '{"email":"t163@lakomka.local","password":"T163-Admin-2026!"}' \
  "http://127.0.0.1:$PORT/api/auth/login")
[ "$B_LOGIN" = "403" ] && ok "вход с заблокированного IP → 403" || bad "вход заблокированного IP: $B_LOGIN"
UNBLOCK=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"ip":"198.51.100.7"}' "http://127.0.0.1:$PORT/api/admin/logins/unblock")
[ "$UNBLOCK" = "200" ] && ok "login/unblock → 200" || bad "login/unblock: $UNBLOCK"

echo "── 4.4 Баннеры: CRUD + публичный список + период ──"
BN=$(curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"title":"t163 Баннер акции","image_url":"/uploads/media/t163-banner.jpg","link_url":"/catalog","place":"home_top"}' \
  "http://127.0.0.1:$PORT/api/admin/banners")
BID=$(echo "$BN" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["id"] ?? "";')
[ -n "$BID" ] && ok "баннер создан (id=$BID)" || bad "баннер не создан: $BN"
PUB=$(curl -s "http://127.0.0.1:$PORT/api/banners?place=home_top")
echo "$PUB" | grep -q "t163 Баннер акции" && ok "публичный /api/banners отдаёт активный" || bad "публичный список: $PUB"
FUT=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"title\":\"t163 Баннер будущего\",\"image_url\":\"/uploads/media/t163-b2.jpg\",\"starts_at\":\"2030-01-01\"}" \
  "http://127.0.0.1:$PORT/api/admin/banners")
[ "$FUT" = "201" ] && ok "баннер с датой из будущего создан" || bad "баннер будущий: $FUT"
PUB2=$(curl -s "http://127.0.0.1:$PORT/api/banners?place=home_top")
echo "$PUB2" | grep -q "Баннер будущего" && bad "баннер из будущего показывается на витрине" || ok "баннер с starts_at=2030 НЕ показывается"
OFF=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"active":0}' "http://127.0.0.1:$PORT/api/admin/banners/$BID")
[ "$OFF" = "200" ] && ok "баннер выключен" || bad "выключение баннера: $OFF"
PUB3=$(curl -s "http://127.0.0.1:$PORT/api/banners?place=home_top")
echo "$PUB3" | grep -q "t163 Баннер акции" && bad "выключенный баннер на витрине" || ok "выключенный баннер скрыт"
# Валидация: картинка вне /uploads отклоняется
BADIMG=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"title":"x","image_url":"https://evil.example/x.jpg"}' "http://127.0.0.1:$PORT/api/admin/banners")
[ "$BADIMG" = "422" ] && ok "image_url вне /uploads → 422" || bad "внешний image_url: $BADIMG"

echo "── 4.5 Черновики: витрина против админ-фильтра ──"
DRAFT_ID=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (int)$pdo->query("SELECT id FROM products WHERE slug = \"t163-draft\"")->fetchColumn();
' "$ROOT")
CAT=$(curl -s "http://127.0.0.1:$PORT/api/products")
echo "$CAT" | grep -q "t163 Черновик" && bad "черновик виден на витрине" || ok "черновик (is_published=0) скрыт с витрины"
echo "$CAT" | grep -q "t163 Публичный" && ok "опубликованный товар на витрине" || bad "публичный товар пропал"
DRAFTS=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/products?page=1&per_page=50&filter=drafts")
echo "$DRAFTS" | grep -q "t163 Черновик" && ok "админ-фильтр drafts видит черновик" || bad "фильтр drafts пуст"
echo "$DRAFTS" | grep -q "t163 Публичный" && bad "фильтр drafts тянет опубликованные" || ok "фильтр drafts не включает опубликованные"
NOPR=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/products?page=1&per_page=50&filter=no_price")
echo "$NOPR" | grep -q "t163 Без цены" && ok "фильтр no_price находит опубликованный товар без цены" || bad "no_price пуст"

echo "── 4.6 alt: правка + автотекст ──"
IMG_ID=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (int)$pdo->query("SELECT id FROM product_images WHERE url = \"/uploads/media/t163-attach.jpg\"")->fetchColumn();
' "$ROOT")
PUB_ID=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (int)$pdo->query("SELECT id FROM products WHERE slug = \"t163-public\"")->fetchColumn();
' "$ROOT")
ALT1=$(curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"alt":"Ручная правка описания"}' "http://127.0.0.1:$PORT/api/admin/products/$PUB_ID/media/$IMG_ID/alt")
echo "$ALT1" | grep -q "Ручная правка" && ok "POST media/{id}/alt сохраняет текст" || bad "правка alt: $ALT1"
ALT2=$(curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"alt":""}' "http://127.0.0.1:$PORT/api/admin/products/$PUB_ID/media/$IMG_ID/alt")
echo "$ALT2" | grep -q "фото" && ok "пустой alt → сервер вернул автотекст" || bad "автотекст alt: $ALT2"

echo "── 4.7 Jobs через API: создать → шаг → done ──"
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->prepare("UPDATE product_images SET alt = NULL WHERE url = \"/uploads/media/t163-attach.jpg\"")->execute();
echo "cleared\n";
' "$ROOT" > /dev/null
JOB=$(curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"type":"alts_fill"}' "http://127.0.0.1:$PORT/api/admin/jobs")
JID=$(echo "$JOB" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["id"] ?? "";')
[ -n "$JID" ] && ok "задача alts_fill создана через API (id=$JID)" || bad "задача не создана: $JOB"
STEP=$(curl -s -X POST -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/jobs/$JID/step")
echo "$STEP" | grep -q '"done"' && ok "шаг довёл задачу до done" || bad "шаг: $STEP"
ALT3=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (string)$pdo->query("SELECT alt FROM product_images WHERE url = \"/uploads/media/t163-attach.jpg\"")->fetchColumn();
' "$ROOT")
[ -n "$ALT3" ] && ok "задача заполнила alt: «$ALT3»" || bad "alt после задачи пуст"
BADJOB=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"type":"hack"}' "http://127.0.0.1:$PORT/api/admin/jobs")
[ "$BADJOB" = "422" ] && ok "неизвестный тип задачи → 422" || bad "чужой тип: $BADJOB"

echo "── 4.8 Глобальный поиск (п.41) ──"
SR=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/search?q=%D0%A7%D0%B5%D1%80%D0%BD%D0%BE%D0%B2%D0%B8%D0%BA")
echo "$SR" | grep -q "t163 Черновик" && ok "поиск по названию находит товар" || bad "поиск товара: $SR"
echo "$SR" | grep -q '"categories"' && ok "поиск возвращает категории-секцию" || bad "категорий в поиске нет"
SR2=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/search?q=t163%40lakomka")
echo "$SR2" | grep -q '"users"' && ok "поиск по email находит пользователя (super_admin видит юзеров)" || bad "пользователь в поиске: $SR2"
SR_SHORT=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/search?q=a")
echo "$SR_SHORT" | grep -q '"products":\[\]' && ok "запрос короче 2 символов → пустой ответ" || bad "короткий запрос: $SR_SHORT"

echo "── 4.9 Чек-лист + аномалии-алерты (п.20/46) ──"
CL=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/dashboard/checklist")
echo "$CL" | grep -q '"items"' && ok "чек-лист отвечает" || bad "чек-лист: $CL"
echo "$CL" | grep -q 'черновиков' && ok "чек-лист видит черновик" || bad "черновики в чек-листе нет"
AL=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/dashboard/alerts")
echo "$AL" | grep -q '"traffic"' && ok "алерты отдают блок traffic" || bad "traffic в алертах нет"
echo "$AL" | grep -q '"bot_share"' && ok "traffic содержит bot_share" || bad "bot_share нет"

echo "── 4.10 Воронка и микро-конверсии (п.16/18) ──"
# контакт-клик и PDF-открытие от «витрины» (человек: Chrome UA, Accept-Language, ручной ввод)
S163="t163session-$(date +%s)"
HUA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
HAL="Accept-Language: ru-RU,ru;q=0.9"
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" \
  -H "Cookie: lk_vid=t163vidfunnel" \
  -d "{\"sid\":\"$S163\",\"screen\":\"1280x800\",\"ref\":\"\",\"land\":\"/\",\"env\":{\"wd\":0,\"chrome\":1,\"plugins\":5,\"langs\":4,\"tz\":\"Asia/Vladivostok\",\"touch\":0},\"sig\":{\"mm\":120,\"ts\":0,\"kd\":40},\"events\":[{\"t\":\"pageview\",\"path\":\"/\"},{\"t\":\"gift_view\",\"path\":\"/product/t163-public\",\"gs\":\"t163-public\",\"gn\":\"Публичный\"},{\"t\":\"cart_add\",\"path\":\"/product/t163-public\",\"gs\":\"t163-public\"},{\"t\":\"contact_click\",\"path\":\"/\",\"m\":{\"kind\":\"phone\"}},{\"t\":\"pdf_open\",\"path\":\"/\",\"m\":{\"alias\":\"catalog_1\",\"title\":\"Каталог №1\"}}]}" \
  "http://127.0.0.1:$PORT/api/analytics/collect" > /dev/null
sleep 0.3
SUM=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/analytics/summary?days=7")
echo "$SUM" | grep -q '"funnel"' && ok "summary отдаёт funnel" || bad "funnel в summary нет"
echo "$SUM" | grep -q '"micro"' && ok "summary отдаёт micro" || bad "micro в summary нет"
echo "$SUM" | grep -q '"contact_clicks"' && ok "period считает contact_clicks" || bad "contact_clicks нет"
FN=$(echo "$SUM" | "$PHP" -r '$d=json_decode(stream_get_contents(STDIN),true)["data"]["funnel"]; echo ($d["gift_views"]>=1?"v":"").($d["cart_adds"]>=1?"c":"").($d["sessions"]>=1?"s":"");')
echo "$FN" | grep -q "v" && echo "$FN" | grep -q "c" && ok "воронка видит gift_view и cart_add сессии" || bad "воронка: gift/cart = $FN"
MC=$(echo "$SUM" | "$PHP" -r '$d=json_decode(stream_get_contents(STDIN),true)["data"]["micro"]; echo json_encode($d,JSON_UNESCAPED_UNICODE);')
echo "$MC" | grep -q '"phone"' && ok "микро-конверсия phone зафиксирована" || bad "phone в micro: $MC"
echo "$MC" | grep -q 'catalog_1' && ok "микро-конверсия pdf_open зафиксирована" || bad "pdf в micro: $MC"

echo "── 4.11 Заказ с кукой visitor_vid (п.16) ──"
PUB_ID=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
echo (int)Database::get()->query("SELECT id FROM products WHERE slug = \"t163-public\"")->fetchColumn();
' "$ROOT")
ORD=$(curl -s -o /tmp/t163-order.json -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -H "Cookie: lk_vid=t163vidorder01" \
  -d '{"customer_name":"Тест Воронки","customer_phone":"+79000000001","customer_email":"t163-order@example.local","delivery_method":"pickup","items":[{"product_id":'"$PUB_ID"',"qty":1}]}' \
  "http://127.0.0.1:$PORT/api/orders")
[ "$ORD" = "201" ] && ok "публичный заказ создан" || bad "заказ: $ORD $(cat /tmp/t163-order.json)"
echo "── 4.12 Шаблоны писем: тема из настройки (п.36) ──"
TPL=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"mail_tpl_order_admin_subject":"Заказик {{order_number}} на {{sum}} — t163"}' \
  "http://127.0.0.1:$PORT/api/admin/settings")
[ "$TPL" = "200" ] && ok "настройка mail_tpl сохранена" || bad "mail_tpl: $TPL"
: > "$ROOT/backend/storage/mail.log"
ORD2=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -H "Cookie: lk_vid=t163vidorder01" \
  -d '{"customer_name":"Тест Шаблона","customer_phone":"+79000000002","delivery_method":"pickup","items":[{"product_id":'"$PUB_ID"',"qty":1}]}' \
  "http://127.0.0.1:$PORT/api/orders")
[ "$ORD2" = "201" ] && ok "второй заказ создан (лог-драйвер)" || bad "второй заказ: $ORD2"
sleep 0.5
grep -q "Заказик .* на .* — t163" "$ROOT/backend/storage/mail.log" && ok "тема письма собрана из шаблона с подстановками" || { bad "тема из шаблона не найдена"; grep "SUBJECT" "$ROOT/backend/storage/mail.log" | tail -2; }
INVALID_TPL=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"metrica_embed_url":"https://evil.example/x"}' "http://127.0.0.1:$PORT/api/admin/settings")
[ "$INVALID_TPL" = "422" ] && ok "metrica_embed_url вне metrica.yandex.ru → 422" || bad "чужой iframe: $INVALID_TPL"

echo "── 4.13 Rate-limit монитор + бэкапы (п.31/32/34) ──"
RL=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/ratelimits")
echo "$RL" | grep -q '"total_active"' && ok "ratelimits отвечает (total_active)" || bad "ratelimits: $RL"
RLC=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/ratelimits/clear")
[ "$RLC" = "200" ] && ok "ratelimits/clear → 200" || bad "ratelimits/clear: $RLC"
BK=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/backups")
echo "$BK" | grep -q '"items"' && ok "список бэкапов отвечает" || bad "backups: $BK"
BK404=$(curl -s -o /dev/null -w "%{http_code}" -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/backups/no-such-file.sqlite")
[ "$BK404" = "404" ] && ok "скачивание несуществующего снимка → 404" || bad "backups 404: $BK404"
RST=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{"name":"whatever.sqlite","confirm":"НЕТ"}' "http://127.0.0.1:$PORT/api/admin/backups/restore")
[ "$RST" = "422" ] && ok "restore без слова ВОССТАНОВИТЬ → 422" || bad "restore confirm: $RST"
DBS=$(curl -s -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/db/stats")
echo "$DBS" | grep -q '"freelist_pages"' && ok "db/stats отдаёт размеры и таблицы" || bad "db/stats: $DBS"
INT=$(curl -s -X POST -H "$AUTH" "http://127.0.0.1:$PORT/api/admin/db/integrity")
echo "$INT" | grep -q '"ok":true' && ok "integrity_check → ok" || bad "integrity: $INT"

echo "── 4.14 Прибирка за тестом ──"
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM banners WHERE title LIKE \"t163%\"");
$pdo->exec("DELETE FROM product_images WHERE url LIKE \"%t163-%\"");
$pdo->exec("DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163%\")");
$pdo->exec("DELETE FROM bundle_items WHERE product_id IN (SELECT id FROM products WHERE name LIKE \"t163%\")");
$pdo->exec("DELETE FROM products WHERE name LIKE \"t163%\"");
$pdo->exec("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE customer_email LIKE \"%t163%\" OR customer_email IS NULL AND order_number LIKE \"%\"||date(\"Ymd\")||\"%\" AND id IN (SELECT id FROM orders WHERE visitor_vid LIKE \"t163%\"))");
$pdo->exec("DELETE FROM order_status_history WHERE order_id IN (SELECT id FROM orders WHERE visitor_vid LIKE \"t163%\")");
$pdo->exec("DELETE FROM orders WHERE visitor_vid LIKE \"t163%\"");
$pdo->exec("DELETE FROM jobs");
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t163%\"");
$pdo->exec("DELETE FROM users WHERE email LIKE \"t163%\"");
$pdo->exec("DELETE FROM visit_events WHERE session_id IN (SELECT id FROM visit_sessions WHERE sid LIKE \"t163%\" OR vid LIKE \"t163%\")");
$pdo->exec("DELETE FROM visit_sessions WHERE sid LIKE \"t163%\" OR vid LIKE \"t163%\"");
$pdo->exec("DELETE FROM visitors WHERE vid LIKE \"t163%\"");
$pdo->exec("DELETE FROM ip_blocks WHERE reason LIKE \"%t163%\"");
$pdo->exec("DELETE FROM settings WHERE key LIKE \"mail_tpl_%\"");
echo "cleaned\n";
' "$ROOT" > /dev/null && ok "dev-БД чиста от t163-*" || bad "прибирка упала"

pkill -f "127.0.0.1:$PORT" 2>/dev/null

echo ""
echo "ИТОГ: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = 0 ] && exit 0 || exit 1
