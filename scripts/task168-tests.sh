#!/bin/bash
# Task 168 tests: статические проверки + маркеры фич (палитра Ctrl+K,
# хоткеи j/k/Enter, dirty-guard, тёмная тема).
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
PASS=0; FAIL=0
ok()  { PASS=$((PASS+1)); echo "  OK  $1"; }
bad() { FAIL=$((FAIL+1)); echo "  FAIL $1"; }
has() { grep -q "$2" "$1" && ok "$3" || bad "$3 (нет «$2» в $1)"; }

echo "── 1. tsc + eslint ──"
npx tsc --noEmit > /tmp/t168-tsc.log 2>&1 && ok "tsc 0" || bad "tsc: $(tail -3 /tmp/t168-tsc.log)"
FILES="src/components/admin/GlobalSearch.tsx src/components/admin/useDirtyGuard.ts src/components/admin/UserForm.tsx src/components/admin/SettingsForm.tsx src/components/admin/PageTextsEditor.tsx src/components/admin/UsersTable.tsx src/app/admin/orders/page.tsx"
npx eslint $FILES > /tmp/t168-eslint.log 2>&1 && ok "eslint 0 (7 файлов)" || bad "eslint: $(tail -5 /tmp/t168-eslint.log)"

echo "── 2. Палитра команд (п.44) ──"
G=src/components/admin/GlobalSearch.tsx
has $G 'e.key.toLowerCase() === "k"' "Ctrl/Cmd+K перехватывается"
has $G 'e.key === "/"' "слэш «/» открывает палитру"
has $G 'isTypingTarget' "в полях ввода «/» печатается, а не открывает палитру"
has $G 'palette-jump-order' "прямой переход «заказ N»/«#N»"
has $G 'palette-jump-product' "прямой переход «товар N»"
has $G 'palette-new-product' "быстрое действие «Новый товар»"
has $G 'palette-new-user' "быстрое действие «Новый пользователь»"
has $G 'ArrowDown' "стрелка вниз по палитре"
has $G 'data-palette-active' "активная строка палитры подсвечивается"
has $G 'scrollIntoView' "активная строка подскролливается"
has $G 'palette-footer' "футер с подсказками клавиш"
has $G 'role === null || !item.roles.includes(role)' "быстрые действия фильтруются по роли"
grep -q '↑↓ — по списку' $G && ok "подсказка ↑↓/Enter/Esc в футере" || bad "подсказки клавиш нет"

echo "── 3. Хоткеи списков (п.45) ──"
O=src/app/admin/orders/page.tsx
U=src/components/admin/UsersTable.tsx
has $O '"j" || e.key === "k"' "заказы: j/k"
has $O 'router.push(`/admin/orders/view?id=' "заказы: Enter открывает заказ"
has $O 'orders-cursor' "заказы: подсветка строки"
has $O 'scrollIntoView({ block: "nearest" })' "заказы: подскролл к строке"
has $O 'tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT"' "заказы: клавиши не мешают вводу"
has $U '"j" || e.key === "k"' "пользователи: j/k"
has $U '/admin/users/edit?id=' "пользователи: Enter открывает редактора"
has $U 'users-cursor' "пользователи: подсветка строки"

echo "── 4. Dirty-guard (п.47) ──"
D=src/components/admin/useDirtyGuard.ts
has $D 'beforeunload' "хук ставит beforeunload"
has $D 'returnValue' "Chrome-совместимость (returnValue)"
has $D 'activeRef.current = active' "флаг обновляется в эффекте (react-hooks/refs)"
has src/components/admin/UserForm.tsx 'useDirtyGuard(dirty)' "UserForm под защитой"
has src/components/admin/SettingsForm.tsx 'useDirtyGuard(dirty)' "SettingsForm под защитой"
has src/components/admin/PageTextsEditor.tsx 'useDirtyGuard(dirty.size > 0)' "PageTextsEditor под защитой"
has src/components/admin/SettingsForm.tsx 'setFormBaseline(JSON.stringify(savedForm))' "SettingsForm: baseline после сохранения"
grep -q 'beforeunload' src/components/admin/ProductForm.tsx && ok "ProductForm: свой guard на месте (не трогали)" || bad "ProductForm потерял guard"

echo "── 5. Тёмная тема (п.43, Task 121) не сломана ──"
has src/components/admin/ThemeToggle.tsx 'data-admin-theme' "переключатель темы на месте"
grep -q 'html\[data-admin-theme="dark"\]' src/app/globals.css && ok "переменные тёмной темы в globals.css" || bad "тёмная тема пропала из CSS"
has $O 'var(--color-bg-soft)' "подсветка курсора перекрашивается темой (CSS-переменные)"

echo "── 6. Старый глобальный поиск не потерял функции ──"
has $G '/admin/search?q=' "API-поиск прежний"
grep -q 'setTimeout(() => void doSearch(q), 300)' $G && ok "debounce 300 мс сохранён" || bad "debounce потерян"

echo
[ $FAIL -eq 0 ] && echo "TASK168-TESTS OK ($PASS)" || echo "TASK168-TESTS FAIL ($FAIL failed / $PASS passed)"
exit $([ $FAIL -eq 0 ] && echo 0 || echo 1)
