import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPlus, Plus, Save, SlidersHorizontal, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import FilamentRowsEditor, {
  createEmptyFilamentRow,
} from "./FilamentRowsEditor";
import HardwareRowsEditor, {
  createEmptyHardwareRow,
} from "./HardwareRowsEditor";
import PriceOverridePanel from "./PriceOverridePanel";
import {
  getPrinters,
  getWorkshopSettings,
  saveWorkshopSettings,
} from "../services/business";
import { getHardwareItems } from "../services/inventoryManagement";
import {
  calculateAdjustedPricing,
  calculateMultiFilamentCost,
  defaultWorkshopSettings,
  formatCurrency,
  getEffectiveVatRate,
  nonNegativeNumber,
  roundMoney,
} from "../utils/business";

function convertNumericText(raw, factor) {
  if (raw === "" || raw === null || raw === undefined) return "";
  const num = Number(raw);
  if (!Number.isFinite(num) || num === 0) return raw;
  return String(Number((num * factor).toFixed(2)));
}

export default function CostCalculator({ rolls, onConvertToOrder }) {
  const { t } = useI18n();
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [printers, setPrinters] = useState([]);
  const [hardwareItems, setHardwareItems] = useState([]);
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [settingsError, setSettingsError] = useState("");
  const [settingsNotice, setSettingsNotice] = useState("");

  const [inputMode, setInputMode] = useState("per_order"); // 'per_order' | 'per_unit'
  const [printerId, setPrinterId] = useState("");
  const [filamentRows, setFilamentRows] = useState(() => [
    createEmptyFilamentRow(),
  ]);
  const [hardwareRows, setHardwareRows] = useState([]);
  const [hours, setHours] = useState("2");
  const [postProcessingHours, setPostProcessingHours] = useState("0");
  const [quantity, setQuantity] = useState("1");
  const [includePackaging, setIncludePackaging] = useState(false);
  const [packagingCost, setPackagingCost] = useState("");
  const [otherExpenses, setOtherExpenses] = useState([]);
  const nextExpenseId = useRef(0);

  const [marginPercent, setMarginPercent] = useState(
    String(defaultWorkshopSettings.default_margin_percent),
  );
  const marginTouchedRef = useRef(false);

  const [overrideMode, setOverrideMode] = useState("none");
  const [overrideValue, setOverrideValue] = useState("");

  useEffect(() => {
    Promise.all([getWorkshopSettings(), getPrinters(), getHardwareItems()])
      .then(([value, nextPrinters, nextHardware]) => {
        setSettings(value);
        if (!marginTouchedRef.current) {
          setMarginPercent(String(value.default_margin_percent));
        }
        setPrinters(nextPrinters);
        setHardwareItems(nextHardware);
      })
      .catch((error) =>
        setSettingsError(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar los parámetros.",
        ),
      )
      .finally(() => setSettingsLoading(false));
  }, []);

  const selectedPrinter = printers.find((printer) => printer.id === printerId);
  const effectiveSettings = useMemo(
    () =>
      selectedPrinter
        ? {
            ...settings,
            printer_power_w: selectedPrinter.power_w,
            machine_wear_per_hour: selectedPrinter.wear_per_hour,
          }
        : settings,
    [selectedPrinter, settings],
  );

  const safeQuantity = Math.max(
    1,
    Math.floor(nonNegativeNumber(quantity) || 1),
  );
  const isPerOrder = inputMode === "per_order";
  const packagingCostInput = includePackaging
    ? nonNegativeNumber(packagingCost)
    : 0;
  const describedExpenses = otherExpenses.filter((expense) =>
    expense.description.trim(),
  );
  const otherExpensesInput = describedExpenses.reduce(
    (total, expense) => total + nonNegativeNumber(expense.amount),
    0,
  );
  const extraCostInput = packagingCostInput + otherExpensesInput;

  const estimate = useMemo(
    () =>
      calculateMultiFilamentCost({
        filamentRows,
        rolls,
        hardwareRows,
        hardwareItems,
        hours,
        settings: effectiveSettings,
        marginPercent,
        postProcessingHours,
        extraCostInput,
        quantity: safeQuantity,
        inputMode,
      }),
    [
      filamentRows,
      rolls,
      hardwareRows,
      hardwareItems,
      hours,
      effectiveSettings,
      marginPercent,
      postProcessingHours,
      extraCostInput,
      safeQuantity,
      inputMode,
    ],
  );

  const vatRate = getEffectiveVatRate(effectiveSettings);
  const pricing = useMemo(
    () =>
      calculateAdjustedPricing({
        totalCost: estimate.totalCost,
        suggestedSubtotal: estimate.totalSuggestedPrice,
        mode: overrideMode,
        value: overrideValue,
        vatRate,
        isVatResponsible: Boolean(effectiveSettings.is_vat_responsible),
      }),
    [
      estimate.totalCost,
      estimate.totalSuggestedPrice,
      overrideMode,
      overrideValue,
      vatRate,
      effectiveSettings.is_vat_responsible,
    ],
  );

  const hasValidFilament = estimate.filamentBreakdown.some(
    (item) => item.roll && item.totalGrams > 0,
  );

  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);

  function handleInputModeChange(nextMode) {
    if (nextMode === inputMode) return;
    const factor = nextMode === "per_order" ? safeQuantity : 1 / safeQuantity;
    setFilamentRows((current) =>
      current.map((row) => ({
        ...row,
        grams_per_unit: convertNumericText(
          row.grams ?? row.grams_per_unit,
          factor,
        ),
      })),
    );
    setHardwareRows((current) =>
      current.map((row) => ({
        ...row,
        quantity: convertNumericText(row.quantity, factor),
      })),
    );
    setHours((current) => convertNumericText(current, factor));
    setPostProcessingHours((current) => convertNumericText(current, factor));
    setPackagingCost((current) => convertNumericText(current, factor));
    setOtherExpenses((current) =>
      current.map((exp) => ({
        ...exp,
        amount: convertNumericText(exp.amount, factor),
      })),
    );
    setInputMode(nextMode);
  }

  function handleAddFilamentRow() {
    const newRow = createEmptyFilamentRow();
    setFilamentRows((current) => [...current, newRow]);
  }

  function handleUpdateFilamentRow(rowId, patch) {
    setFilamentRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, ...patch } : row)),
    );
  }

  function handleRemoveFilamentRow(rowId) {
    setFilamentRows((current) => current.filter((row) => row.id !== rowId));
  }

  function handleAddHardwareRow() {
    const newRow = createEmptyHardwareRow();
    setHardwareRows((current) => [...current, newRow]);
  }

  function handleUpdateHardwareRow(rowId, patch) {
    setHardwareRows((current) =>
      current.map((row) => (row.id === rowId ? { ...row, ...patch } : row)),
    );
  }

  function handleRemoveHardwareRow(rowId) {
    setHardwareRows((current) => current.filter((row) => row.id !== rowId));
  }

  function handleOverrideModeChange(nextMode) {
    setOverrideMode(nextMode);
    if (nextMode === "none") {
      setOverrideValue("");
    } else if (nextMode === "fixed") {
      setOverrideValue(String(Math.round(pricing.finalSubtotal)));
    } else if (nextMode === "amount") {
      setOverrideValue(
        String(Math.round(pricing.finalSubtotal - pricing.suggestedSubtotal)),
      );
    } else if (nextMode === "percent") {
      setOverrideValue(
        pricing.suggestedSubtotal > 0
          ? String(
              Number(
                (
                  ((pricing.finalSubtotal - pricing.suggestedSubtotal) /
                    pricing.suggestedSubtotal) *
                  100
                ).toFixed(2),
              ),
            )
          : "0",
      );
    }
  }

  function handleConvertToOrder() {
    if (!onConvertToOrder) return;
    const validFilaments = filamentRows
      .filter(
        (row) =>
          row.filament_roll_id ||
          nonNegativeNumber(row.grams ?? row.grams_per_unit) > 0,
      )
      .map((row) => {
        const g = nonNegativeNumber(row.grams ?? row.grams_per_unit);
        return {
          filament_roll_id: row.filament_roll_id,
          grams_per_unit: g > 0 ? String(g) : "",
        };
      });

    const validHardware = hardwareRows
      .filter(
        (row) => row.hardware_item_id || nonNegativeNumber(row.quantity) > 0,
      )
      .map((row) => {
        const q = nonNegativeNumber(row.quantity);
        return {
          hardware_item_id: row.hardware_item_id,
          quantity: q > 0 ? String(q) : "",
        };
      });

    const extraNotes = [
      includePackaging && packagingCostInput > 0
        ? `Empaque (${isPerOrder ? "pedido" : "pieza"}): ${fmt(packagingCostInput)}`
        : "",
      ...describedExpenses
        .filter((e) => nonNegativeNumber(e.amount) > 0)
        .map(
          (e) =>
            `${e.description.trim()} (${isPerOrder ? "pedido" : "pieza"}): ${fmt(nonNegativeNumber(e.amount))}`,
        ),
    ].filter(Boolean);

    onConvertToOrder({
      input_mode: inputMode,
      printer_id: printerId,
      filament_rows: validFilaments,
      hardware_rows: validHardware,
      print_hours: String(nonNegativeNumber(hours)),
      post_processing_hours: String(nonNegativeNumber(postProcessingHours)),
      quantity: safeQuantity,
      margin_percent: String(nonNegativeNumber(marginPercent)),
      extra_cost_input: roundMoney(extraCostInput),
      extra_notes: extraNotes.join(" · "),
      price_adjustment_mode: overrideMode,
      price_adjustment_value: overrideMode === "none" ? "" : overrideValue,
    });
  }

  async function handleSettingsSubmit(event) {
    event.preventDefault();
    setSettingsBusy(true);
    setSettingsError("");
    setSettingsNotice("");
    try {
      const sanitized = {
        ...settings,
        energy_rate_per_kwh: nonNegativeNumber(settings.energy_rate_per_kwh),
        printer_power_w: nonNegativeNumber(settings.printer_power_w),
        machine_wear_per_hour: nonNegativeNumber(settings.machine_wear_per_hour),
        labor_rate_per_hour: nonNegativeNumber(settings.labor_rate_per_hour),
        default_margin_percent: nonNegativeNumber(
          settings.default_margin_percent,
        ),
      };
      await saveWorkshopSettings(sanitized);
      setSettings(sanitized);
      if (!marginTouchedRef.current) {
        setMarginPercent(String(sanitized.default_margin_percent));
      }
      setSettingsNotice(
        marginTouchedRef.current
          ? "Parámetros guardados. Se conservó el margen manual de esta cotización."
          : "Parámetros guardados.",
      );
    } catch (error) {
      setSettingsError(
        error instanceof Error
          ? error.message
          : "No se pudieron guardar los parámetros.",
      );
    } finally {
      setSettingsBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("calculator.eyebrow")}</p>
          <h1>{t("calculator.title")}</h1>
          <p className="muted">{t("calculator.subtitle")}</p>
        </div>
        {onConvertToOrder && (
          <button
            className="button primary"
            onClick={handleConvertToOrder}
            type="button"
          >
            <ClipboardPlus size={16} />
            {t("calculator.convertToOrder")}
          </button>
        )}
      </div>
      {settingsError && (
        <p className="message error" role="alert">
          {settingsError}
        </p>
      )}
      <div className="cost-layout">
        <section className="inventory-panel calculator-panel">
          <div className="panel-heading">
            <div>
              <h2>{t("calculator.summaryTitle")}</h2>
              <p className="muted">
                {isPerOrder
                  ? t("calculator.modeHintPerOrder")
                  : t("calculator.modeHintPerUnit")}
              </p>
            </div>
          </div>
          <div className="calculator-fields">
            <div className="input-mode-bar">
              <div>
                <strong>{t("calculator.modePerOrder")}</strong>
                <small>
                  {isPerOrder
                    ? t("calculator.modeHintPerOrder")
                    : t("calculator.modeHintPerUnit")}
                </small>
              </div>
              <div
                aria-label={t("calculator.modePerOrder")}
                className="filament-mode-toggle"
                role="group"
              >
                <button
                  aria-pressed={isPerOrder}
                  className={isPerOrder ? "active" : ""}
                  onClick={() => handleInputModeChange("per_order")}
                  type="button"
                >
                  {t("calculator.modePerOrder")}
                </button>
                <button
                  aria-pressed={!isPerOrder}
                  className={!isPerOrder ? "active" : ""}
                  onClick={() => handleInputModeChange("per_unit")}
                  type="button"
                >
                  {t("calculator.modePerUnit")}
                </button>
              </div>
            </div>

            <div className="field-grid">
              <label>
                {t("calculator.printerLabel")}
                <select
                  value={printerId}
                  onChange={(event) => setPrinterId(event.target.value)}
                >
                  <option value="">{t("calculator.selectPrinter")}</option>
                  {printers
                    .filter((printer) => printer.status !== "inactive")
                    .map((printer) => (
                      <option key={printer.id} value={printer.id}>
                        {printer.name} · {printer.power_w} W
                      </option>
                    ))}
                </select>
              </label>
              <label>
                {t("calculator.quantityLabel")}
                <input
                  min="1"
                  onChange={(event) => setQuantity(event.target.value)}
                  step="1"
                  type="number"
                  value={quantity}
                />
              </label>
            </div>

            <FilamentRowsEditor
              currencyCode={settings.currency_code}
              inputMode={inputMode}
              locale={settings.locale}
              onAddRow={handleAddFilamentRow}
              onRemoveRow={handleRemoveFilamentRow}
              onUpdateRow={handleUpdateFilamentRow}
              quantity={safeQuantity}
              rolls={rolls}
              rows={filamentRows}
            />

            <HardwareRowsEditor
              currencyCode={settings.currency_code}
              hardwareItems={hardwareItems}
              inputMode={inputMode}
              locale={settings.locale}
              onAddRow={handleAddHardwareRow}
              onRemoveRow={handleRemoveHardwareRow}
              onUpdateRow={handleUpdateHardwareRow}
              quantity={safeQuantity}
              rows={hardwareRows}
            />

            <div className="field-grid">
              <label>
                {isPerOrder
                  ? t("calculator.printHoursTotal")
                  : t("calculator.printHoursUnit")}
                <input
                  min="0"
                  onChange={(event) => setHours(event.target.value)}
                  step="0.1"
                  type="number"
                  value={hours}
                />
              </label>
              <label>
                {isPerOrder
                  ? "Postprocesamiento / mano de obra total (h)"
                  : "Postprocesamiento / mano de obra / pieza (h)"}
                <input
                  min="0"
                  onChange={(event) =>
                    setPostProcessingHours(event.target.value)
                  }
                  step="0.1"
                  type="number"
                  value={postProcessingHours}
                />
              </label>
              <label className="span-two">
                Margen de ganancia (% sobre costo)
                <input
                  min="0"
                  onChange={(event) => {
                    marginTouchedRef.current = true;
                    setMarginPercent(event.target.value);
                  }}
                  step="1"
                  type="number"
                  value={marginPercent}
                />
              </label>
            </div>

            <div className="calculator-extra-costs">
              <label className="checkbox-field">
                <input
                  checked={includePackaging}
                  onChange={(event) =>
                    setIncludePackaging(event.target.checked)
                  }
                  type="checkbox"
                />
                Agregar gasto adicional de empaque (fuera de inventario)
              </label>
              {includePackaging && (
                <label>
                  {isPerOrder
                    ? `Costo total de empaque (${settings.currency_code})`
                    : `Costo de empaque por pieza (${settings.currency_code})`}
                  <input
                    min="0"
                    onChange={(event) => setPackagingCost(event.target.value)}
                    step="1"
                    type="number"
                    value={packagingCost}
                  />
                </label>
              )}
              <div className="calculator-extra-heading">
                <strong>
                  {isPerOrder
                    ? "Otros gastos del pedido"
                    : "Otros gastos por pieza"}
                </strong>
                <button
                  className="button secondary compact-button"
                  onClick={() =>
                    setOtherExpenses((current) => [
                      ...current,
                      {
                        id: ++nextExpenseId.current,
                        description: "",
                        amount: "",
                      },
                    ])
                  }
                  type="button"
                >
                  <Plus size={15} />
                  Agregar gasto
                </button>
              </div>
              {otherExpenses.length > 0 && (
                <>
                  {otherExpenses.map((expense, index) => (
                    <div className="calculator-expense-row" key={expense.id}>
                      <label>
                        Descripción del gasto {index + 1}
                        <input
                          maxLength={120}
                          onChange={(event) =>
                            setOtherExpenses((current) =>
                              current.map((item) =>
                                item.id === expense.id
                                  ? { ...item, description: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          placeholder="Ej. Domicilio, diseño…"
                          value={expense.description}
                        />
                      </label>
                      <label>
                        {isPerOrder
                          ? `Valor total (${settings.currency_code})`
                          : `Valor por pieza (${settings.currency_code})`}
                        <input
                          min="0"
                          onChange={(event) =>
                            setOtherExpenses((current) =>
                              current.map((item) =>
                                item.id === expense.id
                                  ? { ...item, amount: event.target.value }
                                  : item,
                              ),
                            )
                          }
                          step="1"
                          type="number"
                          value={expense.amount}
                        />
                      </label>
                      <button
                        aria-label={`Quitar gasto ${index + 1}`}
                        className="icon-button danger-icon"
                        onClick={() =>
                          setOtherExpenses((current) =>
                            current.filter((item) => item.id !== expense.id),
                          )
                        }
                        type="button"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                  <p className="muted">
                    Los gastos sin descripción no se incluyen en el cálculo.
                  </p>
                </>
              )}
            </div>

            {!hasValidFilament && (
              <p className="message info">
                Selecciona al menos una bobina y define sus gramos para incluir
                el costo real del filamento.
              </p>
            )}
            {nonNegativeNumber(settings.energy_rate_per_kwh) <= 0 && (
              <p className="message info">
                Configura la tarifa de energía del taller para incluir el costo
                eléctrico en la cotización.
              </p>
            )}
          </div>

          <div className="estimate-list">
            <div>
              <span>Material total ({safeQuantity} {safeQuantity === 1 ? "pieza" : "piezas"})</span>
              <strong>{fmt(estimate.totalMaterialCost)}</strong>
            </div>
            {estimate.filamentBreakdown.filter((item) => item.roll && item.totalGrams > 0)
              .length > 1 &&
              estimate.filamentBreakdown
                .filter((item) => item.roll && item.totalGrams > 0)
                .map((item) => (
                  <div className="estimate-subitem" key={item.id}>
                    <span>
                      ↳ {item.roll.brand} · {item.roll.material} ·{" "}
                      {item.roll.color} ({item.totalGrams} g)
                    </span>
                    <strong>{fmt(item.totalMaterialCost)}</strong>
                  </div>
                ))}
            {estimate.totalHardwareCost > 0 && (
              <div>
                <span>Insumos y accesorios</span>
                <strong>{fmt(estimate.totalHardwareCost)}</strong>
              </div>
            )}
            <div>
              <span>Energía ({estimate.totalPrintHours.toFixed(1)} h)</span>
              <strong>{fmt(estimate.totalEnergyCost)}</strong>
            </div>
            <div>
              <span>Desgaste de máquina</span>
              <strong>{fmt(estimate.totalMachineWearCost)}</strong>
            </div>
            <div>
              <span>Mano de obra / postprocesamiento</span>
              <strong>{fmt(estimate.totalLaborCost)}</strong>
            </div>
            {estimate.totalExtraCost > 0 && (
              <div>
                <span>Otros gastos adicionales</span>
                <strong>{fmt(estimate.totalExtraCost)}</strong>
              </div>
            )}
            <div className="estimate-total">
              <span>{t("calculator.unitCost")}</span>
              <strong>{fmt(estimate.unitCost)}</strong>
            </div>
            <div className="estimate-total">
              <span>
                {t("calculator.totalCost")} ({safeQuantity})
              </span>
              <strong>{fmt(estimate.totalCost)}</strong>
            </div>

            <PriceOverridePanel
              currencyCode={settings.currency_code}
              isVatResponsible={Boolean(effectiveSettings.is_vat_responsible)}
              locale={settings.locale}
              mode={overrideMode}
              onModeChange={handleOverrideModeChange}
              onReset={() => {
                setOverrideMode("none");
                setOverrideValue("");
              }}
              onValueChange={setOverrideValue}
              pricing={pricing}
              taxLabel={settings.tax_label || "IVA"}
              totalCost={estimate.totalCost}
              value={overrideValue}
            />

            {onConvertToOrder && (
              <button
                className="button primary full-width"
                onClick={handleConvertToOrder}
                type="button"
              >
                <ClipboardPlus size={16} />
                {t("calculator.convertToOrder")}
              </button>
            )}
          </div>
        </section>

        <section className="inventory-panel settings-panel">
          <div className="panel-heading">
            <div>
              <span className="stat-icon purple">
                <SlidersHorizontal size={18} />
              </span>
              <h2>Parámetros del taller</h2>
              <p className="muted">
                Ajusta los valores que utiliza la calculadora.
              </p>
            </div>
          </div>
          <form className="settings-form" onSubmit={handleSettingsSubmit}>
            <label>
              Costo de energía ({settings.currency_code} / kWh)
              <input
                min="0"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    energy_rate_per_kwh: event.target.value,
                  })
                }
                step="1"
                type="number"
                value={settings.energy_rate_per_kwh}
              />
            </label>
            <label>
              Consumo promedio (W)
              <input
                min="0"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    printer_power_w: event.target.value,
                  })
                }
                step="1"
                type="number"
                value={settings.printer_power_w}
              />
            </label>
            <label>
              Desgaste por hora ({settings.currency_code})
              <input
                min="0"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    machine_wear_per_hour: event.target.value,
                  })
                }
                step="1"
                type="number"
                value={settings.machine_wear_per_hour}
              />
            </label>
            <label>
              Mano de obra por hora ({settings.currency_code})
              <input
                min="0"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    labor_rate_per_hour: event.target.value,
                  })
                }
                step="1"
                type="number"
                value={settings.labor_rate_per_hour}
              />
            </label>
            <label>
              Margen predeterminado (%)
              <input
                min="0"
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    default_margin_percent: event.target.value,
                  })
                }
                step="1"
                type="number"
                value={settings.default_margin_percent}
              />
            </label>
            {settingsNotice && (
              <p className="message success" role="status">
                {settingsNotice}
              </p>
            )}
            <button
              className="button primary full-width"
              disabled={settingsBusy || settingsLoading}
              type="submit"
            >
              <Save size={16} />
              {settingsBusy ? "Guardando…" : "Guardar parámetros"}
            </button>
          </form>
        </section>
      </div>
    </section>
  );
}
