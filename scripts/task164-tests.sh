#!/bin/bash
# Task 164: «Безопасность» — единая вкладка в Настройках.
#
# Состав:
#  1. php -l, tsc, eslint (изменённые файлы).
#  2. Маркеры фич в коде: вкладка tab-security, суб-вкладки, сброс 2FA,
#     totp_enabled в списке пользователей, переносы (журнал входов больше
#     не на «Пользователях», rate-limit больше не в «Обслуживании»).
#  3. Юнит: scripts/task163-unit.php (Totp RFC 6238 и др. — без изменений,
#     но регресс должен оставаться зелёным).
#  4. Живой dev-сервер :8012 — API:
#     users list с totp_enabled; сброс 2FA супер-админом (was_enabled,
#     вход без кода после сброса); запрет сброса editor'у и анониму;
#     авто-блок настройка через /admin/settings; rate-limits монитор и
#     сброс; журнал входов с обогащением; admin_log содержит auth.totp_reset.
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
PHP_FILES="backend/public/index.php backend/src/Totp.php backend/src/Controllers/AuthController.php backend/src/Controllers/AdminUsersController.php backend/src/Controllers/AdminMaintenanceController.php"
for f in $PHP_FILES; do
  "$PHP" -l "$ROOT/$f" > /dev/null 2>&1 && ok "php -l $(basename "$f")" || bad "php -l $(basename "$f")"
done
if ./node_modules/.bin/tsc --noEmit > /tmp/tsc164.log 2>&1; then
  ok "tsc --noEmit без ошибок"
else
  bad "tsc --noEmit: $(head -3 /tmp/tsc164.log)"
fi
LINT_FILES="src/components/admin/SecurityAdminTab.tsx src/components/admin/RateLimitsPanel.tsx \
src/components/admin/SettingsTabs.tsx src/components/admin/MaintenanceTab.tsx \
src/components/admin/AdminLogTab.tsx src/components/admin/AccountSecurity.tsx \
src/app/admin/users/page.tsx"
if ./node_modules/.bin/eslint $LINT_FILES > /tmp/eslint164.log 2>&1; then
  ok "eslint файлов Task 164 без замечаний"
else
  bad "eslint: $(head -4 /tmp/eslint164.log)"
fi

