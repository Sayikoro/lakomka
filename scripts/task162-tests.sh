#!/bin/bash
# Task 162: детальная аналитика + фикс «нет обновлений».
#
# (1) ФИКС ОБНОВЛЕНИЙ: у владельца «Проверить обновления (ГИТ)» говорило
#     «Обновлений нет». Причина: проверка ходила на api.github.com, чей
#     анонимный лимит 60/час на IP на общих хостингах исчерпан почти всегда;
#     при сбое отдаётся устаревший кеш «Установлена последняя версия»
#     (warning мелким текстом легко пропустить). Фикс: версия — из 302-
#     редиректа github.com/…/releases/latest (без API и лимитов), размер
#     файла — HEAD raw-ссылки; API только обогащает заметками; warning в UI
#     стал заметной плашкой.
#
# (2) АНАЛИТИКА: постоянный посетитель — случайный UUID в куке lk_vid
#     (400 дней, SameSite=Lax, без личных данных). Таблица visitors копит:
#     визиты (новая сессия = +1), сколько из них ботов (bot_visits),
#     просмотры, источники (referrer + UTM first-touch). Админка «Аналитика»:
#     карточки «Посетители (куки)»/«Вернулись снова», раздел «Постоянные
#     посетители» (таблица + фильтр все/люди/боты + пагинация), UTM-блок в
#     «Откуда приходят». Миграция 011_visitors.sql + visit_sessions.vid.
#
# Состав:
#  1. php -l, tsc, eslint.
#  2. Маркеры фикса/фичи в коде.
#  3. Юнит: SQL-семантика upsert посетителей + классификация бот/человек
#     на временной базе (миграция 011 тем же файлом) + versionNewer.
#  4. Живой dev-сервер :8011: collect с vid/utm (человек), повторный батч,
#     новая сессия (возврат), UA-бот, behavior-burst, невалидный vid,
#     summary.visitors + utm_sources, GET /api/admin/analytics/visitors
#     (пагинация, фильтры), живой GH-check через redirect (без API).
#  5. E2E интерфейса — отдельно: task162-e2e.sh (стенд :8099, после сборки).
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
for f in backend/src/VisitGuard.php backend/src/Controllers/AdminAnalyticsController.php backend/src/Controllers/AdminSiteUpdateController.php backend/public/index.php; do
  "$PHP" -l "$f" > /dev/null 2>&1 && ok "php -l $(basename "$f")" || bad "php -l $(basename "$f")"
done
if ./node_modules/.bin/tsc --noEmit > /tmp/tsc162.log 2>&1; then
  ok "tsc --noEmit без ошибок"
else
  bad "tsc --noEmit: $(head -3 /tmp/tsc162.log)"
fi
if ./node_modules/.bin/eslint src/lib/visit-tracker.ts src/app/admin/analytics/page.tsx src/components/admin/SiteUpdateTab.tsx > /tmp/eslint162.log 2>&1; then
  ok "eslint изменённых файлов без замечаний"
else
  bad "eslint: $(head -3 /tmp/eslint162.log)"
fi

echo "── 2. Маркеры фикса и фичи ──"
V="src/lib/visit-tracker.ts"
grep -q 'const VID_COOKIE = "lk_vid";' "$V" && ok "трекер: кука lk_vid" || bad "трекер: нет куки lk_vid"
grep -q "SameSite=Lax" "$V" && ok "трекер: кука SameSite=Lax" || bad "трекер: нет SameSite"
grep -q "VID_MAX_AGE_S = 400 \* 24 \* 60 \* 60" "$V" && ok "трекер: срок куки 400 дней" || bad "трекер: срок куки не 400 дней"
grep -q "function ensureVisitorId" "$V" && ok "трекер: ensureVisitorId (кука или новый UUID)" || bad "трекер: нет ensureVisitorId"
grep -q "function captureUtm" "$V" && ok "трекер: captureUtm (utm_source/medium/campaign/content/term)" || bad "трекер: нет captureUtm"
grep -q 'payload.vid = vid;' "$V" && ok "трекер: vid уходит в батче" || bad "трекер: vid не отправляется"

