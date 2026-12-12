#!/bin/bash
# Task 161: (1) картинки туба «протекали» в чужие категории (владелец:
# «картинки из туб появляются в картинках категории игрушки»);
# (2) возможность скрывать категорию с витрины (пустую или любую —
# «принудительно отключать»), чтобы пропадала с главной и из фильтров.
#
# Причина (1): mock-data.ts — общий фолбэк fallbackImage был
# /brand/tuby.webp; им пользуются ВСЕ мок-товары и ВСЕ мок-категории,
# у которых нет своей иконки → любая категория без картинок в пуле
# (пустая, скрытые товары, недогруженные живые данные) показывала
# КАРТИНКУ ТУБА. Фикс: нейтральная заглушка /brand/category-placeholder.svg;
# у «Туб» остаётся честная иконка tuby.webp.
#
# Реализация (2):
#   - миграция 010: categories.is_hidden (0 = видна, 1 = скрыта);
#   - публичный /api/categories отдаёт только видимые → главная и
#     фильтры каталога теряют скрытую категорию сразу (живой fetch);
#   - /api/admin/categories — полный список + products_count;
#   - POST /api/admin/categories/{id} с is_hidden — тумблер (SEO-сохранение
#     без ключа is_hidden видимость НЕ трогает), лог category.visibility;
#   - админка: панель «SEO категорий» — бейджи «нет подарков»/«скрыта» и
#     кнопка «скрыть/показать» одной строкой; ProductsTable/ProductForm —
#     полный справочник из админ-эндпоинта; витрина: скрытая категория
#     (лендинг и ?category=slug) — честный «раздел недоступен», не весь каталог.
#
# Состав:
#  1. php -l, tsc, eslint.
#  2. Маркеры фикса/фичи в коде + существование ассета и миграции.
#  3. Юнит: миграция + SQL-семантика на временной базе.
#  4. Живой dev-сервер :8011: миграция на dev-БД, публичный/админ API,
#     тумблер туда-обратно, независимость SEO-сохранения, AdminLog.
#  5. E2E интерфейса — отдельно: task161-e2e.sh (стенд :8099).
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
for f in backend/src/Controllers/AdminCategoriesController.php backend/public/index.php; do
  "$PHP" -l "$f" > /dev/null 2>&1 && ok "php -l $(basename "$f")" || bad "php -l $(basename "$f")"
done
if ./node_modules/.bin/tsc --noEmit > /tmp/tsc161.log 2>&1; then
  ok "tsc --noEmit без ошибок"
else
  bad "tsc --noEmit: $(head -3 /tmp/tsc161.log)"
fi
if ./node_modules/.bin/eslint src/components/admin/CategoriesSeo.tsx src/components/admin/ProductsTable.tsx src/components/admin/ProductForm.tsx "src/app/(shop)/catalog/CatalogClient.tsx" src/lib/mock-data.ts src/lib/page-texts.ts > /tmp/eslint161.log 2>&1; then
  ok "eslint изменённых файлов без замечаний"
else
  bad "eslint: $(head -3 /tmp/eslint161.log)"
fi

echo "── 2. Маркеры фикса и фичи ──"
M="src/lib/mock-data.ts"
grep -q 'const fallbackImage = "/brand/category-placeholder.svg";' "$M" \
  && ok "mock-data: общий фолбэк — нейтральная заглушка (не туб)" || bad "mock-data: fallbackImage не заменён"
! grep -q 'const fallbackImage = "/brand/tuby.webp";' "$M" \
  && ok "mock-data: туб больше не общий фолбэк" || bad "mock-data: туб всё ещё общий фолбэк"
grep -q '{ slug: "tuby",.*imageUrl: "/brand/tuby.webp" }' "$M" \
  && ok "mock-data: у «Туб» осталась своя честная иконка" || bad "mock-data: иконка тубов потеряна"
[ -f public/brand/category-placeholder.svg ] \
  && ok "ассет заглушки существует (public/brand/category-placeholder.svg)" || bad "нет файла заглушки"
grep -q "Task 161" public/brand/category-placeholder.svg && grep -q "<svg xmlns" public/brand/category-placeholder.svg \
  && ok "заглушка — валидный SVG с комментарием Task 161" || bad "SVG заглушки неожиданный"

C="backend/src/Controllers/AdminCategoriesController.php"
grep -q "c.is_hidden," "$C" && grep -q "products_count" "$C" \
  && ok "админ-API: список с is_hidden и products_count" || bad "админ-API: нет is_hidden/products_count"