echo "── 2. Маркеры фич ──"
M(){
  grep -q "$2" "$1" && ok "$3" || bad "$3"
}
M backend/public/index.php "security/totp/reset" "роут POST /api/admin/security/totp/reset"
M backend/src/Controllers/AuthController.php "totpAdminReset" "AuthController: сброс 2FA супер-админом"
M backend/src/Controllers/AuthController.php "requireSuperAdmin" "сброс 2FA: только super_admin"
M backend/src/Controllers/AuthController.php "auth.totp_reset" "сброс 2FA: запись в журнал действий"
M backend/src/Controllers/AdminUsersController.php "totp_enabled" "список пользователей: поле totp_enabled"
M src/components/admin/SettingsTabs.tsx "tab-security" "Настройки: вкладка «Безопасность»"
M src/components/admin/SettingsTabs.tsx "SecurityAdminTab" "Настройки: SecurityAdminTab подключён"
M src/components/admin/SettingsTabs.tsx 't === "log"' "легаси-ссылки ?tab=log открывают Безопасность"
M src/components/admin/SecurityAdminTab.tsx "sec-sub-2fa" "Безопасность: суб-вкладка 2ФА"
M src/components/admin/SecurityAdminTab.tsx "sec-sub-logins" "Безопасность: суб-вкладка Входы"
M src/components/admin/SecurityAdminTab.tsx "sec-sub-log" "Безопасность: суб-вкладка Журнал действий"
M src/components/admin/SecurityAdminTab.tsx "sec-sub-shield" "Безопасность: суб-вкладка Щит"
M src/components/admin/SecurityAdminTab.tsx "totp-users-table" "Безопасность: таблица 2FA пользователей"
M src/components/admin/SecurityAdminTab.tsx "totp-reset" "Безопасность: кнопка сброса 2FA"
M src/components/admin/SecurityAdminTab.tsx "AccountSecurity" "Безопасность: карточка самообслуживания 2FA"
M src/components/admin/SecurityAdminTab.tsx "LoginAttemptsTab" "Безопасность: журнал входов встроен"
M src/components/admin/SecurityAdminTab.tsx "AdminLogTab" "Безопасность: журнал действий встроен"
M src/components/admin/SecurityAdminTab.tsx "RateLimitsPanel" "Безопасность: щит встроен"
M src/components/admin/RateLimitsPanel.tsx "rl-clear" "щит: сброс rate-limit"
M src/components/admin/RateLimitsPanel.tsx "auto-block-row" "щит: авто-блок перебора паролей"
M src/components/admin/AdminLogTab.tsx "auth.totp_reset" "журнал действий: метка сброса 2FA"
M src/components/admin/AdminLogTab.tsx "auth.login" "журнал действий: метка входа в админку"
# Переносы: старые места больше не содержатmoved функционал
grep -q "rl-clear" "$ROOT/src/components/admin/MaintenanceTab.tsx" && bad "Обслуживание: rate-limit не убран" || ok "Обслуживание: rate-limit переехал в Безопасность"
grep -q "auto-block-row" "$ROOT/src/components/admin/MaintenanceTab.tsx" && bad "Обслуживание: авто-блок не убран" || ok "Обслуживание: авто-блок переехал в Безопасность"
grep -q "LoginAttemptsTab" "$ROOT/src/app/admin/users/page.tsx" && bad "Пользователи: журнал входов не убран" || ok "Пользователи: журнал входов переехал в Безопасность"
grep -q 'setTab("log")' "$ROOT/src/components/admin/SettingsTabs.tsx" && bad "Настройки: старая вкладка «Журнал» осталась" || ok "Настройки: отдельной вкладки «Журнал» больше нет"

echo "── 3. Юнит без сервера (регресс Task 163) ──"
if "$PHP" scripts/task163-unit.php > /tmp/t164-unit.log 2>&1; then ok "task163-unit.php (Totp RFC 6238 и др.)"; else bad "task163-unit.php упал: $(tail -3 /tmp/t164-unit.log)"; fi

echo "── 4. Живой dev-сервер :8012 — API Task 164 ──"
PORT=8012
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.5
( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:$PORT -t public >/tmp/t164-devsrv.log 2>&1 & )
UP=0
for i in $(seq 1 30); do curl -s "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q ok && { UP=1; break; }; sleep 0.3; done
[ "$UP" = 1 ] && ok "dev-сервер :$PORT поднялся" || { echo "  FAIL dev-сервер не поднялся: $(tail -3 /tmp/t164-devsrv.log)"; pkill -f "127.0.0.1:$PORT"; exit 1; }

# Подготовка: чистим следы прошлых прогонов + seed
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t164%\"");
$pdo->exec("DELETE FROM users WHERE email LIKE \"t164%\"");
$pdo->prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)")
    ->execute(["t164@lakomka.local", password_hash("T164-Admin-2026!", PASSWORD_DEFAULT), "Тест 164", "super_admin"]);
$pdo->prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)")
    ->execute(["t164-editor@lakomka.local", password_hash("T164-Editor-2026!", PASSWORD_DEFAULT), "Редактор 164", "editor"]);
echo "seeded\n";
' "$ROOT" > /dev/null && ok "seed: супер-админ + редактор t164" || bad "seed упал"

