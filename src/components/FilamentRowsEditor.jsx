import { useMemo } from "react";
import { AlertTriangle, Layers, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import {
  formatCurrency,
  formatUnitCostPerGram,
  getCurrencyLocale,
  getRollCostPerGram,
  nonNegativeNumber,
} from "../utils/business";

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
  locale = null,
  onAddRow,
  onUpdateRow,
  onRemoveRow,
  showStockWarning = true,
  title,
  description,
}) {
  const { lang, t } = useI18n();
  const effectiveLocale = getCurrencyLocale(currencyCode, locale);
  const numberFmt = useMemo(
    () => new Intl.NumberFormat(effectiveLocale, { maximumFractionDigits: 2 }),
    [effectiveLocale],
  );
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

  const fmt = (amount) => formatCurrency(amount, currencyCode, effectiveLocale);
  const fmtPerGram = (amount) =>
    formatUnitCostPerGram(amount, currencyCode, effectiveLocale);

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
            {title || t("calculator.filamentsTitle")}
          </strong>
          {description && <small>{description}</small>}
        </div>
        <div
          aria-label={t("calculator.filamentsTitle")}
          className="filament-mode-toggle"
          role="group"
        >
          <button
            aria-pressed={!isMultiMode}
            className={!isMultiMode ? "active" : ""}
            onClick={handleSelectSingleMode}
            type="button"
          >
            {lang === "en" ? "1 spool" : "1 bobina"}
          </button>
          <button
            aria-pressed={isMultiMode}
            className={isMultiMode ? "active" : ""}
            onClick={handleSelectMultiMode}
            type="button"
          >
            {lang === "en" ? "Multi-filament (2+)" : "Multifilamento (2+)"}
          </button>
        </div>
      </div>

      {rows.length === 0 ? (
        <p className="filament-empty-hint">
          {lang === "en"
            ? "No spools added. This order will not deduct filament from inventory."
            : "No has agregado bobinas. El pedido no descontará filamento del inventario."}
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
                    {t("filamentRows.rollLabel")} {index + 1}
                    <select
                      aria-label={`${t("filamentRows.rollLabel")} ${index + 1}`}
                      onChange={(event) =>
                        onUpdateRow(row.id, {
                          filament_roll_id: event.target.value,
                        })
                      }
                      value={row.filament_roll_id}
                    >
                      <option value="">{t("filamentRows.selectRoll")}</option>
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
                            {" · "}
                            {fmtPerGram(costPerG)}/g)
                            {depleted ? ` — ${t("statuses.out")}` : ""}
                          </option>
                        );
                      })}
                    </select>
                  </label>

                  <label className="filament-grams-field">
                    {isPerOrder
                      ? t("filamentRows.gramsTotal")
                      : t("filamentRows.gramsUnit")}
                    <input
                      aria-label={`${t("filamentRows.gramsTotal")} ${index + 1}`}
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
                        ? `${t("common.total")} (${numberFmt.format(rowTotalGrams)} g)`
                        : t("calculator.materialCost")}
                    </small>
                    <strong>{fmt(rowTotalCost)}</strong>
                  </div>

                  <button
                    aria-label={t("filamentRows.remove")}
                    className="icon-button danger-icon"
                    onClick={() => onRemoveRow(row.id)}
                    title={t("filamentRows.remove")}
                    type="button"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>

                {roll && (
                  <div className="filament-row-meta">
                    <span>
                      <strong>{fmtPerGram(unitCostPerG)}/g</strong> (
                      {numberFmt.format(roll.initial_weight_g)} g · {fmt(roll.cost)})
                    </span>
                    {grams > 0 && remainingAfter !== null && (
                      <span
                        className={remainingAfter < -0.005 ? "text-danger" : ""}
                      >
                        -{numberFmt.format(usage.totalGrams)} g →{" "}
                        <strong>
                          {numberFmt.format(Math.max(0, remainingAfter))} g
                        </strong>
                        {remainingAfter < -0.005
                          ? ` (${t("filamentRows.insufficientStock", {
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
                      ? "This spool is already selected in another row; grams will be summed."
                      : "Esta bobina ya está seleccionada en otra fila; sus gramos se sumarán al descontar stock."}
                  </p>
                )}

                {(isNegative || isMissingGrams || isMissingRoll) && (
                  <p className="filament-row-error" role="alert">
                    {isNegative
                      ? lang === "en"
                        ? "Grams cannot be negative."
                        : "Los gramos no pueden ser negativos."
                      : isMissingGrams
                        ? lang === "en"
                          ? "Enter grams greater than zero."
                          : "Indica una cantidad de gramos mayor que cero."
                        : lang === "en"
                          ? "Select a spool from inventory."
                          : "Selecciona una bobina del inventario."}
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
        {t("filamentRows.addRow")}
      </button>

      {rows.length > 0 && (
        <div className="filament-editor-summary">
          <span>
            {t("common.total")} ({rows.filter((r) => r.filament_roll_id).length}):{" "}
            <strong>{numberFmt.format(totals.totalGrams)} g</strong>
            {safeQuantity > 1 && (
              <> ({numberFmt.format(totals.gramsPerUnit)} g/u)</>
            )}
          </span>
          <strong>{fmt(totals.totalCost)}</strong>
        </div>
      )}

      {rolls.length === 0 && (
        <p className="message info">
          {lang === "en"
            ? "No filament spools registered in inventory yet."
            : "Aún no tienes bobinas registradas en el inventario."}
        </p>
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
                  `${w.label} (${numberFmt.format(w.required)} g / ${numberFmt.format(w.available)} g)`,
              )
              .join(" · ")}
          </div>
        </div>
      )}
    </div>
  );
}
