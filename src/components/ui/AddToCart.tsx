"use client";

import { useEffect, useState } from "react";
import { useCart } from "@/store/cart";
import { useSalesGate, salesGateInit } from "@/store/sales-gate";
import { useSalesBlob, SalesBubble } from "@/components/ui/SalesBlob";
import { useT } from "@/components/texts/TextsProvider";
import type { Product } from "@/lib/types";
import { QtyInput } from "@/components/ui/QtyInput";

interface Props {
  product: Product;
}

export function AddToCart({ product }: Props) {
  const add = useCart((s) => s.add);
  const t = useT();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  /* Task 183: сезон закрыт? Живой флаг с /api/settings/public (см. sales-gate) */
  const salesOff = useSalesGate((s) => s.disabled);
  useEffect(() => {
    salesGateInit();
  }, []);
  /* Блоб «продажи закончились» — всплывает из кнопки вместо добавления */
  const { visible: blobVisible, pop: blobPop } = useSalesBlob();

  function handleAdd() {
    /* Task 183: сезон закрыт — кнопка гаснет, но клик не уходит в пустоту:
       из неё всплывает блоб с сообщением о завершении продаж */
    if (salesOff) {
      blobPop();
      return;
    }
    add(product, qty);
    setAdded(true);
    setTimeout(() => setAdded(false), 1500);
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="inline-flex items-center rounded-[var(--radius-btn)] border border-[var(--color-border)]">
        <button
          type="button"
          onClick={() => setQty((q) => Math.max(1, q - 1))}
          className="h-10 w-10 rounded-l-full text-lg text-[var(--color-primary)] hover:bg-[var(--color-bg-soft)]"
          aria-label="Уменьшить количество"
        >
          −
        </button>
        {/* Task 154: количество можно ввести с клавиатуры, не только стрелками */}
        <QtyInput
          value={qty}
          onCommit={setQty}
          className="h-10 w-10 font-medium"
        />
        <button
          type="button"
          onClick={() => setQty((q) => q + 1)}
          className="h-10 w-10 rounded-r-full text-lg text-[var(--color-primary)] hover:bg-[var(--color-bg-soft)]"
          aria-label="Увеличить количество"
        >
          +
        </button>
      </div>

      {/* Task 183: при закрытом сезоне кнопка видна, но затемнена;
          клик всплывает блобом «продажи закончились» из кнопки */}
      <span className="relative inline-flex">
        <button
          type="button"
          onClick={handleAdd}
          aria-disabled={salesOff || undefined}
          title={salesOff ? t("sales_closed_blob") : undefined}
          className={`rounded-[var(--radius-btn)] px-6 py-3 font-medium text-white transition ${
            salesOff
              ? "sales-off-btn bg-[var(--color-primary)]"
              : "bg-[var(--color-primary)] hover:bg-[var(--color-primary-hover)] active:scale-95"
          }`}
        >
          {added ? t("product_added") : t("product_add")}
        </button>
        <SalesBubble show={blobVisible} />
      </span>
    </div>
  );
}