BASE="http://127.0.0.1:$PORT"
TOKEN=$(curl -s -X POST -H "Content-Type: application/json" \
  -d '{"email":"t164@lakomka.local","password":"T164-Admin-2026!"}' \
  "$BASE/api/auth/login" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["token"] ?? "";')
[ -n "$TOKEN" ] && ok "логин супер-админа (Bearer)" || bad "логин не удался"
AUTH="Authorization: Bearer $TOKEN"

EDITOR_TOKEN=$(curl -s -X POST -H "Content-Type: application/json" \
  -d '{"email":"t164-editor@lakomka.local","password":"T164-Editor-2026!"}' \
  "$BASE/api/auth/login" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["token"] ?? "";')
[ -n "$EDITOR_TOKEN" ] && ok "логин редактора" || bad "логин редактора не удался"

echo "── 4.1 Список пользователей: totp_enabled ──"
USERS=$(curl -s -H "$AUTH" "$BASE/api/admin/users")
echo "$USERS" | grep -q '"totp_enabled"' && ok "users: поле totp_enabled в ответе" || bad "users: totp_enabled отсутствует"
UID64=$(echo "$USERS" | "$PHP" -r '$j=json_decode(stream_get_contents(STDIN),true); foreach($j["data"] as $u){ if($u["email"]==="t164@lakomka.local"){ echo $u["id"]; break; } }')
[ -n "$UID64" ] && ok "id супер-админа найден ($UID64)" || bad "супер-админ в списке не найден"
NOAUTH=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/api/admin/users")
[ "$NOAUTH" = "401" ] && ok "users без токена → 401" || bad "users аноним: $NOAUTH"

echo "── 4.2 Включаем 2FA тест-админу через самообслуживание ──"
SECRET=$(curl -s -X POST -H "$AUTH" "$BASE/api/auth/totp/setup" | "$PHP" -r 'echo json_decode(stream_get_contents(STDIN),true)["data"]["secret"] ?? "";')
[ -n "$SECRET" ] && ok "totp/setup выдал секрет" || bad "totp/setup пуст"
CODE_OK=$("$PHP" -r "require '$ROOT/backend/src/Totp.php'; echo Totp::at('$SECRET', time());")
CODE_EN=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"code\":\"$CODE_OK\"}" "$BASE/api/auth/totp/enable")
[ "$CODE_EN" = "200" ] && ok "totp/enable с верным кодом → 200" || bad "totp/enable: $CODE_EN"
TOTP_ON=$(curl -s -H "$AUTH" "$BASE/api/admin/users" | "$PHP" -r '$j=json_decode(stream_get_contents(STDIN),true); foreach($j["data"] as $u){ if($u["email"]==="t164@lakomka.local"){ echo (int)$u["totp_enabled"]; break; } }')
[ "$TOTP_ON" = "1" ] && ok "users: totp_enabled=1 после включения" || bad "users: totp_enabled=$TOTP_ON"

echo "── 4.3 Сброс 2FA супер-админом (эндпоинт Task 164) ──"
NOID=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d '{}' "$BASE/api/admin/security/totp/reset")
[ "$NOID" = "422" ] && ok "сброс без user_id → 422" || bad "сброс без user_id: $NOID"
EDRESET=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Authorization: Bearer $EDITOR_TOKEN" -H "Content-Type: application/json" \
  -d "{\"user_id\":$UID64}" "$BASE/api/admin/security/totp/reset")
[ "$EDRESET" = "403" ] && ok "сброс редактором → 403" || bad "сброс редактором: $EDRESET"
ANRESET=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d "{\"user_id\":$UID64}" "$BASE/api/admin/security/totp/reset")
[ "$ANRESET" = "401" ] && ok "сброс анонимом → 401" || bad "сброс анонимом: $ANRESET"
RESET=$(curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  -d "{\"user_id\":$UID64}" "$BASE/api/admin/security/totp/reset")
echo "$RESET" | grep -q '"was_enabled":true' && ok "сброс включённой 2FA: was_enabled=true" || bad "сброс: $RESET"
NO428=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "Content-Type: application/json" \
  -d '{"email":"t164@lakomka.local","password":"T164-Admin-2026!"}' "$BASE/api/auth/login")
