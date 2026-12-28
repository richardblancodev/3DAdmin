import { AlertTriangle, RotateCcw, SlidersHorizontal } from "lucide-react";
import { useI18n } from "../i18n";
import { formatCurrency, formatPercent } from "../utils/business";

export default function PriceOverridePanel({
  pricing,
  totalCost,
  currencyCode = "COP",
  locale = null,
  isVatResponsible = false,
  taxLabel = "IVA",
  mode,
  value,
  onModeChange,
  onValueChange,
  onReset,
}) {
  const { t } = useI18n();
  const fmt = (amount) => formatCurrency(amount, currencyCode, locale);
  const hasOverride = mode !== "none";
  const diffSign = pricing.adjustmentAmount > 0 ? "+" : "";
  const pctSign = pricing.adjustmentPercent > 0 ? "+" : "";

  const modes = [
    { id: "none", label: t("priceOverride.modeNone") },
    { id: "fixed", label: t("priceOverride.modeFixed") },
    { id: "amount", label: t("priceOverride.modeAmount") },
    { id: "percent", label: t("priceOverride.modePercent") },
  ];

  const inputMeta = {
    fixed: {
      label: isVatResponsible
        ? `${t("priceOverride.modeFixed")} (${currencyCode})`
        : `${t("priceOverride.modeFixed")} (${currencyCode})`,
      placeholder: String(Math.round(pricing.suggestedSubtotal)),
      min: "0",
      step: "0.01",
    },
    amount: {
      label: `${t("priceOverride.modeAmount")} (${currencyCode})`,
      placeholder: "-10 / +25",
      min: undefined,
      step: "0.01",
    },
    percent: {
      label: t("priceOverride.modePercent"),
      placeholder: "-10 / +15",
      min: undefined,
      step: "0.5",
    },
  };

  const activeMeta = inputMeta[mode];

  return (
    <div className={`price-override-panel ${pricing.isAdjusted ? "is-adjusted" : ""}`}>
      <div className="price-override-header">
        <div className="price-override-title">
          <SlidersHorizontal size={16} />
          <div>
            <strong>{t("priceOverride.title")}</strong>
          </div>
        </div>
        {hasOverride && (
          <button
            className="button secondary compact-button"
            onClick={onReset}
            type="button"
          >
            <RotateCcw size={14} />
            {t("priceOverride.reset")}
          </button>
        )}
      </div>

      <div className="price-comparison-grid">
        <div className="price-comparison-card">
          <span>{t("priceOverride.suggestedLabel")}</span>
          <strong className={pricing.isAdjusted ? "price-struck" : ""}>
            {fmt(pricing.suggestedSubtotal)}
          </strong>
        </div>
        <div
          className={`price-comparison-card final ${pricing.isAdjusted ? "adjusted" : ""}`}
        >
          <span>{t("priceOverride.adjustedSubtotalLabel")}</span>
          <strong>{fmt(pricing.finalSubtotal)}</strong>
        </div>
      </div>

      <div
        aria-label={t("priceOverride.title")}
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
        </div>
      )}

      <div className="override-metrics">
        <div>
          <span>{t("calculator.totalCost")}</span>
          <strong>{fmt(totalCost)}</strong>
        </div>
        {pricing.isAdjusted && (
          <div>
            <span>{t("priceOverride.modeAmount")}</span>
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
          <span>{t("priceOverride.netProfitLabel")}</span>
          <strong className={pricing.netProfit < 0 ? "text-danger" : "text-green"}>
            {fmt(pricing.netProfit)}
          </strong>
        </div>
        <div>
          <span>{t("priceOverride.realMarginLabel")}</span>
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
              <span>
                {t("priceOverride.taxLabel", {
                  taxLabel,
                  rate: (pricing.vatRate * 100).toFixed(2),
                })}
              </span>
              <strong>{fmt(pricing.vatAmount)}</strong>
            </div>
            <div className="override-grand-total">
              <span>{t("priceOverride.finalTotalLabel")}</span>
              <strong>{fmt(pricing.finalTotal)}</strong>
            </div>
          </>
        )}
      </div>

      {pricing.isBelowCost && (
        <div className="message warning" role="alert">
          <AlertTriangle size={15} />
          <span>{t("priceOverride.belowCostWarning")}</span>
        </div>
      )}
    </div>
  );
}
