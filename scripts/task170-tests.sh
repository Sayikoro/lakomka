#!/bin/bash
# Task 170: аналитика — заказы отдельной графой + фильтр «Заказы»,
# серверная пагинация ВСЕХ таблиц (сессии — раньше жёсткий лимит 60,
# боты — LIMIT 60, таймлайн — 300, постоянные посетители — per_page 20)
# с выбором количества строк 20/50/100, догрузка длинных визитов
# («Показать ещё»). Легаси limit= сохранён (task134/task169).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "$ROOT/.ztools/php" ] && PHP="$ROOT/.ztools/php"
[ -z "$PHP" ] && [ -x "$ROOT/../.ztools/php" ] && PHP="$(readlink -f "$ROOT/../.ztools/php")"
[ -n "$PHP" ] || { echo "php не найден"; exit 1; }
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  OK  $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  FAIL $1"; }
jget(){ python3 -c "
import json,sys
try:
    d=json.loads(sys.argv[1])
    for k in sys.argv[2].split('.'):
        d=d[int(k)] if k.lstrip('-').isdigit() else d[k]
    if isinstance(d,bool): d=str(d).lower()
    print(d)
except Exception:
    print('')" "$1" "$2" 2>/dev/null; }

echo "── 1. Синтаксис, типы, линт ──"
$PHP -l "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" > /dev/null 2>&1 \
  && ok "php -l AdminAnalyticsController" || bad "php -l controller"
./node_modules/.bin/tsc --noEmit > /tmp/t170-tsc.log 2>&1 && ok "tsc --noEmit чист" || bad "tsc: $(head -3 /tmp/t170-tsc.log)"
./node_modules/.bin/eslint src/app/admin/analytics/page.tsx > /tmp/t170-eslint.log 2>&1 \
  && ok "eslint чист" || bad "eslint: $(grep -E 'error' /tmp/t170-eslint.log | head -2)"

echo "── 2. Маркеры ──"
# бэкенд: пагинация и фильтры заказов
rg -q 'PAGE_SIZES = \[20, 50, 100\]' "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: размеры страниц 20/50/100" || bad "нет PAGE_SIZES"
rg -q "bot === 'order'" "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: фильтр «заказы» в сессиях и посетителях" || bad "нет фильтра order"
rg -q 'LIMIT \$perPage OFFSET \$offset' "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: LIMIT/OFFSET пагинация (сессии/боты/визиторы)" || bad "нет OFFSET"
rg -q 'OFFSET \$offset' "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: offset-пагинация таймлайна" || bad "нет OFFSET таймлайна"
rg -q '\$_GET\[.limit.\] \?\? 20' "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: легаси limit= сохранён (task134/task169 не сломаны)" || bad "легаси limit удалён"
rg -q "COUNT\(\*\) FROM \(SELECT 1 FROM bot_hits" "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: count ботов по группам (ua, ip_hash)" || bad "нет count ботов"
# UI
rg -q 'analytics-sessions-pager' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'analytics-bots-pager' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'analytics-visitors-pager' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: пагинация трёх таблиц (сессии, боты, постоянные)" || bad "нет пагинации"
rg -q '\[20, 50, 100\]' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: выбор количества строк 20/50/100" || bad "нет выбора строк"
rg -q 'analytics-session-page-size' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'analytics-visitor-page-size' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'analytics-bot-page-size' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: селекторы размера страницы" || bad "нет селекторов размера"
rg -q 'analytics-load-more' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: «Показать ещё» в таймлайне визита" || bad "нет load-more"
rg -q 'order' "$ROOT/src/app/admin/analytics/page.tsx" && rg -q '\["order", "Заказы"\]' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: фильтр «Заказы» у сессий и постоянных посетителей" || bad "нет фильтра Заказы"
rg -q 'Заказы</th>' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: заказы — отдельной графой (свой th)" || bad "нет отдельной графы"
rg -q 'Показать ещё' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: кнопка «Показать ещё» с остатком" || bad "нет кнопки"

echo "── 3. API (:8060) ──"
PORT=8060; BASE="http://127.0.0.1:$PORT/api"; LOG=/tmp/t170-php.log
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 1
( setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/backend/public/index.php" >"$LOG" 2>&1 & )
UP=1
for i in $(seq 1 30); do curl -s "$BASE/health" | grep -q ok && { UP=0; break; }; sleep 0.3; done
[ "$UP" = "0" ] && ok "сервер :$PORT поднялся" || { bad "сервер не поднялся"; exit 1; }

# чистая аналитика + тестовые заказы
$PHP -r '
require $argv[1]."/backend/config.php"; require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->exec("DELETE FROM visit_events"); $pdo->exec("DELETE FROM visit_sessions");
$pdo->exec("DELETE FROM bot_hits"); $pdo->exec("DELETE FROM visitors");
try { $pdo->exec("DELETE FROM order_rate"); } catch (Throwable $e) {}
$pdo->prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE visitor_vid LIKE ?)")->execute([$argv[2]]);
$pdo->prepare("DELETE FROM orders WHERE visitor_vid LIKE ?")->execute([$argv[2]]);
$pdo->prepare("DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE slug = ?)")->execute(["t170-gift"]);
$pdo->exec("DELETE FROM products WHERE slug = \"t170-gift\"");
$pdo->exec("INSERT INTO products (name, type, slug, price_kopecks, stock_qty, show_in_catalog, is_published) VALUES (\"Тест-170 Подарок\", \"simple\", \"t170-gift\", 99000, 5, 1, 1)");
echo "reset";
' "$ROOT" "t170%" > /dev/null 2>&1 && ok "аналитика сброшена, товар t170-gift создан" || bad "reset не удался"

CJ=/tmp/t170-cookies.txt
LOGIN=$(curl -s -c "$CJ" -X POST "$BASE/auth/login" -H "Content-Type: application/json" -d '{"email":"admin@lakomka.local","password":"Lakomka2026!"}')
echo "$LOGIN" | grep -q "token" && ok "логин администратором" || bad "логин: $LOGIN"

# ── покупатель: визит с vid + заказ с кукой lk_vid ──
curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" \
  -A "Mozilla/5.0 (Windows NT 10.0) Chrome/120" \
  -d '{"sid":"t170-buyer-0001","vid":"t170buyer001","screen":"1920x1080","ref":"https://yandex.ru/search/","land":"/",
 "env":{"wd":0,"chrome":1,"plugins":5,"langs":2,"tz":"Asia/Vladivostok","touch":0},"sig":{"mm":120,"ts":0,"kd":14},
 "events":[
  {"t":"pageview","path":"/"},
  {"t":"pageview","path":"/product/t170-gift"},
  {"t":"gift_view","path":"/product/t170-gift","gs":"t170-gift","gn":"Тест-170 Подарок"},
  {"t":"cart_add","path":"/product/t170-gift","gs":"t170-gift","gn":"Тест-170 Подарок"},
  {"t":"pageview","path":"/checkout"}
 ]}'
