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
  hardwareRows = [],
  hardwareItems = [],
  hours = 0,
  settings = defaultWorkshopSettings,
  marginPercent = 0,
  postProcessingHours = 0,
  extraUnitCost = 0,
  extraCostInput = null,
  quantity = 1,
  inputMode = "per_unit",
}) {
  const safeQuantity = Math.max(1, Math.floor(nonNegativeNumber(quantity) || 1));
  const safeHours = nonNegativeNumber(hours);
  const safePostHours = nonNegativeNumber(postProcessingHours);
  const safeMargin = nonNegativeNumber(marginPercent);
  const safeExtraInput = nonNegativeNumber(
    extraCostInput !== null ? extraCostInput : extraUnitCost,
  );
  const safeSettings = settings ?? defaultWorkshopSettings;
  const isPerOrder = inputMode === "per_order";

  const rollsById = new Map(rolls.map((roll) => [roll.id, roll]));
  const hardwareById = new Map(hardwareItems.map((item) => [item.id, item]));

  const filamentBreakdown = filamentRows.map((row) => {
    const roll = row.filament_roll_id
      ? rollsById.get(row.filament_roll_id) ?? null
      : null;
    const rawGrams = nonNegativeNumber(row.grams ?? row.grams_per_unit);
    const totalGrams = isPerOrder ? rawGrams : rawGrams * safeQuantity;
    const gramsPerUnit = totalGrams / safeQuantity;
    const unitCostPerG = getRollCostPerGram(roll);
    const totalMaterialCost = unitCostPerG * totalGrams;
    const costPerUnit = totalMaterialCost / safeQuantity;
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

  const hardwareBreakdown = hardwareRows.map((row) => {
    const item = row.hardware_item_id
      ? hardwareById.get(row.hardware_item_id) ?? null
      : null;
    const rawQty = nonNegativeNumber(row.quantity ?? row.quantity_total);
    const totalQty = isPerOrder ? rawQty : rawQty * safeQuantity;
    const qtyPerUnit = totalQty / safeQuantity;
    const unitCost = nonNegativeNumber(item?.cost);
    const totalHardwareCost = unitCost * totalQty;
    const costPerUnit = totalHardwareCost / safeQuantity;
    return {
      ...row,
      item,
      qtyPerUnit,
      totalQty,
      unitCost,
      costPerUnit,
      totalHardwareCost,
    };
  });

  const totalGrams = filamentBreakdown.reduce(
    (sum, item) => sum + item.totalGrams,
    0,
  );
  const totalGramsPerUnit = totalGrams / safeQuantity;

  const totalMaterialCostExact = filamentBreakdown.reduce(
    (sum, item) => sum + item.totalMaterialCost,
    0,
  );
  const totalHardwareCostExact = hardwareBreakdown.reduce(
    (sum, item) => sum + item.totalHardwareCost,
    0,
  );

  const totalPrintHours = isPerOrder ? safeHours : safeHours * safeQuantity;
  const totalPostHours = isPerOrder
    ? safePostHours
    : safePostHours * safeQuantity;

  const totalEnergyCostExact =
    (nonNegativeNumber(safeSettings.printer_power_w) / 1000) *
    totalPrintHours *
    nonNegativeNumber(safeSettings.energy_rate_per_kwh);
  const totalMachineWearCostExact =
    nonNegativeNumber(safeSettings.machine_wear_per_hour) * totalPrintHours;
  const totalLaborCostExact =
    nonNegativeNumber(safeSettings.labor_rate_per_hour) * totalPostHours;
  const totalExtraCostExact = isPerOrder
    ? safeExtraInput
    : safeExtraInput * safeQuantity;

  const totalCostExact =
    totalMaterialCostExact +
    totalHardwareCostExact +
    totalEnergyCostExact +
    totalMachineWearCostExact +
    totalLaborCostExact +
    totalExtraCostExact;

  const unitCost = totalCostExact / safeQuantity;
  const unitSuggestedPrice = unitCost * (1 + safeMargin / 100);

  const totalCost = roundMoney(totalCostExact);
  const totalSuggestedPrice = roundMoney(totalCostExact * (1 + safeMargin / 100));

  return {
    inputMode: isPerOrder ? "per_order" : "per_unit",
    quantity: safeQuantity,
    filamentBreakdown,
    hardwareBreakdown,
    totalGramsPerUnit,
    totalGrams,
    totalPrintHours,
    totalPostHours,
    materialCostPerUnit: totalMaterialCostExact / safeQuantity,
    hardwareCostPerUnit: totalHardwareCostExact / safeQuantity,
    energyCostPerUnit: totalEnergyCostExact / safeQuantity,
    machineWearCostPerUnit: totalMachineWearCostExact / safeQuantity,
    laborCostPerUnit: totalLaborCostExact / safeQuantity,
    extraUnitCost: totalExtraCostExact / safeQuantity,
    unitCost,
    unitSuggestedPrice,
    totalMaterialCost: roundMoney(totalMaterialCostExact),
    totalHardwareCost: roundMoney(totalHardwareCostExact),
    totalEnergyCost: roundMoney(totalEnergyCostExact),
    totalMachineWearCost: roundMoney(totalMachineWearCostExact),
    totalLaborCost: roundMoney(totalLaborCostExact),
    totalExtraCost: roundMoney(totalExtraCostExact),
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
  locale: "es-CO",
  entity_type: "NATURAL_PERSON",
  is_vat_responsible: false,
  default_vat_rate: 0.19,
  tax_label: "IVA",
  tax_regime: "NOT_APPLICABLE",
  invoice_prefix: "COT",
  business_name: "Taller de impresión 3D",
  tax_id: "",
};

const ZERO_DECIMAL_CURRENCIES = new Set(["COP", "CLP", "PYG"]);

const CURRENCY_DEFAULT_LOCALES = {
  COP: "es-CO",
  USD: "en-US",
  CAD: "en-CA",
  GBP: "en-GB",
  MXN: "es-MX",
  ARS: "es-AR",
  CLP: "es-CL",
  PEN: "es-PE",
  VES: "es-VE",
  EUR: "es-ES",
  UYU: "es-UY",
  BOB: "es-BO",
  CRC: "es-CR",
  DOP: "es-DO",
  GTQ: "es-GT",
};

export function getCurrencyLocale(currencyCode = "COP", preferredLocale = null) {
  if (preferredLocale && typeof preferredLocale === "string") {
    return preferredLocale;
  }
  return CURRENCY_DEFAULT_LOCALES[currencyCode] ?? "es-CO";
}

export function formatCurrency(amount, currencyCode = "COP", locale = null) {
  const code = currencyCode || "COP";
  const safeAmount = finiteNumber(amount, 0);
  const digits = ZERO_DECIMAL_CURRENCIES.has(code) ? 0 : 2;
  return new Intl.NumberFormat(getCurrencyLocale(code, locale), {
    style: "currency",
    currency: code,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(safeAmount);
}

export function formatUnitCostPerGram(amount, currencyCode = "COP", locale = null) {
  const code = currencyCode || "COP";
  const safeAmount = finiteNumber(amount, 0);
  return new Intl.NumberFormat(getCurrencyLocale(code, locale), {
    style: "currency",
    currency: code,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(safeAmount);
}

export function formatPercent(value, digits = 1) {
  const safeValue = finiteNumber(value, 0);
  return `${safeValue.toFixed(digits)}%`;
}

export function evaluateCompanySubscription(
  subscription,
  { isPlatformAdmin = false, now = new Date() } = {},
) {
  if (!subscription) {
    return {
      isExpired: false,
      planType: "founder",
      subscriptionStatus: "active",
      accessExpiresAt: null,
    };
  }
  const planType = subscription.plan_type || "founder";
  const subscriptionStatus = subscription.subscription_status || "active";
  const accessExpiresAt = subscription.access_expires_at || null;

  let isExpired = false;
  if (!isPlatformAdmin) {
    if (subscriptionStatus !== "active") {
      isExpired = true;
    } else if (planType !== "founder" && accessExpiresAt) {
      const expiresMs = new Date(accessExpiresAt).getTime();
      if (Number.isFinite(expiresMs) && expiresMs <= now.getTime()) {
        isExpired = true;
      }
    }
  }

  return {
    isExpired,
    planType,
    subscriptionStatus,
    accessExpiresAt,
  };
}

export function normalizeOrderFilaments(order) {
  const qty = Math.max(1, Number(order?.quantity) || 1);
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
      const totalGrams =
        nonNegativeNumber(row.total_grams) > 0
          ? nonNegativeNumber(row.total_grams)
          : roundMoney(nonNegativeNumber(row.grams_per_unit) * qty);
      return {
        ...row,
        grams_per_unit: nonNegativeNumber(row.grams_per_unit),
        total_grams: totalGrams,
        unit_cost_per_g: nonNegativeNumber(row.unit_cost_per_g),
        material_cost: nonNegativeNumber(row.material_cost),
        roll: roll ?? null,
      };
    });
  }
  if (order?.filament_roll_id && nonNegativeNumber(order.filament_grams_per_unit) > 0) {
    const totalGrams = roundMoney(nonNegativeNumber(order.filament_grams_per_unit) * qty);
    return [
      {
        id: `legacy-${order.id}`,
        filament_roll_id: order.filament_roll_id,
        grams_per_unit: nonNegativeNumber(order.filament_grams_per_unit),
        total_grams: totalGrams,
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

export function normalizeOrderHardware(order) {
  const rows = Array.isArray(order?.order_hardware)
    ? [...order.order_hardware].sort(
        (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
      )
    : [];
  return rows.map((row) => {
    const item = Array.isArray(row.hardware_items)
      ? row.hardware_items[0]
      : row.hardware_items;
    return {
      ...row,
      quantity_total: nonNegativeNumber(row.quantity_total),
      unit_cost: nonNegativeNumber(row.unit_cost),
      total_cost: nonNegativeNumber(row.total_cost),
      item: item ?? null,
    };
  });
}