grep -q "array_key_exists('is_hidden', \$data)" "$C" \
  && ok "админ-API: видимость меняется только при явном is_hidden (SEO-сохранение не задевает)" || bad "админ-API: нет гейта is_hidden"
grep -q "'category.visibility'" "$C" \
  && ok "админ-API: смена видимости пишется в журнал" || bad "админ-API: нет category.visibility в логе"

I="backend/public/index.php"
grep -q "WHERE is_hidden = 0 ORDER BY sort_order" "$I" \
  && ok "публичный /api/categories: скрытые категории не отдаются" || bad "публичный /api/categories не фильтрует скрытые"

[ -f backend/migrations/010_categories_visibility.sql ] \
  && grep -q "ALTER TABLE categories ADD COLUMN is_hidden" backend/migrations/010_categories_visibility.sql \
  && ok "миграция 010: categories.is_hidden" || bad "миграция 010 отсутствует/битая"

S="src/components/admin/CategoriesSeo.tsx"
grep -q 'data-testid={`cat-visibility-${c.slug}`}' "$S" \
  && ok "админка: тумблер видимости в строке категории" || bad "админка: нет тумблера видимости"
grep -q 'data-testid={`cat-empty-badge-${c.slug}`}' "$S" \
  && ok "админка: бейдж «нет подарков» у пустых категорий" || bad "админка: нет бейджа пустой категории"
grep -q 'data-testid={`cat-hidden-badge-${c.slug}`}' "$S" \
  && ok "админка: бейдж «скрыта»" || bad "админка: нет бейджа «скрыта»"
grep -q "is_hidden: (c.is_hidden ?? 0) === 1 ? 0 : 1" "$S" \
  && ok "админка: тумблер шлёт ТОЛЬКО is_hidden" || bad "админка: тумблер шлёт лишнее"
grep -q "e.stopPropagation();" "$S" \
  && ok "админка: клик по тумблеру не раскрывает SEO-редактор" || bad "админка: тумблер без stopPropagation"

T="src/components/admin/ProductsTable.tsx"
grep -q 'fetch(`${apiUrl}/admin/categories`, { credentials: "include"' "$T" \
  && ok "таблица товаров: справочник из админ-эндпоинта (скрытые видны)" || bad "таблица: всё ещё публичный справочник"
grep -q '(c.is_hidden ?? 0) === 1 ? "opacity-60 " : ""' "$T" \
  && ok "таблица: скрытая категория приглушена в плитках" || bad "таблица: скрытая категория не помечена"

F="src/components/admin/ProductForm.tsx"
grep -q 'fetch(`${api}/admin/categories`, { credentials: "include"' "$F" \
  && ok "форма товара: категории из админ-эндпоинта (в скрытую можно назначать)" || bad "форма товара: публичный справочник"

K="src/app/(shop)/catalog/CatalogClient.tsx"
grep -q 'const categoryMissing = category !== "all" && selectedCategory === null;' "$K" \
  && ok "витрина: активный фильтр без категории в справочнике = missing" || bad "витрина: нет categoryMissing"
grep -q "if (categoryMissing) return \[\];" "$K" \
  && ok "витрина: скрытая категория даёт пустой список (не весь каталог)" || bad "витрина: missing не фильтрует"
grep -q 't("catalog_category_missing")' "$K" \
  && ok "витрина: отдельный текст «раздел недоступен»" || bad "витрина: нет текста missing"

P="src/lib/page-texts.ts"
grep -q 'key: "catalog_category_missing"' "$P" \
  && ok "текст catalog_category_missing в реестре (редактируется в админке)" || bad "ключ catalog_category_missing не зарегистрирован"

