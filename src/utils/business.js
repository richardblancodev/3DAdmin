export function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function nonNegativeNumber(value) {
  const num = Number(value);
  return Number.isFinite(num) ? Math.max(0, num) : 0;
}

export function finiteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function getLocalDateString(dateInput = new Date()) {
  const date = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(date.getTime())) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getRollCostPerGram(roll) {
  if (!roll) return 0;
  const initialWeight = nonNegativeNumber(roll.initial_weight_g);
  const cost = nonNegativeNumber(roll.cost);
  return initialWeight > 0 ? cost / initialWeight : 0;
}

export function estimatePrintCost(
  roll,
  grams,
  hours,
  settings,
  marginPercent,
  postProcessingHours = 0,
) {
  const safeGrams = nonNegativeNumber(grams);
  const safeHours = nonNegativeNumber(hours);
  const safePostHours = nonNegativeNumber(postProcessingHours);
  const safeMargin = nonNegativeNumber(marginPercent);
  const safeSettings = settings ?? defaultWorkshopSettings;

  const materialCost = getRollCostPerGram(roll) * safeGrams;
  const energyCost =
    (nonNegativeNumber(safeSettings.printer_power_w) / 1000) *
    safeHours *
    nonNegativeNumber(safeSettings.energy_rate_per_kwh);
  const machineWearCost =
    nonNegativeNumber(safeSettings.machine_wear_per_hour) * safeHours;
  const laborCost =
    nonNegativeNumber(safeSettings.labor_rate_per_hour) * safePostHours;
  const totalCost = materialCost + energyCost + machineWearCost + laborCost;
  const suggestedPrice = totalCost * (1 + safeMargin / 100);
  const vatRate = safeSettings.is_vat_responsible
    ? nonNegativeNumber(safeSettings.default_vat_rate)
    : 0;
  const vatAmount = calculateVatAmount(suggestedPrice, vatRate);

  return {
    materialCost,
    energyCost,
    machineWearCost,
    laborCost,
    totalCost,
    suggestedPrice,
    vatRate,
    vatAmount,
    totalPrice: roundMoney(suggestedPrice) + vatAmount,
  };
}

export function calculateMultiFilamentCost({
  filamentRows = [],
  rolls = [],
  hours = 0,
  settings = defaultWorkshopSettings,
  marginPercent = 0,
  postProcessingHours = 0,
  extraUnitCost = 0,
  quantity = 1,
}) {
  const safeQuantity = Math.max(1, Math.floor(nonNegativeNumber(quantity) || 1));
  const safeHours = nonNegativeNumber(hours);
  const safePostHours = nonNegativeNumber(postProcessingHours);
  const safeMargin = nonNegativeNumber(marginPercent);
  const safeExtraUnit = nonNegativeNumber(extraUnitCost);
  const safeSettings = settings ?? defaultWorkshopSettings;

  const rollsById = new Map(rolls.map((roll) => [roll.id, roll]));

  const filamentBreakdown = filamentRows.map((row) => {
    const roll = row.filament_roll_id
      ? rollsById.get(row.filament_roll_id) ?? null
      : null;
    const gramsPerUnit = nonNegativeNumber(row.grams_per_unit);
    const unitCostPerG = getRollCostPerGram(roll);
    const costPerUnit = unitCostPerG * gramsPerUnit;
    const totalGrams = gramsPerUnit * safeQuantity;
    const totalMaterialCost = costPerUnit * safeQuantity;
    return {
      ...row,
      roll,
      gramsPerUnit,
      unitCostPerG,
      costPerUnit,
      totalGrams,
      totalMaterialCost,
    };
  });

  const totalGramsPerUnit = filamentBreakdown.reduce(
    (sum, item) => sum + item.gramsPerUnit,
    0,
  );
  const materialCostPerUnit = filamentBreakdown.reduce(
    (sum, item) => sum + item.costPerUnit,
    0,
  );
  const energyCostPerUnit =
    (nonNegativeNumber(safeSettings.printer_power_w) / 1000) *
    safeHours *
    nonNegativeNumber(safeSettings.energy_rate_per_kwh);
  const machineWearCostPerUnit =
    nonNegativeNumber(safeSettings.machine_wear_per_hour) * safeHours;
  const laborCostPerUnit =
    nonNegativeNumber(safeSettings.labor_rate_per_hour) * safePostHours;

  const unitCost =
    materialCostPerUnit +
    energyCostPerUnit +
    machineWearCostPerUnit +
    laborCostPerUnit +
    safeExtraUnit;
  const unitSuggestedPrice = unitCost * (1 + safeMargin / 100);

  const totalCost = roundMoney(unitCost * safeQuantity);
  const totalSuggestedPrice = roundMoney(unitSuggestedPrice * safeQuantity);
  const totalMaterialCost = roundMoney(materialCostPerUnit * safeQuantity);
  const totalEnergyCost = roundMoney(energyCostPerUnit * safeQuantity);
  const totalMachineWearCost = roundMoney(machineWearCostPerUnit * safeQuantity);
  const totalLaborCost = roundMoney(laborCostPerUnit * safeQuantity);
  const totalExtraCost = roundMoney(safeExtraUnit * safeQuantity);

  return {
    quantity: safeQuantity,
    filamentBreakdown,
    totalGramsPerUnit,
    totalGrams: totalGramsPerUnit * safeQuantity,
    materialCostPerUnit,
    energyCostPerUnit,
    machineWearCostPerUnit,
    laborCostPerUnit,
    extraUnitCost: safeExtraUnit,
    unitCost,
    unitSuggestedPrice,
    totalMaterialCost,
    totalEnergyCost,
    totalMachineWearCost,
    totalLaborCost,
    totalExtraCost,
    totalCost,
    totalSuggestedPrice,
  };
}