ok "collect: визит покупателя (vid=t170buyer001)"
PID=$($PHP -r 'require $argv[1]."/backend/config.php"; require $argv[1]."/backend/src/Database.php"; echo Database::get()->query("SELECT id FROM products WHERE slug = \"t170-gift\"")->fetchColumn();' "$ROOT")
ORD=$(curl -s -X POST "$BASE/orders" -b "lk_vid=t170buyer001" -H "Content-Type: application/json" \
  -d "{\"customer_name\":\"Тест Покупатель\",\"customer_phone\":\"+7 900 000-00-00\",\"delivery_method\":\"city\",\"address\":\"Хабаровск, ул. Тест 1\",\"items\":[{\"product_id\":$PID,\"qty\":1}],\"company_site\":\"\"}")
echo "$ORD" | grep -q "ЛК-" && ok "заказ создан с кукой lk_vid (orders.visitor_vid)" || bad "заказ: $ORD"

# ── зритель без заказа ──
curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" \
  -A "Mozilla/5.0 (Windows NT 10.0) Chrome/120" -H "X-Forwarded-For: 192.0.2.55" \
  -d '{"sid":"t170-looker-01","vid":"t170looker01","env":{"wd":0,"chrome":1,"plugins":5,"langs":2,"tz":"Asia/Vladivostok","touch":0},"sig":{"mm":40,"ts":0,"kd":3},"events":[{"t":"pageview","path":"/"},{"t":"pageview","path":"/catalog"}]}'
ok "collect: зритель без заказа"