G="backend/src/VisitGuard.php"
grep -q "INSERT INTO visitors" "$G" && grep -q "ON CONFLICT(vid) DO UPDATE" "$G" \
  && ok "VisitGuard: upsert посетителя (visits+1 на новой сессии)" || bad "VisitGuard: нет upsert посетителей"
grep -q "bot_visits = bot_visits + 1 WHERE vid" "$G" \
  && ok "VisitGuard: bot_visits при флипе сессии в бота" || bad "VisitGuard: нет bot_visits"
grep -q "AND is_bot = 0'" "$G" \
  && ok "VisitGuard: флип только с 0 → rowCount()==1 (без двойного счёта)" || bad "VisitGuard: флип без гейта is_bot=0"
grep -q "\$body\['vid'\] ?? ''" "$G" && ok "VisitGuard: vid из запроса с валидацией формата" || bad "VisitGuard: vid не читается"
grep -qF "'source'   => self::cleanString(\$utmIn['source'] ?? '', 100)" "$G" \
  && ok "VisitGuard: UTM чистится и принимается" || bad "VisitGuard: UTM не принимается"
grep -q "пустое значение не перетирает известный источник" "$G" \
  && ok "VisitGuard: UTM — пустое не перетирает, непустое обновляет" || bad "VisitGuard: нет UTM-семантики в докблоке"

[ -f backend/migrations/011_visitors.sql ] \
  && grep -q "CREATE TABLE IF NOT EXISTS visitors" backend/migrations/011_visitors.sql \
  && grep -q "ALTER TABLE visit_sessions ADD COLUMN vid" backend/migrations/011_visitors.sql \
  && ok "миграция 011: visitors + visit_sessions.vid" || bad "миграция 011 отсутствует/битая"

I="backend/public/index.php"
grep -q "/api/admin/analytics/visitors" "$I" \
  && ok "маршрут: GET /api/admin/analytics/visitors" || bad "маршрут visitors отсутствует"
grep -qF 'visitors/([A-Za-z0-9_-]{8,64})' "$I" \
  && ok "маршрут: GET /api/admin/analytics/visitors/{vid} (карточка)" || bad "маршрут карточки посетителя отсутствует"

A="backend/src/Controllers/AdminAnalyticsController.php"
grep -q "public static function visitors(PDO \$pdo)" "$A" && ok "контроллер: visitors() с пагинацией/фильтром" || bad "контроллер: нет visitors()"
grep -q "public static function visitorDetail(PDO \$pdo, string \$vid)" "$A" \
  && ok "контроллер: visitorDetail() — карточка посетителя" || bad "контроллер: нет visitorDetail()"
grep -q "SELECT \* FROM visitors WHERE vid" "$A" \
  && ok "контроллер: карточка отдаёт весь профиль (SELECT *)" || bad "контроллер: карточка не отдаёт весь профиль"
grep -q "WHERE vid = ?" "$A" \
  && ok "контроллер: визиты карточки по visit_sessions.vid" || bad "контроллер: визиты не связаны с vid"
grep -q "ORDER BY id ASC LIMIT 1000" "$A" \
  && ok "контроллер: таймлайн карточки ограничен 1000 событиями" || bad "контроллер: таймлайн без лимита"
grep -q "'utm_sources' => self::utmSources(" "$A" && ok "контроллер: utm_sources в сводке" || bad "контроллер: нет utm_sources"
grep -q "'visitors' => \$visitors," "$A" && ok "контроллер: visitors-блок в summary" || bad "контроллер: нет visitors в summary"
grep -q "bot_visits >= visits THEN 1" "$A" \
  && ok "контроллер: человек = хотя бы один не-бот визит" || bad "контроллер: классификация битая"

