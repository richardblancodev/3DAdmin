import { AlertTriangle, RotateCcw, SlidersHorizontal } from "lucide-react";
import { formatCurrency, formatPercent } from "../utils/business";

const modes = [
  { id: "none", label: "Precio sugerido" },
  { id: "fixed", label: "Precio fijo" },
  { id: "amount", label: "Monto (+/-)" },
  { id: "percent", label: "Porcentaje (+/-)" },
];

export default function PriceOverridePanel({
  pricing,
  totalCost,
  currencyCode = "COP",
  isVatResponsible = false,
  mode,
  value,
  onModeChange,
  onValueChange,
  onReset,
}) {
  const fmt = (amount) => formatCurrency(amount, currencyCode);
  const hasOverride = mode !== "none";
  const diffSign = pricing.adjustmentAmount > 0 ? "+" : "";
  const pctSign = pricing.adjustmentPercent > 0 ? "+" : "";

  const inputMeta = {
    fixed: {
      label: isVatResponsible
        ? `Precio final manual antes de IVA (${currencyCode})`
        : `Precio final manual (${currencyCode})`,
      placeholder: String(Math.round(pricing.suggestedSubtotal)),
      min: "0",
      step: "1",
      helper: "Reemplaza directamente el precio sugerido total.",
    },
    amount: {
      label: `Ajuste en monto (${currencyCode})`,
      placeholder: "Ej. -5000 para descuento o +10000 para recargo",
      min: undefined,
      step: "1",
      helper: "Usa valores negativos para descuento o positivos para subir el precio.",
    },
    percent: {
      label: "Ajuste en porcentaje (%)",
      placeholder: "Ej. -10 para -10% o +15 para +15%",
      min: undefined,
      step: "0.5",
      helper: "Porcentaje aplicado sobre el precio sugerido automático.",
    },
  };

  const activeMeta = inputMeta[mode];

  return (
    <div className={`price-override-panel ${pricing.isAdjusted ? "is-adjusted" : ""}`}>
      <div className="price-override-header">
        <div className="price-override-title">
          <SlidersHorizontal size={16} />
          <div>
            <strong>Ajuste manual del precio final</strong>
            <small>
              {isVatResponsible
                ? "El ajuste aplica antes de IVA y recalcula el impuesto automáticamente."
                : "Personaliza el precio para descuento o mayor ganancia sin perder el sugerido."}
            </small>
          </div>
        </div>
        {hasOverride && (
          <button
            className="button secondary compact-button"
            onClick={onReset}
            type="button"
          >
            <RotateCcw size={14} />
            Restablecer al sugerido
          </button>
        )}
      </div>

      <div className="price-comparison-grid">
        <div className="price-comparison-card">
          <span>
            {isVatResponsible
              ? "Precio sugerido (sin IVA)"
              : "Precio sugerido"}
          </span>
          <strong className={pricing.isAdjusted ? "price-struck" : ""}>
            {fmt(pricing.suggestedSubtotal)}
          </strong>
        </div>
        <div
          className={`price-comparison-card final ${pricing.isAdjusted ? "adjusted" : ""}`}
        >
          <span>
            {isVatResponsible
              ? pricing.isAdjusted
                ? "Precio final ajustado (sin IVA)"
                : "Subtotal final (sin IVA)"
              : pricing.isAdjusted
                ? "Precio final ajustado"
                : "Precio final"}
          </span>
          <strong>{fmt(pricing.finalSubtotal)}</strong>
        </div>
      </div>

      <div
        aria-label="Modo de ajuste de precio"
        className="override-mode-tabs"
        role="group"
      >
        {modes.map((item) => (
          <button
            aria-pressed={mode === item.id}
            className={mode === item.id ? "active" : ""}
            key={item.id}
            onClick={() => onModeChange(item.id)}
            type="button"
          >
            {item.label}
          </button>
        ))}
      </div>

      {hasOverride && activeMeta && (
        <div className="override-input-block">
          <label>
            {activeMeta.label}
            <input
              aria-label={activeMeta.label}
              min={activeMeta.min}
              onChange={(event) => onValueChange(event.target.value)}
              placeholder={activeMeta.placeholder}
              step={activeMeta.step}
              type="number"
              value={value}
            />
          </label>
          <small className="muted">{activeMeta.helper}</small>
        </div>
      )}

      <div className="override-metrics">
        <div>
          <span>Costo total estimado</span>
          <strong>{fmt(totalCost)}</strong>
        </div>
        {pricing.isAdjusted && (
          <div>
            <span>Ajuste aplicado</span>
            <strong
              className={
                pricing.adjustmentAmount < 0 ? "text-orange" : "text-green"
              }
            >
              {diffSign}
              {fmt(pricing.adjustmentAmount)} ({pctSign}
              {formatPercent(pricing.adjustmentPercent)})
            </strong>
          </div>
        )}
        <div>
          <span>Ganancia neta</span>
          <strong className={pricing.netProfit < 0 ? "text-danger" : "text-green"}>
            {fmt(pricing.netProfit)}
          </strong>
        </div>
        <div>
          <span>Margen real (sobre costo)</span>
          <strong
            className={
              pricing.isBelowCost
                ? "text-danger"
                : pricing.realMarginPercent < 15
                  ? "text-orange"
                  : "text-blue"
            }
          >
            {formatPercent(pricing.realMarginPercent)}
          </strong>
        </div>
        {isVatResponsible && (
          <>
            <div>
              <span>IVA ({(pricing.vatRate * 100).toFixed(2)}%)</span>
              <strong>{fmt(pricing.vatAmount)}</strong>
            </div>
            <div className="override-grand-total">
              <span>Total final con IVA</span>
              <strong>{fmt(pricing.finalTotal)}</strong>
            </div>
          </>
        )}
      </div>

      {pricing.isBelowCost && (
        <div className="message warning" role="alert">
          <AlertTriangle size={15} />
          <span>
            Estás cotizando por debajo del costo estimado (pérdida de{" "}
            <strong>{fmt(Math.abs(pricing.netProfit))}</strong>). Verifica antes
            de guardar.
          </span>
        </div>
      )}
    </div>
  );
}
