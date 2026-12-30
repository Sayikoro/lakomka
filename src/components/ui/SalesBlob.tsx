"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/components/texts/TextsProvider";

/* ============================================================
   Task 183: блоб «продажи подарков закончились».

   Когда владелец закрыл сезон (Настройки → Витрина →
   «Продажи подарков завершены»), кнопки «В корзину» гаснут,
   но остаются кликабельными: вместо добавления в корзину
   из кнопки всплывает мягкий блоб-подсказка и через
   несколько секунд тает. Текст правится в «Текст на
   страницах» → ключ sales_closed_blob.

   useSalesBlob(): состояние видимости + pop() — показать
   блоб заново (узел снимается и ставется в следующем кадре,
   чтобы CSS-анимация перезапустилась при повторном клике).
   SalesBubble(): сам блоб — абсолютный, не ловит клики.
   ============================================================ */

/** Сколько миллисекунд блоб живёт на экране (анимация pop+hold+fade) */
const BLOB_LIFETIME_MS = 3200;

export function useSalesBlob() {
  const [visible, setVisible] = useState(false);
  const timer = useRef<number | null>(null);

  const pop = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    setVisible(false);
    /* Перезапуск анимации: снять узел и вернуть в следующем кадре —
       у блоба анимация с "both", повторный клик обязан играть с начала */
    window.requestAnimationFrame(() => {
      setVisible(true);
      timer.current = window.setTimeout(() => setVisible(false), BLOB_LIFETIME_MS);
    });
  }, []);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  return { visible, pop };
}

export function SalesBubble({ show }: { show: boolean }) {
  const t = useT();
  if (!show) return null;
  return (
    <span className="sales-blob" role="status" data-testid="sales-blob">
      {t("sales_closed_blob")}
    </span>
  );
}