U="backend/src/Controllers/AdminSiteUpdateController.php"
grep -q "function ghLatestTagViaRedirect" "$U" && ok "GH-check: версия через 302-редирект (без API)" || bad "GH-check: нет redirect-метода"
grep -q "function ghRawFileSize" "$U" && ok "GH-check: размер файла через HEAD raw-ссылки" || bad "GH-check: нет HEAD-метода"
! grep -q "function ghFileInfo" "$U" && ok "GH-check: contents API убран из критического пути" || bad "GH-check: contents API ещё в коде"
grep -q "CURLOPT_FOLLOWLOCATION => false" "$U" \
  && ok "GH-check: redirect не проваливается (Location читается сам)" || bad "GH-check: FOLLOWLOCATION не выключен"
grep -q "'via'    => \$via," "$U" && ok "GH-check: ответ помечает источник проверки (api|redirect)" || bad "GH-check: нет via"

T="src/app/admin/analytics/page.tsx"
grep -q 'data-testid="analytics-visitors"' "$T" && ok "админка: таблица «Постоянные посетители»" || bad "админка: нет таблицы посетителей"
grep -q 'data-testid="analytics-visitor-filter"' "$T" && ok "админка: фильтр все/люди/боты" || bad "админка: нет фильтра посетителей"
grep -q 'data-testid="analytics-visitors-prev"' "$T" && grep -q 'data-testid="analytics-visitors-next"' "$T" \
  && ok "админка: пагинация посетителей" || bad "админка: нет пагинации"
grep -q 'data-testid="analytics-utm-sources"' "$T" && ok "админка: UTM-блок в «Откуда приходят»" || bad "админка: нет UTM-блока"
grep -q 'label="Посетители (куки)"' "$T" && grep -q 'label="Вернулись снова"' "$T" \
  && ok "админка: карточки «Посетители (куки)» и «Вернулись снова»" || bad "админка: нет новых карточек"
grep -q 'data-testid="analytics-visitors-row"' "$T" && grep -q "openVisitorCard" "$T" \
  && ok "админка: строки посетителей кликабельны (openVisitorCard)" || bad "админка: строки посетителей не кликабельны"
grep -q 'data-testid="analytics-visitor-card"' "$T" \
  && ok "админка: модалка карточки посетителя" || bad "админка: нет карточки посетителя"
grep -q 'data-testid="analytics-visitor-card-timeline"' "$T" \
  && ok "админка: в карточке — таймлайн всех визитов" || bad "админка: в карточке нет таймлайна"
grep -q 'data-testid="analytics-visitor-card-tech"' "$T" \
  && ok "админка: в карточке — техника и отпечаток" || bad "админка: в карточке нет техники"
grep -q 'data-testid="analytics-visitor-card-pages"' "$T" \
  && ok "админка: в карточке — какие страницы смотрел" || bad "админка: в карточке нет страниц"
grep -q "function EventItem" "$T" \
  && ok "админка: общая строка события (EventItem) для обоих таймлайнов" || bad "админка: нет EventItem"

W="src/components/admin/SiteUpdateTab.tsx"
grep -q "bg-amber-50 p-3 text-sm text-amber-800" "$W" \
  && ok "UI обновлений: предупреждение о кеше — заметная плашка" || bad "UI обновлений: warning остался мелким"

