"use client";

/* Task 168 (п.47): защита несохранённых изменений — общий хук.
 *
 * ProductForm давно имеет собственный guard (Task 121: beforeunload +
 * черновик в localStorage), остальные формы — нет: закрытие вкладки или
 * F5 на форме настроек/пользователя/текстов молча теряло правки.
 *
 * Хук ставит beforeunload, пока active=true: браузер показывает штатное
 * подтверждение при закрытии вкладки, перезагрузке и переходе по внешним
 * ссылкам. Клиентскую навигацию по разделам админки (Link/router) хук
 * НЕ перехватывает сознательно: перехват next/navigation ломал бы
 * переход после сохранения и предпросмотр, а черновики форм всё равно
 * автосохраняются (ProductForm/UserForm, useFormDraft). */

import { useEffect, useRef } from "react";

export function useDirtyGuard(active: boolean): void {
  /* ref-зеркало флага: слушатель вешается один раз при монтировании и
   * читает актуальное значение на момент закрытия. Обновление — в эффекте:
   * запись ref в теле рендера запрещена (react-hooks/refs). */
  const activeRef = useRef(active);

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  useEffect(() => {
    const onLeave = (e: BeforeUnloadEvent) => {
      if (!activeRef.current) return;
      e.preventDefault();
      /* Legacy-свойство для Chrome: без returnValue диалог не показывается */
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, []);
}
