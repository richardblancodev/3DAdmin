import { useMemo } from "react";
import { AlertTriangle, Plus, Trash2, Wrench } from "lucide-react";
import { formatCurrency, nonNegativeNumber } from "../utils/business";

const numberFmt = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 2,
});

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
  onAddRow,
  onUpdateRow,
  onRemoveRow,
  showStockWarning = true,
}) {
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

  const fmt = (amount) => formatCurrency(amount, currencyCode);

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
            Insumos y accesorios del inventario
          </strong>
          <small>
            Imanes, tornillos, argollas, empaques, etc. Se descuentan del
            stock al pasar el pedido a producción.
          </small>
        </div>
        <button
          className="button secondary compact-button"
          onClick={onAddRow}
          type="button"
        >
          <Plus size={15} />
          Agregar insumo
        </button>
      </div>

      {rows.length === 0 ? (
        <p className="filament-empty-hint">
          Sin insumos adicionales. Usa “Agregar insumo” si la pieza lleva
          accesorios o empaque del inventario.
        </p>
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
                    Insumo {index + 1}
                    <select
                      aria-label={`Insumo ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, {
                          hardware_item_id: event.target.value,
                        })
                      }
                      value={row.hardware_item_id}
                    >
                      <option value="">Selecciona un insumo del inventario</option>
                      {hardwareItems.map((optionItem) => {
                        const outOfStock =
                          nonNegativeNumber(optionItem.quantity) <= 0;
                        return (
                          <option key={optionItem.id} value={optionItem.id}>
                            {optionItem.name} (
                            {numberFmt.format(optionItem.quantity)}{" "}
                            {optionItem.unit} disp. · {fmt(optionItem.cost)}/
                            {optionItem.unit})
                            {outOfStock ? " — Sin stock" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <label className="filament-grams-field">
                    {isPerOrder
                      ? `Cantidad total${item ? ` (${item.unit})` : ""}`
                      : `Cant. / pieza${item ? ` (${item.unit})` : ""}`}
                    <input
                      aria-label={`Cantidad de insumo ${index + 1}`}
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
                        ? `Total (${numberFmt.format(rowTotalQty)} ${item?.unit ?? "u"})`
                        : "Costo insumo"}
                    </small>
                    <strong>{fmt(rowTotalCost)}</strong>
                  </div>

                  <button
                    aria-label={`Eliminar insumo ${index + 1}`}
                    className="icon-button danger-icon"
                    onClick={() => onRemoveRow(row.id)}
                    title="Eliminar insumo"
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {item && (
                  <div className="filament-row-meta">
                    <span>
                      Costo unitario: <strong>{fmt(unitCost)}</strong> /{" "}
                      {item.unit}
                    </span>
                    {qtyInput > 0 && remainingAfter !== null && (
                      <span
                        className={remainingAfter < -0.005 ? "text-danger" : ""}
                      >
                        Descuenta{" "}
                        <strong>
                          {numberFmt.format(usage.totalQty)} {item.unit}
                        </strong>{" "}
                        → quedan{" "}
                        <strong>
                          {numberFmt.format(Math.max(0, remainingAfter))}{" "}
                          {item.unit}
                        </strong>
                        {remainingAfter < -0.005 ? " (insuficiente)" : ""}
                      </span>
                    )}
                  </div>
                )}

                {isDuplicate && (
                  <p className="filament-row-note">
                    Este insumo ya está seleccionado en otra fila; sus
                    cantidades se sumarán al descontar stock.
                  </p>
                )}

                {(isNegative || isMissingQty || isMissingItem) && (
                  <p className="filament-row-error" role="alert">
                    {isNegative
                      ? "La cantidad no puede ser negativa."
                      : isMissingQty
                        ? "Indica una cantidad mayor que cero."
                        : "Selecciona un insumo del inventario para esta cantidad."}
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
            Total insumos (
            {rows.filter((r) => r.hardware_item_id).length}{" "}
            {rows.filter((r) => r.hardware_item_id).length === 1
              ? "artículo"
              : "artículos"}
            )
          </span>
          <strong>{fmt(totals.totalCost)}</strong>
        </div>
      )}

      {hardwareItems.length === 0 && (
        <p className="message info">
          Aún no tienes insumos registrados en Inventario → Hardware y accesorios.
        </p>
      )}

      {stockWarnings.length > 0 && (
        <div className="message warning" role="status">
          <AlertTriangle size={15} />
          <div>
            <strong>Stock insuficiente para iniciar impresión:</strong>{" "}
            {stockWarnings
              .map(
                (w) =>
                  `${w.name} (requiere ${numberFmt.format(w.required)} ${w.unit}, quedan ${numberFmt.format(w.available)} ${w.unit})`,
              )
              .join(" · ")}
          </div>
        </div>
      )}
    </div>
  );
}
