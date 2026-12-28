import { useMemo } from "react";
import { AlertTriangle, Layers, Plus, Trash2 } from "lucide-react";
import {
  formatCurrency,
  formatUnitCostPerGram,
  getRollCostPerGram,
  nonNegativeNumber,
} from "../utils/business";

const numberFmt = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 2,
});

let filamentRowCounter = 0;

export function createEmptyFilamentRow(id) {
  filamentRowCounter += 1;
  return {
    id: id ?? `filament-row-${filamentRowCounter}`,
    filament_roll_id: "",
    grams_per_unit: "",
  };
}

export default function FilamentRowsEditor({
  rows,
  rolls,
  quantity = 1,
  inputMode = "per_order",
  currencyCode = "COP",
  onAddRow,
  onUpdateRow,
  onRemoveRow,
  showStockWarning = true,
  title = "Bobinas de filamento",
  description = "Selecciona cada bobina exacta para descontar su peso y calcular su precio por gramo.",
}) {
  const safeQuantity = Math.max(1, Math.floor(nonNegativeNumber(quantity) || 1));
  const isPerOrder = inputMode === "per_order";
  const isMultiMode = rows.length >= 2;
  const rollsById = useMemo(
    () => new Map(rolls.map((roll) => [roll.id, roll])),
    [rolls],
  );

  // Sum required grams and row count per roll across all rows
  const rollUsage = useMemo(() => {
    const map = new Map();
    for (const row of rows) {
      if (!row.filament_roll_id) continue;
      const rawGrams = nonNegativeNumber(row.grams ?? row.grams_per_unit);
      const totalGrams = isPerOrder ? rawGrams : rawGrams * safeQuantity;
      const prev = map.get(row.filament_roll_id) ?? { count: 0, totalGrams: 0 };
      map.set(row.filament_roll_id, {
        count: prev.count + 1,
        totalGrams: prev.totalGrams + totalGrams,
      });
    }
    return map;
  }, [rows, safeQuantity, isPerOrder]);

  const totals = useMemo(() => {
    let totalGrams = 0;
    let totalCost = 0;
    for (const row of rows) {
      const rawGrams = nonNegativeNumber(row.grams ?? row.grams_per_unit);
      const rowTotalG = isPerOrder ? rawGrams : rawGrams * safeQuantity;
      const roll = row.filament_roll_id ? rollsById.get(row.filament_roll_id) : null;
      totalGrams += rowTotalG;
      totalCost += getRollCostPerGram(roll) * rowTotalG;
    }
    return {
      gramsPerUnit: totalGrams / safeQuantity,
      totalGrams,
      costPerUnit: totalCost / safeQuantity,
      totalCost,
    };
  }, [rows, rollsById, safeQuantity, isPerOrder]);

  const stockWarnings = useMemo(() => {
    if (!showStockWarning) return [];
    const warnings = [];
    for (const [rollId, usage] of rollUsage.entries()) {
      if (usage.totalGrams <= 0) continue;
      const roll = rollsById.get(rollId);
      if (!roll) continue;
      const available = nonNegativeNumber(roll.remaining_weight_g);
      if (usage.totalGrams > available + 0.005) {
        warnings.push({
          rollId,
          label: `${roll.brand} · ${roll.material} · ${roll.color}`,
          required: usage.totalGrams,
          available,
        });
      }
    }
    return warnings;
  }, [rollUsage, rollsById, showStockWarning]);

  const fmt = (amount) => formatCurrency(amount, currencyCode);
  const fmtPerGram = (amount) => formatUnitCostPerGram(amount, currencyCode);

  function handleSelectMultiMode() {
    if (rows.length === 0) {
      onAddRow();
      onAddRow();
    } else if (rows.length === 1) {
      onAddRow();
    }
  }

  function handleSelectSingleMode() {
    if (rows.length <= 1) return;
    // Keep only the first row
    for (let i = rows.length - 1; i >= 1; i -= 1) {
      onRemoveRow(rows[i].id);
    }
  }

  return (
    <div className="filament-editor">
      <div className="filament-editor-header">
        <div>
          <strong>
            <Layers size={14} style={{ display: "inline", marginRight: 6, verticalAlign: "-2px" }} />
            {title}
          </strong>
          <small>{description}</small>
        </div>
        <div
          aria-label="Modo de filamento"
          className="filament-mode-toggle"
          role="group"
        >
          <button
            aria-pressed={!isMultiMode}
            className={!isMultiMode ? "active" : ""}
            onClick={handleSelectSingleMode}
            type="button"
          >
            1 bobina
          </button>
          <button
            aria-pressed={isMultiMode}
            className={isMultiMode ? "active" : ""}
            onClick={handleSelectMultiMode}
            type="button"
          >
            Multifilamento (2+)
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="filament-empty-hint">
          No has agregado bobinas. El pedido no descontará filamento del
          inventario.
        </p>
      ) : (
        <div className="filament-rows-list">
          {rows.map((row, index) => {
            const roll = row.filament_roll_id
              ? rollsById.get(row.filament_roll_id)
              : null;
            const rawGrams = row.grams ?? row.grams_per_unit;
            const isNegative =
              rawGrams !== "" &&
              Number.isFinite(Number(rawGrams)) &&
              Number(rawGrams) < 0;
            const grams = nonNegativeNumber(rawGrams);
            const rowTotalGrams = isPerOrder ? grams : grams * safeQuantity;
            const isMissingGrams =
              Boolean(row.filament_roll_id) && (rawGrams === "" || grams <= 0);
            const isMissingRoll = grams > 0 && !row.filament_roll_id;
            const unitCostPerG = getRollCostPerGram(roll);
            const rowTotalCost = unitCostPerG * rowTotalGrams;
            const usage = row.filament_roll_id
              ? rollUsage.get(row.filament_roll_id)
              : null;
            const isDuplicate = Boolean(usage && usage.count > 1);
            const remainingAfter =
              roll && usage
                ? nonNegativeNumber(roll.remaining_weight_g) - usage.totalGrams
                : null;

            return (
              <div className="filament-row-card" key={row.id}>
                <div className="filament-row-grid">
                  <label className="filament-roll-field">
                    Bobina {index + 1}
                    <select
                      aria-label={`Bobina de filamento ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, {
                          filament_roll_id: event.target.value,
                        })
                      }
                      value={row.filament_roll_id}
                    >
                      <option value="">Selecciona una bobina específica</option>
                      {rolls.map((optionRoll) => {
                        const depleted =
                          nonNegativeNumber(optionRoll.remaining_weight_g) <= 0;
                        const costPerG = getRollCostPerGram(optionRoll);
                        return (
                          <option
                            key={optionRoll.id}
                            value={optionRoll.id}
                          >
                            {optionRoll.brand} · {optionRoll.material} ·{" "}
                            {optionRoll.color} (
                            {numberFmt.format(optionRoll.remaining_weight_g)} g
                            disp. · {fmtPerGram(costPerG)}/g)
                            {depleted ? " — Sin stock" : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <label className="filament-grams-field">
                    {isPerOrder ? "Gramos totales (g)" : "Gramos / pieza (g)"}
                    <input
                      aria-label={`Gramos de filamento ${index + 1}`}
                      min="0"
                      onChange={(event) =>
                        onUpdateRow(row.id, {
                          grams_per_unit: event.target.value,
                        })
                      }
                      placeholder="0"
                      step="0.1"
                      type="number"
                      value={rawGrams}
                    />
                  </label>

                  <div className="filament-row-cost">
                    <small>
                      {!isPerOrder && safeQuantity > 1
                        ? `Total (${numberFmt.format(rowTotalGrams)} g)`
                        : "Costo material"}
                    </small>
                    <strong>{fmt(rowTotalCost)}</strong>
                  </div>

                  <button
                    aria-label={`Eliminar bobina ${index + 1}`}
                    className="icon-button danger-icon"
                    onClick={() => onRemoveRow(row.id)}
                    title="Eliminar bobina"
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {roll && (
                  <div className="filament-row-meta">
                    <span>
                      Tarifa de esta bobina:{" "}
                      <strong>{fmtPerGram(unitCostPerG)}/g</strong> (rollo de{" "}
                      {numberFmt.format(roll.initial_weight_g)} g a{" "}
                      {fmt(roll.cost)})
                    </span>
                    {grams > 0 && remainingAfter !== null && (
                      <span
                        className={remainingAfter < -0.005 ? "text-danger" : ""}
                      >
                        Descuenta{" "}
                        <strong>
                          {numberFmt.format(usage.totalGrams)} g
                        </strong>{" "}
                        → quedan{" "}
                        <strong>
                          {numberFmt.format(Math.max(0, remainingAfter))} g
                        </strong>
                        {remainingAfter < -0.005 ? " (insuficiente)" : ""}
                      </span>
                    )}
                  </div>
                )}

                {isDuplicate && (
                  <p className="filament-row-note">
                    Esta bobina ya está seleccionada en otra fila; sus gramos se
                    sumarán al descontar stock.
                  </p>
                )}

                {(isNegative || isMissingGrams || isMissingRoll) && (
                  <p className="filament-row-error" role="alert">
                    {isNegative
                      ? "Los gramos no pueden ser negativos."
                      : isMissingGrams
                        ? "Indica una cantidad de gramos mayor que cero."
                        : "Selecciona una bobina del inventario para estos gramos."}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <button
        className="button secondary full-width compact-button"
        onClick={onAddRow}
        type="button"
      >
        <Plus size={15} />
        Agregar otra bobina de filamento
      </button>

      {rows.length > 0 && (
        <div className="filament-editor-summary">
          <span>
            Total ({rows.filter((r) => r.filament_roll_id).length}{" "}
            {rows.filter((r) => r.filament_roll_id).length === 1
              ? "bobina"
              : "bobinas"}
            ):{" "}
            <strong>{numberFmt.format(totals.totalGrams)} g total</strong>
            {safeQuantity > 1 && (
              <> ({numberFmt.format(totals.gramsPerUnit)} g/pieza)</>
            )}
          </span>
          <strong>{fmt(totals.totalCost)}</strong>
        </div>
      )}

      {rolls.length === 0 && (
        <p className="message info">
          Aún no tienes bobinas registradas en el inventario.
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
                  `${w.label} (requiere ${numberFmt.format(w.required)} g, quedan ${numberFmt.format(w.available)} g)`,
              )
              .join(" · ")}
          </div>
        </div>
      )}
    </div>
  );
}