[ "$NO428" = "200" ] && ok "после сброса вход без кода → 200 (не 428)" || bad "вход после сброса: $NO428"
LOGACT=$(curl -s -H "$AUTH" "$BASE/api/admin/log?limit=50" | "$PHP" -r '$j=json_decode(stream_get_contents(STDIN),true); $f=0; foreach(($j["data"]["items"]??[]) as $r){ if(($r["action"]??"")==="auth.totp_reset"){ $f=1; break; } } echo $f;')
[ "$LOGACT" = "1" ] && ok "журнал действий: запись auth.totp_reset" || bad "журнал действий: сброса нет"

echo "── 4.4 Щит: rate-limits и авто-блок ──"
RL=$(curl -s -o /dev/null -w "%{http_code}" -H "$AUTH" "$BASE/api/admin/ratelimits")
[ "$RL" = "200" ] && ok "GET /admin/ratelimits → 200" || bad "ratelimits: $RL"
RLC=$(curl -s -o /dev/null -w "%{http_code}" -X POST -H "$AUTH" "$BASE/api/admin/ratelimits/clear")
[ "$RLC" = "200" ] && ok "POST /admin/ratelimits/clear → 200" || bad "ratelimits/clear: $RLC"
curl -s -o /dev/null -X POST -H "$AUTH" "$BASE/api/admin/settings" -H "Content-Type: application/json" -d '{"auto_block_logins":"1"}'
AB1=$(curl -s -H "$AUTH" "$BASE/api/admin/settings" | "$PHP" -r 'echo (string)(json_decode(stream_get_contents(STDIN),true)["data"]["auto_block_logins"] ?? "");')
[ "$AB1" = "1" ] && ok "настройка auto_block_logins=1 сохранилась" || bad "auto_block_logins=$AB1"
curl -s -o /dev/null -X POST -H "$AUTH" "$BASE/api/admin/settings" -H "Content-Type: application/json" -d '{"auto_block_logins":"0"}'
AB0=$(curl -s -H "$AUTH" "$BASE/api/admin/settings" | "$PHP" -r 'echo (string)(json_decode(stream_get_contents(STDIN),true)["data"]["auto_block_logins"] ?? "");')
[ "$AB0" = "0" ] && ok "настройка auto_block_logins=0 вернулась" || bad "auto_block_logins=$AB0"

echo "── 4.5 Журнал входов: обогащение на месте ──"
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->prepare("INSERT INTO login_attempts (ip, email, success, ua, browser, os, device, country, vid) VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?)")
    ->execute(["127.0.0.1", "t164@lakomka.local", "Mozilla/5.0 Test Chrome", "Chrome", "Windows", "ПК", "RU", "t164vid"]);
' "$ROOT" > /dev/null && ok "seed: попытка входа с обогащением" || bad "seed попытки упал"
LOGINS=$(curl -s -H "$AUTH" "$BASE/api/admin/logins?limit=20")
echo "$LOGINS" | grep -q '"country":"RU"' && ok "logins: страна в записи" || bad "logins: страны нет"
echo "$LOGINS" | grep -q '"browser":"Chrome"' && ok "logins: браузер в записи" || bad "logins: браузера нет"
echo "$LOGINS" | grep -q '"vid":"t164vid"' && ok "logins: кука lk_vid в записи" || bad "logins: vid нет"

echo "── 5. Чистка ──"
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM login_attempts WHERE email LIKE \"t164%\"");
$pdo->exec("DELETE FROM users WHERE email LIKE \"t164%\"");
$pdo->exec("DELETE FROM admin_log WHERE actor LIKE \"t164%\" OR details LIKE \"%t164%\"");
$pdo->exec("DELETE FROM rate_limits");
echo "cleaned\n";
' "$ROOT" > /dev/null && ok "тестовые записи вычищены" || bad "чистка упала"
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.3

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