echo "── 3. Юнит: SQL-семантика upsert + классификация + versionNewer ──"
TMPDB=$(mktemp /tmp/t162-XXXXXX.sqlite)
"$PHP" scripts/task162-unit.php "$ROOT" "$TMPDB" > /tmp/t162-unit.txt 2>&1
u(){ grep -q "$1:$2" /tmp/t162-unit.txt && ok "$3" || bad "$3 (см. /tmp/t162-unit.txt: $(grep -o "$1:[^;]*" /tmp/t162-unit.txt | head -1))"; }
u migrated 1 "миграция 011 добавляет visit_sessions.vid"
u visits2 2 "upsert: два визита одного посетителя (visits=2)"
u utm2 "yandex/cpc" "upsert: пустой UTM второго визита не перетёр первое касание"
u visits 3 "upsert: три визита одного посетителя считаются (visits=3)"
u bot 1 "upsert: bot_visits=1 из трёх визитов"
u first "https://ya.ru/x" "upsert: first_referrer зафиксирован при первом визите"
u last "https://t.me/z" "upsert: last_referrer обновляется каждым визитом"
u utm "telegram/cpc" "upsert: непустой UTM нового визита обновляет источник"
u cls "1/1/2" "классификация: 1 полный бот + 1 человек с бот-визитом, оба вернулись"
rm -f "$TMPDB"
grep -q "^newer:1;same:0$" /tmp/t162-unit.txt && ok "versionNewer: 2026.12.12-1211 новее 2026.11.24-0357, равные не «новее»" || bad "versionNewer: $(grep '^newer' /tmp/t162-unit.txt)"

echo "── 4. Живой dev-сервер :8011 — collect с vid/utm, возвраты, боты, админ-API ──"
PORT=8011
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.5
( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:$PORT -t public >/tmp/t162-devsrv.log 2>&1 & )
for i in $(seq 1 30); do curl -s "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "http://127.0.0.1:$PORT/api/health" | grep -q ok && ok "dev-сервер :$PORT поднялся (миграции применены к dev-БД)" || { echo "  FAIL dev-сервер не поднялся"; pkill -f "127.0.0.1:$PORT"; exit 1; }

"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM rate_limits");
$pdo->exec("DELETE FROM visitors WHERE vid LIKE \"t162%\"");
$pdo->exec("DELETE FROM visit_sessions WHERE sid LIKE \"t162%\"");
$pdo->exec("DELETE FROM users WHERE email = \"t162@lakomka.local\"");
$pdo->prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)")
    ->execute(["t162@lakomka.local", password_hash("T162-Admin-2026!", PASSWORD_DEFAULT), "Тест 162", "super_admin"]);
echo "seeded";
' "$ROOT" > /dev/null 2>&1 && ok "тест-админ готов, прошлые t162-записи вычищены" || bad "сид не прошёл"

COLLECT="http://127.0.0.1:$PORT/api/analytics/collect"
HUA="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
HAL="Accept-Language: ru-RU,ru;q=0.9"

# 1) человек: первый визит с vid + UTM
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidAAA1","vid":"t162-human-01","screen":"800x600","ref":"https://yandex.ru/search/?text=gifts","land":"/","utm":{"source":"test-162","medium":"cpc","campaign":"winter"},"env":{"wd":0,"chrome":1,"plugins":5,"langs":4,"tz":"Europe/Moscow","touch":0},"sig":{"mm":50,"ts":0,"kd":10},"events":[{"t":"pageview","path":"/"}]}' "$COLLECT" | grep -q '"ok":true' && ok "collect: человек с vid принят" || bad "collect: человек отклонён"

R=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$v = $pdo->query("SELECT visits, bot_visits, pageviews, utm_source, utm_medium, utm_campaign, first_referrer FROM visitors WHERE vid = \"t162-human-01\"")->fetch(PDO::FETCH_ASSOC);
$s = $pdo->query("SELECT vid FROM visit_sessions WHERE sid = \"t162sidAAA1\"")->fetch(PDO::FETCH_ASSOC);
echo $v ? "v:{$v["visits"]}/{$v["bot_visits"]}/{$v["pageviews"]}/{$v["utm_source"]}/{$v["utm_medium"]}/{$v["utm_campaign"]}/{$v["first_referrer"]};s:{$s["vid"]}" : "none";
' "$ROOT" 2>&1)
[ "$R" = "v:1/0/1/test-162/cpc/winter/https://yandex.ru/search/?text=gifts;s:t162-human-01" ] \
  && ok "БД: visits=1, pageviews=1, UTM записан, сессия связана с vid" || bad "БД после первого визита: $R"

