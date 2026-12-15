#!/bin/bash
# Task 171: понятная карточка визита — шапка с честными счётчиками за весь
# визит (stats от бэкенда), шаги по страницам (pageview открывает шаг),
# клики по-человечески («Клик по кнопке „В корзину“») вместо сырого дампа
# meta, длительности шагов, время с секундами (fmtKhabClock), зелёная
# подсветка корзины. Инвариант тестов: «li» в модалке = числу событий.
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
./node_modules/.bin/tsc --noEmit > /tmp/t171-tsc.log 2>&1 && ok "tsc --noEmit чист" || bad "tsc: $(head -3 /tmp/t171-tsc.log)"
./node_modules/.bin/eslint src/app/admin/analytics/page.tsx src/lib/stamps.ts > /tmp/t171-eslint.log 2>&1 \
  && ok "eslint чист" || bad "eslint: $(grep -E 'error' /tmp/t171-eslint.log | head -2)"

echo "── 2. Маркеры ──"
# бэкенд: stats по типам событий за весь визит
rg -q "GROUP BY type" "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: stats — GROUP BY type по визиту" || bad "нет stats-запроса"
rg -q "'stats' => \\\$stats" "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: stats в ответе sessionEvents" || bad "нет stats в ответе"
rg -q "accept_lang, fp, vid FROM visit_sessions" "$ROOT/backend/src/Controllers/AdminAnalyticsController.php" \
  && ok "бэкенд: vid в session-SELECT карточки (бейдж «постоянный»)" || bad "нет vid в SELECT"
# UI: шаги и человеческие описания
rg -q 'function groupVisitSteps' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: groupVisitSteps — визит по шагам" || bad "нет groupVisitSteps"
rg -q 'function eventText' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: eventText — человекочитаемые описания" || bad "нет eventText"
rg -q 'Клик \$\{noun\}' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'по кнопке' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'по ссылке' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: клики описаны по-человечески (кнопка/ссылка)" || bad "нет описаний кликов"
rg -q 'function pageTitleOf' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q '"Оформление заказа"' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q '"Заказ оформлен"' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: понятные названия страниц (Корзина/Оформление/Заказ оформлен)" || bad "нет pageTitleOf"
rg -q 'function parseUa' "$ROOT/src/app/admin/analytics/page.tsx" \
  && rg -q 'Яндекс.Браузер' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: браузер/ОС из User-Agent" || bad "нет parseUa"
rg -q 'function fmtDur' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: fmtDur — длительности шагов" || bad "нет fmtDur"
rg -q 'analytics-timeline-stats' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: шапка с счётчиками за весь визит (stats)" || bad "нет analytics-timeline-stats"
rg -q 'Ход визита' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: заголовок «Ход визита»" || bad "нет «Ход визита»"
rg -q 'Начало визита' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: блок «Начало визита» для событий до первого маршрута" || bad "нет «Начало визита»"
rg -q 'постоянный посетитель' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: бейдж «постоянный посетитель» по vid" || bad "нет бейджа постоянного"
rg -q "fmtKhabClock" "$ROOT/src/lib/stamps.ts" \
  && rg -q 'clock \? fmtKhabClock' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: время шага с секундами (fmtKhabClock, Asia/Vladivostok)" || bad "нет fmtKhabClock"
rg -q 'function EventItem\(\{ ev, clock = false \}' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: EventItem общий для обоих таймлайнов (маркер task162 жив)" || bad "EventItem сломан"
rg -q 'analytics-fp' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: отпечаток в карточке (маркер task134 жив)" || bad "нет analytics-fp"
rg -q 'analytics-load-more' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: «Показать ещё» сохранён (task170)" || bad "нет load-more"
rg -q 'analytics-timeline-order-badge' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: бейдж «Заказ: N» сохранён (task169)" || bad "нет order-badge"
rg -q 'bg-\[var\(--color-order-soft\)\]' "$ROOT/src/app/admin/analytics/page.tsx" \
  && ok "UI: строка корзины подсвечена зелёным (order-soft)" || bad "нет зелёной корзины"
# сырое дерево meta больше не рендерим
if rg -q 'Object.entries\(ev.meta\)' "$ROOT/src/app/admin/analytics/page.tsx"; then
  bad "сырой дамп meta всё ещё в EventItem"
else
  ok "анти-маркер: сырой дамп meta («tag: button · …») удалён"
fi

echo "── 3. API (:8061) ──"
PORT=8061; BASE="http://127.0.0.1:$PORT/api"; LOG=/tmp/t171-php.log
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 1
( setsid "$PHP" -S 127.0.0.1:$PORT "$ROOT/backend/public/index.php" >"$LOG" 2>&1 & )
UP=1
for i in $(seq 1 30); do curl -s "$BASE/health" | grep -q ok && { UP=0; break; }; sleep 0.3; done
[ "$UP" = "0" ] && ok "сервер :$PORT поднялся" || { bad "сервер не поднялся"; exit 1; }

# чистая аналитика
$PHP -r '
require $argv[1]."/backend/config.php"; require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->exec("DELETE FROM visit_events"); $pdo->exec("DELETE FROM visit_sessions");
$pdo->exec("DELETE FROM bot_hits"); $pdo->exec("DELETE FROM visitors");
echo "reset";
' "$ROOT" > /dev/null 2>&1 && ok "аналитика dev-БД сброшена" || bad "reset не удался"