# ── фильтр и графа заказов ──
ORDF=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&bot=order&page=1&per_page=20")
[ "$(jget "$ORDF" data.total)" = "1" ] && ok "фильтр bot=order: только покупатель (total=1)" || bad "order filter total: $(jget "$ORDF" data.total)"
[ "$(jget "$ORDF" data.items.0.sid)" = "t170-buyer-0001" ] && ok "фильтр bot=order: sid покупателя" || bad "order filter sid: $(jget "$ORDF" data.items.0.sid)"
[ "$(jget "$ORDF" data.items.0.orders)" = "1" ] && ok "графа «Заказы»: orders=1 у сессии покупателя" || bad "orders field: $(jget "$ORDF" data.items.0.orders)"
VORD=$(curl -s -b "$CJ" "$BASE/admin/analytics/visitors?days=7&bot=order")
[ "$(jget "$VORD" data.total)" = "1" ] && ok "visitors bot=order: постоянный покупатель найден" || bad "visitor order filter: $(jget "$VORD" data.total)"
[ "$(jget "$VORD" data.items.0.vid)" = "t170buyer001" ] && ok "visitors bot=order: vid совпадает" || bad "visitor vid: $(jget "$VORD" data.items.0.vid)"

# ── пагинация сессий: per_page 20/50/100, мусор → 20 ──
S20=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&page=1&per_page=20")
[ "$(jget "$S20" data.per_page)" = "20" ] && ok "сессии: per_page=20 по умолчанию" || bad "pp20: $(jget "$S20" data.per_page)"
S50=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&per_page=50")
[ "$(jget "$S50" data.per_page)" = "50" ] && ok "сессии: per_page=50 принимается" || bad "pp50: $(jget "$S50" data.per_page)"
S100=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&per_page=100")
[ "$(jget "$S100" data.per_page)" = "100" ] && ok "сессии: per_page=100 принимается" || bad "pp100: $(jget "$S100" data.per_page)"
SBAD=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&per_page=33")
[ "$(jget "$SBAD" data.per_page)" = "20" ] && ok "сессии: per_page=33 → fallback 20" || bad "ppbad: $(jget "$SBAD" data.per_page)"
# легаси limit (task134/task169): трактуется как размер страницы
SL=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&limit=200")
[ "$(jget "$SL" data.total)" = "2" ] && ok "легаси limit=200: данные на месте" || bad "legacy total: $(jget "$SL" data.total)"
[ "$(jget "$SL" data.items.0.sid)" != "" ] && ok "легаси limit=200: items отдаются" || bad "legacy items пусты"

