/* ============================================================
   Task 174: эффект появления попапов.
   Один эффект на весь сайт — выбирается в админке (Настройки →
   «Появление попапов», радио-список), хранится в settings
   (ключ popup_effect), класс fx-pop-<key> ставится на <html>:
   server-side (запечённый HTML) + клиентский PopupFx обновляет
   без пересборки. CSS-анимации — в globals.css (lk-pop-panel).
   ============================================================ */

export const POPUP_FX_KEYS = [
  "none",
  "gum",
  "zoom",
  "fade",
  "slideup",
  "flip",
  "swing",
  "elastic",
  "jelly",
  "roll",
  "drop",
  "candy",
] as const;

export type PopupFx = (typeof POPUP_FX_KEYS)[number];

/** Эффект по умолчанию — «Жвачка» (просил владелец, Task 174) */
export const DEFAULT_POPUP_FX: PopupFx = "gum";

/** Подписи для радио-списка в админке (name + что делает) */
export const POPUP_FX_OPTIONS: ReadonlyArray<{
  key: PopupFx;
  name: string;
  hint: string;
}> = [
  { key: "none", name: "Без анимации", hint: "Окно появляется сразу, без эффекта" },
  { key: "gum", name: "Жвачка", hint: "Сжимается-тянется, как жвачка, и встаёт на место" },
  { key: "zoom", name: "Приближение", hint: "Простое плавное увеличение" },
  { key: "fade", name: "Растворение", hint: "Мягкое проявление из прозрачности" },
  { key: "slideup", name: "Выезд снизу", hint: "Поднимается снизу вверх" },
  { key: "flip", name: "Переворот", hint: "Объёмный 3D-флип сверху" },
  { key: "swing", name: "Маятник", hint: "Качается на «верёвочке» и успокаивается" },
  { key: "elastic", name: "Пружина", hint: "Пружинящий разгон с перелётом" },
  { key: "jelly", name: "Желе", hint: "Дрожит, как желе, и застывает" },
  { key: "roll", name: "Выкат", hint: "Выкатывается из угла с поворотом" },
  { key: "drop", name: "Падение", hint: "Падает сверху и приседает" },
  { key: "candy", name: "Конфетти", hint: "Весёлый «щёлк» с поворотом, как хлопушка" },
];

/** Строгий парсер: неизвестное/пустое значение → дефолт (витрина не деградирует) */
export function parsePopupFx(v: unknown): PopupFx {
  return POPUP_FX_KEYS.includes(v as PopupFx) ? (v as PopupFx) : DEFAULT_POPUP_FX;
}

/** CSS-класс на <html> для ключа */
export function popupFxClass(key: PopupFx): string {
  return `fx-pop-${key}`;
}

/** Все возможные классы (для чистки перед установкой нового) */
export const POPUP_FX_CLASSES: ReadonlyArray<string> = POPUP_FX_KEYS.map(popupFxClass);