CJ=/tmp/t171-cookies.txt
LOGIN=$(curl -s -c "$CJ" -X POST "$BASE/auth/login" -H "Content-Type: application/json" -d '{"email":"admin@lakomka.local","password":"Lakomka2026!"}')
echo "$LOGIN" | grep -q "token" && ok "логин администратором" || bad "логин: $LOGIN"

# визит с полным потоком: 4 страницы, клики, подарок, корзина, контакт
curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" \
  -A "Mozilla/5.0 (Windows NT 10.0) Chrome/126" -H "Accept-Language: ru-RU,ru;q=0.9" \
  -d '{"sid":"t171-flow-0001","vid":"t171buyer0001","screen":"1920x1080","ref":"https://yandex.ru/search/","land":"/",
 "env":{"wd":0,"chrome":1,"plugins":5,"langs":2,"tz":"Asia/Vladivostok","touch":0},"sig":{"mm":120,"ts":0,"kd":14},
 "events":[
  {"t":"pageview","path":"/"},
  {"t":"click","path":"/","m":{"tag":"button","text":"Каталог подарков"}},
  {"t":"pageview","path":"/catalog"},
  {"t":"scroll","path":"/catalog","m":{"pct":45}},
  {"t":"leave","path":"/catalog","m":{"sec":38}},
  {"t":"pageview","path":"/product/t171-gift"},
  {"t":"gift_view","path":"/product/t171-gift","gs":"t171-gift","gn":"Сладкий набор Лакомка"},
  {"t":"click","path":"/product/t171-gift","m":{"tag":"button","text":"В корзину"}},
  {"t":"cart_add","path":"/product/t171-gift","gs":"t171-gift","gn":"Сладкий набор Лакомка"},
  {"t":"leave","path":"/product/t171-gift","m":{"sec":75}},
  {"t":"pageview","path":"/cart"},
  {"t":"click","path":"/cart","m":{"tag":"button","text":"Оформить заказ"}},
  {"t":"contact_click","path":"/cart","m":{"kind":"whatsapp"}}
 ]}'
ok "collect: визит с потоком (13 событий)"

# stats за весь визит + total + vid в session (id берём из списка сессий:
# после wipe sqlite_sequence не сбрасывается, id=1 не гарантирован)
LS0=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&bot=human&page=1&per_page=20")
SID=$(jget "$LS0" data.items.0.id)
[ -n "$SID" ] && ok "сессия потока найдена (id=$SID)" || { bad "сессия потока не найдена: $(echo "$LS0" | head -c 200)"; exit 1; }
TL=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions/$SID/events?limit=5&offset=0")
[ "$(jget "$TL" data.total)" = "13" ] && ok "таймлайн: total=13" || bad "total: $(jget "$TL" data.total)"
[ "$(jget "$TL" data.stats.pageview)" = "4" ] && ok "stats: pageview=4" || bad "stats.pageview: $(jget "$TL" data.stats.pageview)"
[ "$(jget "$TL" data.stats.click)" = "3" ] && ok "stats: click=3" || bad "stats.click: $(jget "$TL" data.stats.click)"
[ "$(jget "$TL" data.stats.cart_add)" = "1" ] && ok "stats: cart_add=1" || bad "stats.cart_add: $(jget "$TL" data.stats.cart_add)"
[ "$(jget "$TL" data.stats.gift_view)" = "1" ] && ok "stats: gift_view=1" || bad "stats.gift_view: $(jget "$TL" data.stats.gift_view)"
[ "$(jget "$TL" data.stats.contact_click)" = "1" ] && ok "stats: contact_click=1" || bad "stats.contact_click: $(jget "$TL" data.stats.contact_click)"
[ "$(jget "$TL" data.session.vid)" = "t171buyer0001" ] && ok "session: vid в ответе (бейдж «постоянный»)" || bad "session.vid: $(jget "$TL" data.session.vid)"
[ "$(jget "$TL" 'data.items.0.type')" = "pageview" ] && ok "items: первое событие — pageview (открывает шаг)" || bad "items.0: $(jget "$TL" data.items.0.type)"
LEN=$(echo "$TL" | $PHP -r '$d=json_decode(stream_get_contents(STDIN),true);echo count($d["data"]["items"]??[]);')
[ "$LEN" = "5" ] && ok "items: limit=5 отдаёт 5 событий (пагинация task170 жива)" || bad "len: $LEN"

# второй визит — зритель без корзины
curl -s -o /dev/null -X POST "$BASE/analytics/collect" -H "Content-Type: application/json" \
  -A "Mozilla/5.0 (Windows NT 10.0) Chrome/126" -H "Accept-Language: ru-RU,ru;q=0.9" -H "X-Forwarded-For: 192.0.2.55" \
  -d '{"sid":"t171-looker-01","vid":"t171looker01","env":{"wd":0,"chrome":1,"plugins":5,"langs":2,"tz":"Asia/Vladivostok","touch":0},"sig":{"mm":40,"ts":0,"kd":3},"events":[{"t":"pageview","path":"/"},{"t":"pageview","path":"/catalog"}]}'
ok "collect: зритель"
LS=$(curl -s -b "$CJ" "$BASE/admin/analytics/sessions?days=7&page=1&per_page=20")
[ "$(jget "$LS" data.total)" = "2" ] && ok "сессии: 2 (пагинация жива)" || bad "sessions total: $(jget "$LS" data.total)"

pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.3
echo "── Итог: $PASS OK, $FAIL FAIL ──"
[ "$FAIL" = "0" ]