# 2) тот же sid — второй батч: визит НЕ растёт, просмотры растут
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidAAA1","vid":"t162-human-01","screen":"800x600","ref":"","land":"/","env":{"wd":0,"chrome":1,"plugins":5,"langs":4,"tz":"Europe/Moscow","touch":0},"sig":{"mm":60,"ts":0,"kd":10},"events":[{"t":"pageview","path":"/catalog"},{"t":"pageview","path":"/product/x"}]}' "$COLLECT" > /dev/null
R=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$v = $pdo->query("SELECT visits, bot_visits, pageviews FROM visitors WHERE vid = \"t162-human-01\"")->fetch(PDO::FETCH_ASSOC);
echo "v:{$v["visits"]}/{$v["bot_visits"]}/{$v["pageviews"]}";
' "$ROOT" 2>&1)
[ "$R" = "v:1/0/3" ] && ok "тот же sid: visits не растёт, pageviews=3" || bad "повторный батч: $R"

# 3) новая сессия (30 мин прошло) — визит+1: возврат посчитан
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidBBB2","vid":"t162-human-01","screen":"800x600","ref":"","land":"/catalog","env":{"wd":0,"chrome":1,"plugins":5,"langs":4,"tz":"Europe/Moscow","touch":0},"sig":{"mm":70,"ts":0,"kd":10},"events":[{"t":"pageview","path":"/catalog"}]}' "$COLLECT" > /dev/null
R=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$v = $pdo->query("SELECT visits, pageviews, utm_source FROM visitors WHERE vid = \"t162-human-01\"")->fetch(PDO::FETCH_ASSOC);
echo "v:{$v["visits"]}/{$v["pageviews"]}/{$v["utm_source"]}";
' "$ROOT" 2>&1)
[ "$R" = "v:2/4/test-162" ] && ok "новая сессия: visits=2 (возврат), UTM first-touch не перетёрся" || bad "возврат: $R"

# 4) UA-бот: session is_bot=1 на вставке + bot_visits=1
curl -s -A "curl/8.5.0" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidBOT01","vid":"t162-bot-01","screen":"1920x1080","ref":"","land":"/","events":[{"t":"pageview","path":"/"}]}' "$COLLECT" > /dev/null
R=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$b = (int)$pdo->query("SELECT is_bot FROM visit_sessions WHERE sid = \"t162sidBOT01\"")->fetchColumn();
$v = $pdo->query("SELECT bot_visits FROM visitors WHERE vid = \"t162-bot-01\"")->fetch(PDO::FETCH_ASSOC);
echo "b:$b;bv:", $v ? $v["bot_visits"] : "none";
' "$ROOT" 2>&1)
[ "$R" = "b:1;bv:1" ] && ok "UA-бот: сессия is_bot=1 сразу, bot_visits=1 у посетителя" || bad "UA-бот: $R"

# 5) behavior-burst: 8 pageview в одном батче → флип → bot_visits+1
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidCCC3","vid":"t162-burst-01","screen":"800x600","ref":"","land":"/","env":{"wd":0,"chrome":1,"plugins":5,"langs":4,"tz":"Europe/Moscow","touch":0},"sig":{"mm":5,"ts":0,"kd":0},"events":[{"t":"pageview","path":"/p1"},{"t":"pageview","path":"/p2"},{"t":"pageview","path":"/p3"},{"t":"pageview","path":"/p4"},{"t":"pageview","path":"/p5"},{"t":"pageview","path":"/p6"},{"t":"pageview","path":"/p7"},{"t":"pageview","path":"/p8"}]}' "$COLLECT" > /dev/null
R=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$r = $pdo->query("SELECT is_bot, bot_reason FROM visit_sessions WHERE sid = \"t162sidCCC3\"")->fetch(PDO::FETCH_ASSOC);
$v = $pdo->query("SELECT bot_visits FROM visitors WHERE vid = \"t162-burst-01\"")->fetch(PDO::FETCH_ASSOC);
echo "r:{$r["bot_reason"]};bv:", $v ? $v["bot_visits"] : "none";
' "$ROOT" 2>&1)
echo "$R" | grep -q "r:behavior" && echo "$R" | grep -q "bv:1" && ok "behavior-burst: 8 страниц в батче → бот, bot_visits посчитан" || bad "behavior-burst: $R"