echo "── 3. Юнит: миграция + SQL-семантика на временной базе ──"
TMPDB=$(mktemp /tmp/t161-XXXXXX.sqlite)
"$PHP" -r '
require $argv[1]."/backend/src/DbMigrations.php";
$pdo = new PDO("sqlite:".$argv[2]);
$pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
$pdo->exec("CREATE TABLE categories (id INTEGER PRIMARY KEY, slug TEXT, name TEXT, sort_order INTEGER, meta_title TEXT DEFAULT \"\", meta_description TEXT DEFAULT \"\", seo_text TEXT DEFAULT \"\")");
$pdo->exec("CREATE TABLE products (id INTEGER PRIMARY KEY, category_id INTEGER, deleted_at TEXT)");
// миграция 010 — тем же файлом, что и продакшен
$sql = file_get_contents($argv[1]."/backend/migrations/010_categories_visibility.sql");
$pdo->exec($sql);
echo "migrated:", (int)in_array("is_hidden", array_map(fn($c) => $c["name"], $pdo->query("PRAGMA table_info(categories)")->fetchAll())), "\n";
$in = $pdo->prepare("INSERT INTO categories (id, slug, name, sort_order) VALUES (?,?,?,?)");
$in->execute([1, "zhest", "Жесть", 3]);
$in->execute([2, "tuby", "Тубы", 8]);
$pi = $pdo->prepare("INSERT INTO products (category_id, deleted_at) VALUES (?, NULL)");
$pi->execute([1]); $pi->execute([1]);
// публичный фильтр как в index.php
$q = $pdo->prepare("SELECT COUNT(*) FROM categories WHERE is_hidden = 0");
$q->execute(); echo "visible_all:", $q->fetchColumn(), "\n";
$pdo->prepare("UPDATE categories SET is_hidden = 1 WHERE id = 1")->execute();
$q->execute(); echo "visible_after_hide:", $q->fetchColumn(), "\n";
// products_count как в AdminCategoriesController::list
$q = $pdo->prepare("SELECT (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.deleted_at IS NULL) AS products_count FROM categories c WHERE c.id = 1");
$q->execute(); echo "products_count:", $q->fetchColumn(), "\n";
' "$ROOT" "$TMPDB" > /tmp/t161-unit.txt 2>&1
u(){ grep -q "^$1:$2$" /tmp/t161-unit.txt && ok "$3" || bad "$3 (см. /tmp/t161-unit.txt: $(grep "^$1:" /tmp/t161-unit.txt))"; }
u migrated 1 "миграция 010 добавляет categories.is_hidden"
u visible_all 2 "до скрытия публичный справочник видит обе категории"
u visible_after_hide 1 "после скрытия «Жести» публичный справочник отдаёт 1 категорию"
u products_count 2 "products_count считает только неудалённые товары"
rm -f "$TMPDB"

echo "── 4. Живой dev-сервер :8011 — миграция dev-БД + тумблер туда-обратно ──"
PORT=8011
export PHP_CLI_SERVER_WORKERS=8
pkill -f "127.0.0.1:$PORT" 2>/dev/null; sleep 0.5
( cd "$ROOT/backend" && setsid "$PHP" -S 127.0.0.1:$PORT -t public >/tmp/t161-devsrv.log 2>&1 & )
# первый запрос триггерит DbMigrations (как на продакшене — «структуру поднимает код при первом запросе»)
for i in $(seq 1 30); do curl -s "http://127.0.0.1:$PORT/api/health" 2>/dev/null | grep -q ok && break; sleep 0.3; done
curl -s "http://127.0.0.1:$PORT/api/health" | grep -q ok && ok "dev-сервер :$PORT поднялся" || { echo "  FAIL dev-сервер не поднялся (см. /tmp/t161-devsrv.log)"; pkill -f "127.0.0.1:$PORT"; exit 1; }

HID=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$cols = array_map(fn($c) => $c["name"], $pdo->query("PRAGMA table_info(categories)")->fetchAll());
echo in_array("is_hidden", $cols) ? "yes" : "no";
' "$ROOT" 2>&1)
[ "$HID" = "yes" ] && ok "dev-БД: миграция применилась (categories.is_hidden существует)" || bad "dev-БД: is_hidden не появилась ($HID)"

SEED=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->prepare("DELETE FROM users WHERE email = ?")->execute(["t161@lakomka.local"]);
$pdo->prepare("INSERT INTO users (email, password_hash, name, role) VALUES (?, ?, ?, ?)")
    ->execute(["t161@lakomka.local", password_hash("T161-Admin-2026!", PASSWORD_DEFAULT), "Тест 161", "super_admin"]);
$pdo->prepare("UPDATE categories SET is_hidden = 0")->execute(); // исходное: всё видно
echo "seeded";
' "$ROOT" 2>&1)
echo "$SEED" | grep -q seeded && ok "тест-админ готов, все категории видимы" || bad "сид: $SEED"

CJ=/tmp/t161-cookies.txt
LOGIN=$(curl -s -c "$CJ" -X POST -H "Content-Type: application/json" \
  -d '{"email":"t161@lakomka.local","password":"T161-Admin-2026!"}' \
  "http://127.0.0.1:$PORT/api/auth/login")