export function calculateAdjustedPricing({
  totalCost = 0,
  suggestedSubtotal = 0,
  mode = "none",
  value = 0,
  vatRate = 0,
  isVatResponsible = false,
}) {
  const safeCost = nonNegativeNumber(totalCost);
  const safeSuggested = roundMoney(nonNegativeNumber(suggestedSubtotal));
  const numericValue = finiteNumber(value, 0);
  const safeVatRate = isVatResponsible
    ? Math.min(1, nonNegativeNumber(vatRate))
    : 0;

  let finalSubtotal = safeSuggested;
  if (mode === "fixed") {
    finalSubtotal = roundMoney(Math.max(0, numericValue));
  } else if (mode === "amount") {
    finalSubtotal = roundMoney(Math.max(0, safeSuggested + numericValue));
  } else if (mode === "percent") {
    finalSubtotal = roundMoney(
      Math.max(0, safeSuggested * (1 + numericValue / 100)),
    );
  }

  const adjustmentAmount = roundMoney(finalSubtotal - safeSuggested);
  const adjustmentPercent =
    safeSuggested > 0 ? (adjustmentAmount / safeSuggested) * 100 : 0;
  const vatAmount = calculateVatAmount(finalSubtotal, safeVatRate);
  const finalTotal = roundMoney(finalSubtotal + vatAmount);
  const netProfit = roundMoney(finalSubtotal - safeCost);
  // Markup sobre costo (consistente con la fórmula del taller: precio = costo * (1 + margen/100))
  const realMarginPercent = safeCost > 0 ? (netProfit / safeCost) * 100 : 0;
  const isBelowCost = finalSubtotal + 0.004 < safeCost;
  const isAdjusted = mode !== "none" && Math.abs(adjustmentAmount) >= 0.01;

  return {
    suggestedSubtotal: safeSuggested,
    finalSubtotal,
    adjustmentAmount,
    adjustmentPercent,
    vatRate: safeVatRate,
    vatAmount,
    finalTotal,
    netProfit,
    realMarginPercent,
    isBelowCost,
    isAdjusted,
    mode,
    value: numericValue,
  };
}

export function calculateVatAmount(subtotal, vatRate) {
  return roundMoney(nonNegativeNumber(subtotal) * nonNegativeNumber(vatRate));
}

export function getEffectiveVatRate(settings, productVatRate = null) {
  if (!settings?.is_vat_responsible) return 0;
  return nonNegativeNumber(productVatRate ?? settings.default_vat_rate);
}

export const defaultWorkshopSettings = {
  energy_rate_per_kwh: 0,
  printer_power_w: 200,
  machine_wear_per_hour: 0,
  labor_rate_per_hour: 0,
  default_margin_percent: 30,
  currency_code: "COP",
  entity_type: "NATURAL_PERSON",
  is_vat_responsible: false,
  default_vat_rate: 0.19,
  tax_regime: "NOT_APPLICABLE",
  invoice_prefix: "COT",
  business_name: "Taller de impresión 3D",
  tax_id: "",
};

export function formatCurrency(amount, currencyCode = "COP") {
  const safeAmount = finiteNumber(amount, 0);
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: currencyCode || "COP",
    maximumFractionDigits: 0,
  }).format(safeAmount);
}

export function formatUnitCostPerGram(amount, currencyCode = "COP") {
  const safeAmount = finiteNumber(amount, 0);
  return new Intl.NumberFormat("es-CO", {
    style: "currency",
    currency: currencyCode || "COP",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeAmount);
}

export function formatPercent(value, digits = 1) {
  const safeValue = finiteNumber(value, 0);
  return `${safeValue.toFixed(digits)}%`;
}

export function normalizeOrderFilaments(order) {
  const rows = Array.isArray(order?.order_filaments)
    ? [...order.order_filaments].sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
      )
    : [];
  if (rows.length > 0) {
    return rows.map((row) => {
      const roll = Array.isArray(row.filament_rolls)
        ? row.filament_rolls[0]
        : row.filament_rolls;
      return {
        ...row,
        grams_per_unit: nonNegativeNumber(row.grams_per_unit),
        unit_cost_per_g: nonNegativeNumber(row.unit_cost_per_g),
        material_cost: nonNegativeNumber(row.material_cost),
        roll: roll ?? null,
      };
    });
  }
  if (order?.filament_roll_id && nonNegativeNumber(order.filament_grams_per_unit) > 0) {
    const qty = Math.max(1, Number(order.quantity) || 1);
    const totalGrams = nonNegativeNumber(order.filament_grams_per_unit) * qty;
    return [
      {
        id: `legacy-${order.id}`,
        filament_roll_id: order.filament_roll_id,
        grams_per_unit: nonNegativeNumber(order.filament_grams_per_unit),
        unit_cost_per_g:
          totalGrams > 0 ? nonNegativeNumber(order.material_cost) / totalGrams : 0,
        material_cost: nonNegativeNumber(order.material_cost),
        sort_order: 0,
        roll: null,
      },
    ];
  }
  return [];
}