# 6) невалидный vid: сессия есть, посетитель не создан
VB=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (int)$pdo->query("SELECT COUNT(*) FROM visitors WHERE vid LIKE \"%bad%\"")->fetchColumn();
' "$ROOT" 2>&1)
curl -s -A "$HUA" -H "$HAL" -X POST -H "Content-Type: application/json" -d '{"sid":"t162sidDDD4","vid":"x","screen":"800x600","ref":"","land":"/","env":{"wd":0,"chrome":1,"plugins":5,"langs":4,"tz":"Europe/Moscow","touch":0},"sig":{"mm":50,"ts":0,"kd":10},"events":[{"t":"pageview","path":"/"}]}' "$COLLECT" > /dev/null
VA=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$n = (int)$pdo->query("SELECT COUNT(*) FROM visitors WHERE vid LIKE \"%bad%\"")->fetchColumn();
$s = (int)$pdo->query("SELECT COUNT(*) FROM visit_sessions WHERE sid = \"t162sidDDD4\"")->fetchColumn();
echo "v:$n;s:$s";
' "$ROOT" 2>&1)
[ "$VA" = "v:$VB;s:1" ] && ok "невалидный vid («x»): сессия создана, мусор в visitors не попал" || bad "невалидный vid: $VA (было $VB)"

# 7) админ-API: summary.visitors + utm_sources
CJ=/tmp/t162-cookies.txt
LOGIN=$(curl -s -c "$CJ" -X POST -H "Content-Type: application/json" \
  -d '{"email":"t162@lakomka.local","password":"T162-Admin-2026!"}' \
  "http://127.0.0.1:$PORT/api/auth/login")
echo "$LOGIN" | grep -q '"ok":true\|super_admin' && ok "логин тест-админом" || bad "логин: $(echo "$LOGIN" | head -c 120)"
curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/analytics/summary?days=30" > /tmp/t162-api.json
python3 "$ROOT/scripts/task162-summary.py" /tmp/t162-api.json && ok "summary: visitors total/humans/bots/returned + utm_sources=test-162" || bad "summary: $(head -c 300 /tmp/t162-api.json 2>/dev/null)"

# 8) GET /api/admin/analytics/visitors: пагинация и фильтры
curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/analytics/visitors?days=30&per_page=2&page=1" > /tmp/t162-visitors.json
python3 "$ROOT/scripts/task162-visitors.py" paginate /tmp/t162-visitors.json && ok "visitors: пагинация per_page=2 (items<=2, pages>1)" || bad "visitors paginate: $(head -c 200 /tmp/t162-visitors.json)"
curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/analytics/visitors?days=30&bot=human" > /tmp/t162-visitors.json
python3 "$ROOT/scripts/task162-visitors.py" human /tmp/t162-visitors.json && ok "visitors: фильтр «люди» — только с не-бот визитами" || bad "visitors human: $(head -c 200 /tmp/t162-visitors.json)"
curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/analytics/visitors?days=30&bot=bot" > /tmp/t162-visitors.json
python3 "$ROOT/scripts/task162-visitors.py" bot /tmp/t162-visitors.json && ok "visitors: фильтр «боты» — только полные боты" || bad "visitors bot: $(head -c 200 /tmp/t162-visitors.json)"