echo "$LOGIN" | grep -q '"ok":true\|super_admin' && ok "логин тест-админом" || bad "логин: $(echo "$LOGIN" | head -c 120)"

pub_slugs(){ curl -s "http://127.0.0.1:$PORT/api/categories" | python3 -c "import json,sys; print(' '.join(c['slug'] for c in (json.load(sys.stdin).get('data') or [])))"; }

P0=$(pub_slugs)
echo "$P0" | grep -qw zhest && echo "$P0" | grep -qw tuby && ok "публичный справочник: до скрытия есть zhest и tuby" || bad "публичный справочник: $P0"

# админ-список: is_hidden + products_count
A=$(curl -s -b "$CJ" "http://127.0.0.1:$PORT/api/admin/categories")
echo "$A" | python3 -c "
import json,sys
rows=json.load(sys.stdin)['data']
ks=rows[0].keys()
assert 'is_hidden' in ks and 'products_count' in ks, ks
z=[r for r in rows if r['slug']=='zhest'][0]
assert z['products_count']>0, z
t=[r for r in rows if r['slug']=='tuby'][0]
assert t['products_count']==0, t
print('admin_ok')" | grep -q admin_ok && ok "админ-список: is_hidden + products_count (у «Туб» — 0)" || bad "админ-список: $A | head -c 200"

# скрываем zhest тумблером
curl -s -b "$CJ" -X POST -H "Content-Type: application/json" -d '{"is_hidden": 1}' \
  "http://127.0.0.1:$PORT/api/admin/categories/3" > /dev/null
P1=$(pub_slugs)
! echo "$P1" | grep -qw zhest && ok "после «скрыть»: zhest пропал из публичного справочника (главная и фильтры)" || bad "zhest всё ещё публичный: $P1"
echo "$P1" | grep -qw tuby && ok "остальные категории на месте (скрылась только выбранная)" || bad "сломался весь справочник: $P1"

# SEO-сохранение БЕЗ is_hidden не меняет видимость
curl -s -b "$CJ" -X POST -H "Content-Type: application/json" -d '{"meta_title":"Жесть — упаковка","meta_description":"","seo_text":""}' \
  "http://127.0.0.1:$PORT/api/admin/categories/3" > /dev/null
ST=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
echo (int)$pdo->query("SELECT is_hidden FROM categories WHERE id = 3")->fetchColumn();
' "$ROOT" 2>&1)
[ "$ST" = "1" ] && ok "SEO-сохранение не сбрасывает скрытие (is_hidden остался 1)" || bad "SEO-сохранение затёрло видимость (is_hidden=$ST)"

# админ-список подтверждает скрытие, витринный API — тоже по прямому запросу
PC=$(curl -s "http://127.0.0.1:$PORT/api/products" | python3 -c "
import json,sys
rows=json.load(sys.stdin)['data']
print('zhest_in_products' if any((p.get('category_id')==3) for p in rows) else 'no_zhest')")
[ "$PC" = "zhest_in_products" ] && ok "товары скрытой категории продолжают жить в каталоге (скрывается навигация, не товары)" || bad "товары скрытой категории пропали из /api/products"

# возвращаем
curl -s -b "$CJ" -X POST -H "Content-Type: application/json" -d '{"is_hidden": 0}' \
  "http://127.0.0.1:$PORT/api/admin/categories/3" > /dev/null
P2=$(pub_slugs)
echo "$P2" | grep -qw zhest && ok "после «показать»: zhest вернулся на витрину" || bad "zhest не вернулся: $P2"

LG=$("$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$n = $pdo->query("SELECT COUNT(*) FROM admin_log WHERE action = \"category.visibility\"")->fetchColumn();
echo (int)$n;
' "$ROOT" 2>&1)
[ "$LG" -ge 2 ] && ok "журнал: category.visibility записан (${LG}×)" || bad "журнал: category.visibility=$LG"

# уборка
"$PHP" -r '
require $argv[1]."/backend/src/Database.php";
$pdo = Database::get();
$pdo->prepare("UPDATE categories SET is_hidden = 0")->execute();
$pdo->prepare("DELETE FROM users WHERE email = ?")->execute(["t161@lakomka.local"]);
echo "cleaned";
' "$ROOT" > /dev/null 2>&1
pkill -f "127.0.0.1:$PORT" 2>/dev/null
ok "видимости сброшены, тест-админ вычищен, сервер остановлен"

echo ""
echo "ИТОГО: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = "0" ]