# ── 22 дополнительные сессии → страницы ──
for i in $(seq 1 22); do
  curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" \
    -A "Mozilla/5.0 (Windows NT 10.0) Chrome/120" -H "X-Forwarded-For: 198.51.100.$((i%250)).7" \
    -d "{\"sid\":\"t170-page-$i\",\"env\":{\"wd\":0,\"chrome\":1,\"plugins\":4,\"langs\":2,\"tz\":\"Asia/Vladivostok\",\"touch\":0},\"sig\":{\"mm\":9,\"ts\":0,\"kd\":1},\"events\":[{\"t\":\"pageview\",\"path\":\"/p$i\"}]}"
done
P2=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&page=2&per_page=20")
[ "$(jget "$P2" data.total)" = "24" ] && ok "пагинация: 24 сессии всего" || bad "24 total: $(jget "$P2" data.total)"
[ "$(jget "$P2" data.pages)" = "2" ] && ok "пагинация: pages=2 при per_page=20" || bad "pages: $(jget "$P2" data.pages)"
[ "$(jget "$P2" data.page)" = "2" ] && ok "пагинация: эхо page=2" || bad "page echo: $(jget "$P2" data.page)"
[ "$(jget "$P2" data.items.0.sid)" != "" ] && ok "пагинация: страница 2 отдаёт строки ($(jget "$P2" data.items.0.sid))" || bad "страница 2 пуста"

# ── таймлайн: offset-пагинация длинного визита ──
EVJ=/tmp/t170-long.json
$PHP -r '$evs=[["t"=>"pageview","path"=>"/long"]]; for($i=1;$i<=3;$i++){$evs[]=["t"=>"click","path"=>"/long","m"=>["tag"=>"a","text"=>"c$i"]];} echo json_encode(["sid"=>"t170-long-0001","vid"=>"t170longvid1","env"=>["wd"=>0,"chrome"=>1,"plugins"=>4,"langs"=>2,"tz"=>"Asia/Vladivostok","touch"=>0],"sig"=>["mm"=>7,"ts"=>0,"kd"=>2],"events"=>$evs]);' > "$EVJ"
curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" -A "Mozilla/5.0 Chrome/120" -d @"$EVJ"
for b in 1 2; do
  $PHP -r '$b=(int)$argv[1]; $evs=[]; for($i=($b-1)*4+1;$i<=$b*4;$i++){$evs[]=["t"=>"click","path"=>"/long","m"=>["tag"=>"a","text"=>"d$i"]];} echo json_encode(["sid"=>"t170-long-0001","events"=>$evs]);' "$b" > "$EVJ"
  curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" -A "Mozilla/5.0 Chrome/120" -d @"$EVJ"
done
LONGID=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&bot=all&page=1&per_page=100" | $PHP -r '$j=json_decode(stream_get_contents(STDIN),true); foreach($j["data"]["items"] as $s){ if($s["sid"]==="t170-long-0001") echo $s["id"]; }')
TL1=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions/$LONGID/events?limit=5&offset=0")
[ "$(jget "$TL1" data.total)" = "12" ] && ok "таймлайн: total=12 событий" || bad "tl total: $(jget "$TL1" data.total)"
[ "$(jget "$TL1" data.limit)" = "5" ] && ok "таймлайн: эхо limit=5" || bad "tl limit: $(jget "$TL1" data.limit)"
N1=$(echo "$TL1" | $PHP -r 'echo count(json_decode(stream_get_contents(STDIN),true)["data"]["items"]??[]);')
[ "$N1" = "5" ] && ok "таймлайн: страница 1 — 5 событий" || bad "tl n1: $N1"
TL2=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions/$LONGID/events?limit=5&offset=5")
T2=$(echo "$TL2" | $PHP -r '$j=json_decode(stream_get_contents(STDIN),true); echo $j["data"]["items"][0]["meta"]["text"]??"";')
[ "$T2" = "d2" ] && ok "таймлайн: offset=5 продолжает список (d2)" || bad "tl offset: $T2"
TL3=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions/$LONGID/events?limit=5&offset=10")
N3=$(echo "$TL3" | $PHP -r 'echo count(json_decode(stream_get_contents(STDIN),true)["data"]["items"]??[]);')
[ "$N3" = "2" ] && ok "таймлайн: хвост — 2 события" || bad "tl n3: $N3"

# ── боты: пагинация ──
for i in $(seq 1 3); do
  curl -s -o /dev/null -A "Mozilla/5.0 (compatible; SemrushBot/7~bl)" -H "X-Forwarded-For: 203.0.113.$i" "$BASE/products"
done
BOTS=$(curl -s -b "$CJ" "$BASE/admin/analytics/bots?days=7&page=1&per_page=50")
[ "$(jget "$BOTS" data.per_page)" = "50" ] && ok "боты: per_page=50 принимается" || bad "bots pp: $(jget "$BOTS" data.per_page)"
[ "$(jget "$BOTS" data.total)" -ge 3 ] && ok "боты: total ≥ 3 ($(jget "$BOTS" data.total))" || bad "bots total: $(jget "$BOTS" data.total)"
[ -n "$(jget "$BOTS" data.pages)" ] && ok "боты: поле pages присутствует" || bad "bots pages пусто"
B20=$(curl -s -b "$CJ" "$BASE/admin/analytics/bots?days=7&per_page=20&page=1")
[ "$(jget "$B20" data.per_page)" = "20" ] && ok "боты: per_page=20 по умолчанию" || bad "bots pp20: $(jget "$B20" data.per_page)"

# ── уборка ──
WIPE=$(curl -s -b "$CJ" -X POST "$BASE/admin/analytics/wipe")
echo "$WIPE" | grep -q '"ok":true' && ok "wipe: аналитика очищена" || bad "wipe: $WIPE"
$PHP -r '
require $argv[1]."/backend/config.php"; require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->prepare("DELETE FROM order_items WHERE order_id IN (SELECT id FROM orders WHERE visitor_vid LIKE ?)")->execute([$argv[2]]);
$pdo->prepare("DELETE FROM orders WHERE visitor_vid LIKE ?")->execute([$argv[2]]);
$pdo->prepare("DELETE FROM product_images WHERE product_id IN (SELECT id FROM products WHERE slug = ?)")->execute(["t170-gift"]);
$pdo->exec("DELETE FROM products WHERE slug = \"t170-gift\"");
try { $pdo->exec("DELETE FROM order_rate"); } catch (Throwable $e) {}
echo "clean";
' "$ROOT" "t170%" > /dev/null 2>&1 && ok "уборка: заказы/товар/счётчики удалены" || bad "уборка не удалась"
pkill -f "127.0.0.1:$PORT" 2>/dev/null

echo
echo "═══ Итог: PASS=$PASS FAIL=$FAIL ═══"
[ "$FAIL" = "0" ]
