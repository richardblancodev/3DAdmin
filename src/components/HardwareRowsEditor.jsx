import { useMemo } from "react";
import { AlertTriangle, Plus, Trash2, Wrench } from "lucide-react";
import { useI18n } from "../i18n";
import {
  formatCurrency,
  getCurrencyLocale,
  nonNegativeNumber,
} from "../utils/business";

let hardwareRowCounter = 0;

export function createEmptyHardwareRow(id) {
  hardwareRowCounter += 1;
  return {
    id: id ?? `hardware-row-${hardwareRowCounter}`,
    hardware_item_id: "",
    quantity: "",
  };
}

export default function HardwareRowsEditor({
  rows,
  hardwareItems,
  quantity = 1,
  inputMode = "per_order",
  currencyCode = "COP",
  locale = null,
  onAddRow,
  onUpdateRow,
  onRemoveRow,
  showStockWarning = true,
}) {
  const { lang, t } = useI18n();
  const effectiveLocale = getCurrencyLocale(currencyCode, locale);
  const numberFmt = useMemo(
    () => new Intl.NumberFormat(effectiveLocale, { maximumFractionDigits: 2 }),
    [effectiveLocale],
  );
  const safeQuantity = Math.max(1, Math.floor(nonNegativeNumber(quantity) || 1));
  const isPerOrder = inputMode === "per_order";
  const itemsById = useMemo(
    () => new Map(hardwareItems.map((item) => [item.id, item])),
    [hardwareItems],
  );

  const itemUsage = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      if (!row.hardware_item_id) continue;
      const rawQty = nonNegativeNumber(row.quantity);
      const totalQty = isPerOrder ? rawQty : rawQty * safeQuantity;
      const prev = map.get(row.hardware_item_id) ?? { count: 0, totalQty: 0 };
      map.set(row.hardware_item_id, {
        count: prev.count + 1,
        totalQty: prev.totalQty + totalQty,
      });
    }
    return map;
  }, [rows, safeQuantity, isPerOrder]);

  const totals = useMemo(() => {
    let totalQty = 0;
    let totalCost = 0;
    for (const row of rows) {
      const rawQty = nonNegativeNumber(row.quantity);
      const rowQty = isPerOrder ? rawQty : rawQty * safeQuantity;
      const item = row.hardware_item_id
        ? itemsById.get(row.hardware_item_id)
        : null;
      totalQty += rowQty;
      totalCost += nonNegativeNumber(item?.cost) * rowQty;
    }
    return { totalQty, totalCost };
  }, [rows, itemsById, safeQuantity, isPerOrder]);

  const stockWarnings = useMemo(() => {
    if (!showStockWarning) return [];
    const warnings = [];
    for (const [itemId, usage] of itemUsage.entries()) {
      if (usage.totalQty <= 0) continue;
      const item = itemsById.get(itemId);
      if (!item) continue;
      const available = nonNegativeNumber(item.quantity);
      if (usage.totalQty > available + 0.005) {
        warnings.push({
          itemId,
          name: item.name,
          unit: item.unit,
          required: usage.totalQty,
          available,
        });
      }
    }
    return warnings;
  }, [itemUsage, itemsById, showStockWarning]);

  const fmt = (amount) => formatCurrency(amount, currencyCode, effectiveLocale);

  return (
    <div className="filament-editor">
      <div className="filament-editor-header">
        <div>
          <strong>
            <Wrench
              size={14}
              style={{
                display: "inline",
                marginRight: 6,
                verticalAlign: "-2px",
              }}
            />
            {t("calculator.hardwareTitle")}
          </strong>
          <small>
            {lang === "en"
              ? "Magnets, screws, keyrings, packaging, etc. Deducted from stock when production starts."
              : "Imanes, tornillos, argollas, empaques, etc. Se descuentan del stock al pasar el pedido a producción."}
          </small>
        </div>
        <button
          className="button secondary compact-button"
          onClick={onAddRow}
          type="button"
        >
          <Plus size={15} />
          {t("hardwareRows.addRow")}
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="filament-empty-hint">{t("hardwareRows.emptyHint")}</p>
      ) : (
        <div className="filament-rows-list">
          {rows.map((row, index) => {
            const item = row.hardware_item_id
              ? itemsById.get(row.hardware_item_id)
              : null;
            const rawQty = row.quantity;
            const isNegative =
              rawQty !== "" &&
              Number.isFinite(Number(rawQty)) &&
              Number(rawQty) < 0;
            const qtyInput = nonNegativeNumber(rawQty);
            const rowTotalQty = isPerOrder ? qtyInput : qtyInput * safeQuantity;
            const isMissingQty =
              Boolean(row.hardware_item_id) && (rawQty === "" || qtyInput <= 0);
            const isMissingItem = qtyInput > 0 && !row.hardware_item_id;
            const unitCost = nonNegativeNumber(item?.cost);
            const rowTotalCost = unitCost * rowTotalQty;
            const usage = row.hardware_item_id
              ? itemUsage.get(row.hardware_item_id)
              : null;
            const isDuplicate = Boolean(usage && usage.count > 1);
            const remainingAfter =
              item && usage
                ? nonNegativeNumber(item.quantity) - usage.totalQty
                : null;

            return (
              <div className="filament-row-card" key={row.id}>
                <div className="filament-row-grid">
                  <label className="filament-roll-field">
                    {t("hardwareRows.itemLabel")} {index + 1}
                    <select
                      aria-label={`${t("hardwareRows.itemLabel")} ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, {
                          hardware_item_id: event.target.value,
                        })
                      }
                      value={row.hardware_item_id}
                    >
                      <option value="">{t("hardwareRows.selectItem")}</option>
                      {hardwareItems.map((optionItem) => {
                        const outOfStock =
                          nonNegativeNumber(optionItem.quantity) <= 0;
                        return (
                          <option key={optionItem.id} value={optionItem.id}>
                            {optionItem.name} (
                            {numberFmt.format(optionItem.quantity)}{" "}
                            {optionItem.unit} · {fmt(optionItem.cost)}/
                            {optionItem.unit})
                            {outOfStock ? ` — ${t("statuses.out")}` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <label className="filament-grams-field">
                    {isPerOrder
                      ? `${t("hardwareRows.qtyTotal")}${item ? ` (${item.unit})` : ""}`
                      : `${t("hardwareRows.qtyUnit")}${item ? ` (${item.unit})` : ""}`}
                    <input
                      aria-label={`${t("hardwareRows.qtyTotal")} ${index + 1}`}
                      min="0"
                      onChange={(event) =>
                        onUpdateRow(row.id, { quantity: event.target.value })
                      }
                      placeholder="0"
                      step="0.01"
                      type="number"
                      value={row.quantity}
                    />
                  </label>

                  <div className="filament-row-cost">
                    <small>
                      {!isPerOrder && safeQuantity > 1
                        ? `${t("common.total")} (${numberFmt.format(rowTotalQty)} ${item?.unit ?? "u"})`
                        : t("common.cost")}
                    </small>
                    <strong>{fmt(rowTotalCost)}</strong>
                  </div>

                  <button
                    aria-label={t("hardwareRows.remove")}
                    className="icon-button danger-icon"
                    onClick={() => onRemoveRow(row.id)}
                    title={t("hardwareRows.remove")}
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {item && (
                  <div className="filament-row-meta">
                    <span>
                      <strong>{fmt(unitCost)}</strong> / {item.unit}
                    </span>
                    {qtyInput > 0 && remainingAfter !== null && (
                      <span
                        className={remainingAfter < -0.005 ? "text-danger" : ""}
                      >
                        -{numberFmt.format(usage.totalQty)} {item.unit} →{" "}
                        <strong>
                          {numberFmt.format(Math.max(0, remainingAfter))}{" "}
                          {item.unit}
                        </strong>
                        {remainingAfter < -0.005
                          ? ` (${t("hardwareRows.insufficientStock", {
                              missing: numberFmt.format(Math.abs(remainingAfter)),
                            })})`
                          : ""}
                      </span>
                    )}
                  </div>
                )}

                {isDuplicate && (
                  <p className="filament-row-note">
                    {lang === "en"
                      ? "This supply is already selected in another row; quantities will be summed."
                      : "Este insumo ya está seleccionado en otra fila; sus cantidades se sumarán al descontar stock."}
                  </p>
                )}

                {(isNegative || isMissingQty || isMissingItem) && (
                  <p className="filament-row-error" role="alert">
                    {isNegative
                      ? lang === "en"
                        ? "Quantity cannot be negative."
                        : "La cantidad no puede ser negativa."
                      : isMissingQty
                        ? lang === "en"
                          ? "Enter a quantity greater than zero."
                          : "Indica una cantidad mayor que cero."
                        : lang === "en"
                          ? "Select a supply from inventory."
                          : "Selecciona un insumo del inventario."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {rows.length > 0 && (
        <div className="filament-editor-summary">
          <span>
            {t("common.total")} ({rows.filter((r) => r.hardware_item_id).length})
          </span>
          <strong>{fmt(totals.totalCost)}</strong>
        </div>
      )}

      {hardwareItems.length === 0 && (
        <p className="message info">{t("inventory.emptyHardware")}</p>
      )}

      {stockWarnings.length > 0 && (
        <div className="message warning" role="status">
          <AlertTriangle size={15} />
          <div>
            <strong>
              {lang === "en" ? "Insufficient stock:" : "Stock insuficiente:"}
            </strong>{" "}
            {stockWarnings
              .map(
                (w) =>
                  `${w.name} (${numberFmt.format(w.required)} ${w.unit} / ${numberFmt.format(w.available)} ${w.unit})`,
              )
              .join(" · ")}
          </div>
        </div>
      )}
    </div>
  );
}
