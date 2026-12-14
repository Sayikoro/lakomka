#!/bin/bash
# Task 169: статические проверки — tsc/eslint + маркеры хабаровского времени,
# зелёной подсветки заказов и живых таблиц аналитики.
set -u
cd "$(dirname "$0")/.."
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "  OK  $1"; }
bad() { FAIL=$((FAIL+1)); echo "  FAIL $1"; }

echo "── tsc + eslint ──"
npx tsc --noEmit >/dev/null 2>&1 && ok "tsc 0 ошибок" || bad "tsc упал"
npx eslint src/lib/stamps.ts src/app/admin/analytics/page.tsx src/app/admin/orders/page.tsx \
  src/app/admin/orders/view/page.tsx src/components/admin/UsersTable.tsx \
  src/components/admin/LoginAttemptsTab.tsx src/components/admin/AdminLogTab.tsx \
  src/components/admin/SecurityAdminTab.tsx src/components/admin/ProductsTable.tsx \
  src/components/admin/FilesManager.tsx src/components/admin/HealthTab.tsx \
  src/components/admin/SiteUpdateTab.tsx src/components/admin/MaintenanceTab.tsx \
  >/dev/null 2>&1 && ok "eslint 0 замечаний" || bad "eslint упал"

echo "── PHP lint ──"
PHP="$(command -v php 2>/dev/null || true)"
[ -z "$PHP" ] && [ -x "/home/z/my-project/.ztools/php" ] && PHP="/home/z/my-project/.ztools/php"
[ -z "$PHP" ] && [ -x "$(dirname "$(pwd)")/.ztools/php" ] && PHP="$(dirname "$(pwd)")/.ztools/php"
[ -z "$PHP" ] && { echo "  FAIL php не найден"; exit 1; }
for f in backend/public/index.php backend/src/Controllers/AdminAnalyticsController.php \
         backend/src/Controllers/OrderController.php backend/src/Controllers/AuthController.php \
         backend/src/Controllers/AdminOrdersController.php backend/src/Controllers/AdminDashboardController.php \
         backend/src/Controllers/AdminMaintenanceController.php backend/src/GeoIp.php backend/src/Health.php; do
  "$PHP" -l "$f" >/dev/null 2>&1 && ok "php -l $f" || bad "php -l $f"
done

echo "── маркеры: хабаровское время ──"
grep -q "date_default_timezone_set('Asia/Vladivostok')" backend/public/index.php \
  && ok "API: таймзона Asia/Vladivostok" || bad "нет date_default_timezone_set"
[ -f backend/migrations/016_khabarovsk_time.sql ] \
  && ok "миграция 016 существует" || bad "нет миграции 016"
[ "$(grep -c "UPDATE" backend/migrations/016_khabarovsk_time.sql)" = "10" ] \
  && ok "миграция 016: 10 колонок конвертируются" || bad "миграция 016: неожиданное число UPDATE"
grep -q "T00:00:00+10:00" backend/src/Controllers/AdminAnalyticsController.php \
  && ok "аналитика: границы периода +10:00" || bad "границы периода без +10:00"
grep -q "T00:00:00+10:00" backend/src/Controllers/AdminOrdersController.php \
  && ok "заказы: фильтр from/to +10:00" || bad "фильтр заказов без +10:00"
grep -q "T23:59:59+10:00" backend/src/Controllers/AdminDashboardController.php \
  && ok "график: границы дней +10:00" || bad "график без +10:00"
grep -q "date('c')" backend/src/Controllers/OrderController.php \
  && ok "заказы: created_at штампуется date('c')" || bad "заказ без явного created_at"
grep -q "Asia/Vladivostok" src/lib/stamps.ts \
  && ok "фронт: общий форматтер с SHOP_TZ" || bad "нет src/lib/stamps.ts"

echo "── маркеры: зелёная подсветка дошедших до заказа ──"
grep -q "o.visitor_vid = visit_sessions.vid" backend/src/Controllers/AdminAnalyticsController.php \
  && ok "API сессий: счётчик заказов по vid" || bad "sessions: нет связи с orders"
grep -q "o.visitor_vid = visitors.vid" backend/src/Controllers/AdminAnalyticsController.php \
  && ok "API посетителей: счётчик заказов по vid" || bad "visitors: нет связи с orders"
grep -q "'orders' => \$orders" backend/src/Controllers/AdminAnalyticsController.php \
  && ok "карточка посетителя: блок заказов в API" || bad "visitorDetail: нет orders"
grep -q "analytics-order-badge" src/app/admin/analytics/page.tsx \
  && ok "UI сессий: бейдж «Заказ: N»" || bad "sessions: нет бейджа заказа"
grep -q "analytics-visitor-orders-badge" src/app/admin/analytics/page.tsx \
  && ok "UI посетителей: бейдж заказа" || bad "visitors: нет бейджа"
grep -q "visitor-orders" src/app/admin/analytics/page.tsx \
  && ok "карточка: блок «Заказы этого посетителя»" || bad "карточка без блока заказов"
grep -q -- "--color-order-soft" src/app/globals.css \
  && ok "тема: зелёная подсветка для светлой и тёмной" || bad "нет var --color-order-soft"

echo "── маркеры: живые таблицы ──"
grep -q "no-store, max-age=0" backend/public/index.php \
  && ok "API: Cache-Control no-store" || bad "нет Cache-Control no-store"
grep -q "analytics-refresh" src/app/admin/analytics/page.tsx \
  && ok "кнопка «Обновить» обновляет и посетителей" || bad "нет analytics-refresh"
grep -q "30_000" src/app/admin/analytics/page.tsx \
  && ok "автообновление таблиц каждые 30 с" || bad "нет интервала автообновления"

echo "── анти-маркеры: старое поведение убрано ──"
grep -qE 'new Date\(it\.created_at \+ "Z"\)' src/components/admin/LoginAttemptsTab.tsx src/components/admin/AdminLogTab.tsx \
  && bad "остался хак «+Z» в журналах" || ok "хак «+Z» убран из журналов"
grep -q 'new Date(u.last_login_at + "Z")' src/components/admin/SecurityAdminTab.tsx \
  && bad "остался хак «+Z» в Security" || ok "хак «+Z» убран из Security"
grep -q "{o.created_at}" src/app/admin/orders/page.tsx \
  && bad "сырая дата в списке заказов" || ok "список заказов показывает хабаровское время"
grep -q "Создан: {order.created_at}" src/app/admin/orders/view/page.tsx \
  && bad "сырая дата в карточке заказа" || ok "карточка заказа показывает хабаровское время"

echo ""
echo "TESTS: PASS=$PASS FAIL=$FAIL"
[ "$FAIL" = 0 ] && echo "ALL GREEN" || exit 1