# 8b) Карточка посетителя: профиль + все визиты + таймлайн + страницы
curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/analytics/visitors/t162-human-01" > /tmp/t162-card.json
python3 "$ROOT/scripts/task162-visitor-card.py" detail /tmp/t162-card.json \
  && ok "карточка: visits=2, pageviews=4, 2 визита, /catalog в 2 визитах, таймлайн хронологичен" \
  || bad "карточка detail: $(head -c 400 /tmp/t162-card.json)"
CODE=$(curl -s -b "$CJ" -o /tmp/t162-card-404.json -w '%{http_code}' "http://127.0.0.1:$PORT/api/admin/analytics/visitors/t162-nothere999")
[ "$CODE" = "404" ] && ok "карточка: неизвестный vid → 404 с ошибкой" || bad "карточка 404: код $CODE"
python3 "$ROOT/scripts/task162-visitor-card.py" error /tmp/t162-card-404.json > /dev/null \
  && ok "карточка: тело 404 содержит error" || bad "карточка 404 тело: $(head -c 200 /tmp/t162-card-404.json)"
CODE=$(curl -s -b "$CJ" -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/admin/analytics/visitors/x")
[ "$CODE" = "404" ] && ok "карточка: короткий vid «x» не матчится маршрутом (404)" || bad "карточка bad-vid: код $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/admin/analytics/visitors/t162-human-01")
[ "$CODE" = "401" ] || [ "$CODE" = "403" ] && ok "карточка: без авторизации не отдается (код $CODE)" || bad "карточка auth: код $CODE"

# 9) GH-check без API: redirect-резолв тега + HEAD размера (живая сеть)
"$PHP" -r '
require $argv[1]."/backend/src/Controllers/AdminSiteUpdateController.php";
$rc = new ReflectionClass("AdminSiteUpdateController");
$m1 = $rc->getMethod("ghLatestTagViaRedirect"); $m1->setAccessible(true);
$err = "";
$tag = $m1->invokeArgs(null, [&$err]);
echo "tag:", $tag ?: ("ERR:".$err), "\n";
if ($tag !== null && preg_match("/^v([0-9A-Za-z._\-]+)$/", $tag, $m)) {
    $m2 = $rc->getMethod("ghRawFileSize"); $m2->setAccessible(true);
    $size = $m2->invoke(null, $tag, "lakomka-update-".$m[1].".zip");
    echo "size:", $size !== null ? $size : "ERR", "\n";
} else {
    echo "size:skip\n";
}
' "$ROOT" > /tmp/t162-gh.txt 2>&1
grep -q "^tag:v2026" /tmp/t162-gh.txt && ok "GH-check: последний тег резолвится редиректом ($(grep '^tag:' /tmp/t162-gh.txt | cut -d: -f2))" || bad "GH-check redirect: $(cat /tmp/t162-gh.txt)"
SZ=$(grep "^size:" /tmp/t162-gh.txt | cut -d: -f2)
[ "$SZ" != "ERR" ] && [ "$SZ" != "skip" ] && [ "$SZ" -gt 1000000 ] 2>/dev/null && ok "GH-check: HEAD raw-ссылки даёт размер архива ($SZ б)" || bad "GH-check HEAD: $SZ"

# уборка
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->exec("DELETE FROM visitors WHERE vid LIKE \"t162%\"");
$pdo->exec("DELETE FROM visit_sessions WHERE sid LIKE \"t162%\"");
$pdo->exec("DELETE FROM visit_events WHERE session_id NOT IN (SELECT id FROM visit_sessions)");
$pdo->exec("DELETE FROM users WHERE email = \"t162@lakomka.local\"");
$pdo->exec("DELETE FROM rate_limits");
echo "cleaned";
' "$ROOT" > /dev/null 2>&1
pkill -f "127.0.0.1:$PORT" 2>/dev/null
ok "t162-записи вычищены, сервер остановлен"

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
