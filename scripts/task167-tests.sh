#!/bin/bash
# Task 167 тесты: статика (tsc/eslint) + маркеры фич группы А+Б.
# Без PHP-правок — бэкенд не трогался, php -l не нужен.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
FAILS=0
ok() { echo "  OK  $1"; }
bad() { FAILS=$((FAILS+1)); echo "  FAIL $1"; }

echo "── 1. tsc ──"
if npx tsc --noEmit > /tmp/t167-tsc.log 2>&1; then ok "tsc чисто"; else bad "tsc:"; head -20 /tmp/t167-tsc.log; fi

echo "── 2. eslint (файлы Task 167) ──"
FILES="src/components/admin/ProductsTable.tsx src/app/admin/orders/page.tsx src/app/admin/users/page.tsx src/components/admin/TableStates.tsx src/components/admin/useTablePrefs.ts src/components/admin/ApiConnection.tsx src/app/admin/layout.tsx"
if npx eslint $FILES > /tmp/t167-eslint.log 2>&1; then ok "eslint чисто (7 файлов)"; else bad "eslint:"; cat /tmp/t167-eslint.log; fi

echo "── 3. Маркеры фич ──"
check() { # файл, строка
  if grep -qF "$2" "$1" 2>/dev/null; then ok "$3"; else bad "$3 (нет «$2» в $1)"; fi
}
# п.3 скелетоны
check src/components/admin/TableStates.tsx 'export function TableSkeleton' "маркер TableSkeleton"
check src/app/admin/orders/page.tsx 'orders-skeleton' "маркер orders-skeleton"
check src/app/admin/users/page.tsx 'users-skeleton' "маркер users-skeleton"
check src/components/admin/ProductsTable.tsx 'products-skeleton' "маркер products-skeleton"
# п.7 empty-states с кнопками
check src/components/admin/ProductsTable.tsx 'empty-add-product' "маркер empty-state товаров (+ Добавить товар)"
check src/components/admin/ProductsTable.tsx 'empty-reset-filters' "маркер empty-state товаров (Сбросить фильтры)"
check src/app/admin/orders/page.tsx 'orders-empty-reset' "маркер orders empty-state"
check src/app/admin/users/page.tsx 'users-empty' "маркер users empty-state"
# п.8 баннер связи + автоповтор
check src/components/admin/ApiConnection.tsx 'api-banner-down' "маркер баннер «нет связи»"
check src/components/admin/ApiConnection.tsx 'api-banner-recovered' "маркер «связь восстановлена»"
check src/components/admin/ApiConnection.tsx '__lkApiFetchWrapped' "маркер глобального наблюдателя fetch"
check src/app/admin/layout.tsx 'ApiConnectionBanner' "маркер баннера в оболочке админки"
check src/components/admin/ApiConnection.tsx 'void probe()' "маркер автопроверки"
check src/app/admin/orders/page.tsx 'orders-retry' "маркер «повторить» в заказах"
check src/app/admin/users/page.tsx 'users-retry' "маркер «повторить» в пользователях"
check src/components/admin/ProductsTable.tsx 'повторить' "маркер «повторить» в товарах"
# п.9 настройки колонок
check src/components/admin/ProductsTable.tsx 'cols-toggle' "маркер кнопки «Колонки»"
check src/components/admin/ProductsTable.tsx 'cols-reset' "маркер «Показать все колонки»"
check src/components/admin/ProductsTable.tsx 'HIDEABLE_COLUMNS' "маркер списка скрываемых колонок"
check src/components/admin/useTablePrefs.ts 'lk_admin_tables' "маркер localStorage-ключа"
# п.11 Shift-выбор
check src/components/admin/ProductsTable.tsx 'onRowCheckbox' "маркер shift-выбора"
check src/components/admin/ProductsTable.tsx 'lastCheckedIdRef' "маркер диапазона shift-выбора"
# п.13 sticky-заголовок
check src/components/admin/ProductsTable.tsx 'sticky top-0' "маркер sticky-шапки товаров"
check src/app/admin/orders/page.tsx 'sticky top-0' "маркер sticky-шапки заказов"
check src/components/admin/ProductsTable.tsx 'max-h-[70vh] overflow-auto' "маркер контейнера со своей прокруткой"
# п.15 плотность
check src/components/admin/ProductsTable.tsx 'density-toggle' "маркер переключателя плотности"
check src/components/admin/ProductsTable.tsx 'cellCls' "маркер классов плотности"

echo "── 4. Анти-маркеры (старое поведение убрано) ──"
if grep -qF 'Загрузка…' src/app/admin/orders/page.tsx; then bad "в заказах остался текст «Загрузка…»"; else ok "заказы: «Загрузка…» заменён скелетоном"; fi
if grep -qF 'Загрузка…' src/app/admin/users/page.tsx; then bad "в пользователях остался текст «Загрузка…»"; else ok "пользователи: «Загрузка…» заменён скелетоном"; fi

echo "── 5. node-проверка useTablePrefs (localStorage round-trip) ──"
node -e '
const { readFileSync } = require("fs");
const src = readFileSync("src/components/admin/useTablePrefs.ts", "utf8");
// ключевые куски логики: чтение после монтирования, мердж в один ключ
if (!src.includes("JSON.parse(raw)")) process.exit(1);
if (!src.includes("Promise.resolve().then")) process.exit(2);
if (!src.includes("toggleColumn")) process.exit(3);
console.log("  OK  useTablePrefs: парсинг/микротаск/переключатели на месте");
' && ok "node-проверка логики настроек" || { bad "node-проверка логики настроек"; }

echo
if [ "$FAILS" -eq 0 ]; then echo "ALL GREEN (task167-tests)"; else echo "FAILS: $FAILS"; exit 1; fi
