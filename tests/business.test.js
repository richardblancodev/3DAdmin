import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAdjustedPricing,
  calculateMultiFilamentCost,
  defaultWorkshopSettings,
  estimatePrintCost,
  evaluateCompanySubscription,
  formatCurrency,
  nonNegativeNumber,
  normalizeOrderFilaments,
  normalizeOrderHardware,
  roundMoney,
} from "../src/utils/business.js";
import { translate } from "../src/i18n/translate.js";

test("roundMoney and nonNegativeNumber sanitize invalid or negative inputs", () => {
  assert.equal(roundMoney(12.345), 12.35);
  assert.equal(roundMoney(Number.NaN), 0);
  assert.equal(nonNegativeNumber(-50), 0);
  assert.equal(nonNegativeNumber("abc"), 0);
  assert.equal(nonNegativeNumber("42.5"), 42.5);
});

test("estimatePrintCost guards against negative values and computes totals", () => {
  const roll = { initial_weight_g: 1000, cost: 80000 };
  const settings = {
    ...defaultWorkshopSettings,
    energy_rate_per_kwh: 800,
    printer_power_w: 200,
    machine_wear_per_hour: 500,
    labor_rate_per_hour: 10000,
    is_vat_responsible: true,
    default_vat_rate: 0.19,
  };
  const res = estimatePrintCost(roll, 50, 2, settings, 30, 0.5);
  assert.equal(res.materialCost, 4000);
  assert.equal(res.energyCost, 320);
  assert.equal(res.machineWearCost, 1000);
  assert.equal(res.laborCost, 5000);
  assert.equal(res.totalCost, 10320);
  assert.equal(roundMoney(res.suggestedPrice), 13416);

  const negativeRes = estimatePrintCost(roll, -10, -2, settings, -5, -1);
  assert.equal(negativeRes.totalCost, 0);
  assert.equal(negativeRes.totalPrice, 0);
});

test("calculateMultiFilamentCost sums different rolls with distinct per-gram prices", () => {
  const rolls = [
    { id: "r1", initial_weight_g: 1000, cost: 80000 }, // 80/g
    { id: "r2", initial_weight_g: 1000, cost: 100000 }, // 100/g
  ];
  const settings = {
    ...defaultWorkshopSettings,
    energy_rate_per_kwh: 800,
    printer_power_w: 200,
    machine_wear_per_hour: 500,
    labor_rate_per_hour: 10000,
  };
  const est = calculateMultiFilamentCost({
    filamentRows: [
      { id: "row1", filament_roll_id: "r1", grams_per_unit: 50 },
      { id: "row2", filament_roll_id: "r2", grams_per_unit: 30 },
    ],
    rolls,
    hours: 2,
    settings,
    marginPercent: 30,
    postProcessingHours: 0.5,
    extraUnitCost: 2000,
    quantity: 2,
  });

  // Per unit: material 4000+3000=7000, energy 320, wear 1000, labor 5000, extra 2000 => 15320
  assert.equal(est.totalGramsPerUnit, 80);
  assert.equal(est.totalGrams, 160);
  assert.equal(est.totalMaterialCost, 14000);
  assert.equal(est.totalCost, 30640);
  assert.equal(est.totalSuggestedPrice, 39832);
});

test("calculateAdjustedPricing handles fixed, amount, percent, zero, and below-cost flags", () => {
  const fixed = calculateAdjustedPricing({
    totalCost: 30640,
    suggestedSubtotal: 39832,
    mode: "fixed",
    value: 40000,
    vatRate: 0.19,
    isVatResponsible: true,
  });
  assert.equal(fixed.finalSubtotal, 40000);
  assert.equal(fixed.vatAmount, 7600);
  assert.equal(fixed.finalTotal, 47600);
  assert.equal(fixed.netProfit, 9360);
  assert.equal(fixed.isBelowCost, false);
  assert.equal(fixed.isAdjusted, true);

  const pctDiscount = calculateAdjustedPricing({
    totalCost: 30640,
    suggestedSubtotal: 39832,
    mode: "percent",
    value: -10,
    vatRate: 0.19,
    isVatResponsible: false,
  });
  assert.equal(pctDiscount.finalSubtotal, 35848.8);
  assert.equal(pctDiscount.vatAmount, 0);
  assert.equal(pctDiscount.finalTotal, 35848.8);

  const zeroFixed = calculateAdjustedPricing({
    totalCost: 30640,
    suggestedSubtotal: 39832,
    mode: "fixed",
    value: 0,
    vatRate: 0.19,
    isVatResponsible: true,
  });
  assert.equal(zeroFixed.finalSubtotal, 0);
  assert.equal(zeroFixed.isBelowCost, true);
  assert.equal(zeroFixed.netProfit, -30640);
});

test("normalizeOrderFilaments supports both order_filaments and legacy single-roll orders", () => {
  const multi = normalizeOrderFilaments({
    id: "o1",
    quantity: 2,
    order_filaments: [
      { id: "f2", filament_roll_id: "r2", grams_per_unit: 10, sort_order: 1 },
      { id: "f1", filament_roll_id: "r1", grams_per_unit: 20, sort_order: 0 },
    ],
  });
  assert.equal(multi.length, 2);
  assert.equal(multi[0].filament_roll_id, "r1");
  assert.equal(multi[1].filament_roll_id, "r2");

  const legacy = normalizeOrderFilaments({
    id: "o2",
    quantity: 2,
    filament_roll_id: "r1",
    filament_grams_per_unit: 25,
    material_cost: 4000,
  });
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].filament_roll_id, "r1");
  assert.equal(legacy[0].grams_per_unit, 25);
  assert.equal(legacy[0].unit_cost_per_g, 80);
});

test("calculateMultiFilamentCost supports per_order mode with hardware items", () => {
  const rolls = [
    { id: "white", initial_weight_g: 1000, cost: 80000 }, // 80 / g
    { id: "black", initial_weight_g: 1000, cost: 90000 }, // 90 / g
  ];
  const hardwareItems = [
    { id: "ring", name: "Argolla llavero", cost: 500, unit: "unidad" },
    { id: "bag", name: "Empaque bolsa", cost: 200, unit: "unidad" },
  ];
  const settings = {
    ...defaultWorkshopSettings,
    energy_rate_per_kwh: 1000,
    printer_power_w: 200,
    machine_wear_per_hour: 1000,
    labor_rate_per_hour: 4000,
  };

  // 20 llaveros: 100 g blanco + 100 g negro, 4.5 h totales, 20 argollas + 20 bolsas
  const result = calculateMultiFilamentCost({
    filamentRows: [
      { filament_roll_id: "white", grams: 100 },
      { filament_roll_id: "black", grams: 100 },
    ],
    rolls,
    hardwareRows: [
      { hardware_item_id: "ring", quantity: 20 },
      { hardware_item_id: "bag", quantity: 20 },
    ],
    hardwareItems,
    hours: 4.5,
    postProcessingHours: 0.5,
    extraCostInput: 2000,
    settings,
    marginPercent: 50,
    quantity: 20,
    inputMode: "per_order",
  });

  // Material: 100*80 + 100*90 = 8000 + 9000 = 17000
  assert.equal(result.totalGrams, 200);
  assert.equal(result.totalGramsPerUnit, 10);
  assert.equal(result.totalMaterialCost, 17000);
  // Hardware: 20*500 + 20*200 = 14000
  assert.equal(result.totalHardwareCost, 14000);
  // Energy: 4.5 * 0.2 kW * 1000 = 900
  assert.equal(result.totalEnergyCost, 900);
  // Machine wear: 4.5 * 1000 = 4500
  assert.equal(result.totalMachineWearCost, 4500);
  // Labor: 0.5 * 4000 = 2000
  assert.equal(result.totalLaborCost, 2000);
  // Extra: 2000
  assert.equal(result.totalExtraCost, 2000);
  // Total cost = 17000 + 14000 + 900 + 4500 + 2000 + 2000 = 40400
  assert.equal(result.totalCost, 40400);
  // Suggested price with 50% margin = 40400 * 1.5 = 60600
  assert.equal(result.totalSuggestedPrice, 60600);
});

test("normalizeOrderHardware sorts rows and normalizes hardware_items", () => {
  const rows = normalizeOrderHardware({
    id: "o3",
    order_hardware: [
      {
        id: "h2",
        hardware_item_id: "i2",
        quantity_total: 10,
        unit_cost: 300,
        total_cost: 3000,
        sort_order: 1,
        hardware_items: [{ id: "i2", name: "Imán 5mm", unit: "unidad" }],
      },
      {
        id: "h1",
        hardware_item_id: "i1",
        quantity_total: 20,
        unit_cost: 500,
        total_cost: 10000,
        sort_order: 0,
        hardware_items: { id: "i1", name: "Cadena llavero", unit: "unidad" },
      },
    ],
  });

  assert.equal(rows.length, 2);
  assert.equal(rows[0].hardware_item_id, "i1");
  assert.equal(rows[0].item?.name, "Cadena llavero");
  assert.equal(rows[0].quantity_total, 20);
  assert.equal(rows[1].hardware_item_id, "i2");
  assert.equal(rows[1].item?.name, "Imán 5mm");
  assert.equal(rows[1].total_cost, 3000);
});

test("formatCurrency uses 2 decimals for USD/CAD/GBP and 0 decimals for COP", () => {
  const usd = formatCurrency(19.99, "USD", "en-US");
  const gbp = formatCurrency(25.5, "GBP", "en-GB");
  const cop = formatCurrency(15123, "COP", "es-CO");

  assert.match(usd, /19\.99/);
  assert.match(gbp, /25\.50/);
  assert.ok(!cop.endsWith(",00") && !cop.endsWith(".00"));
});

test("translate supports Spanish, English, and variable interpolation", () => {
  assert.equal(translate("es", "nav.orders"), "Pedidos");
  assert.equal(translate("en", "nav.orders"), "Orders");
  assert.equal(
    translate("en", "settings.defaultTaxRate", { taxLabel: "Sales Tax" }),
    "Default Sales Tax rate (%)",
  );
  assert.equal(
    translate("es", "settings.defaultTaxRate", { taxLabel: "IVA" }),
    "Tarifa predeterminada de IVA (%)",
  );
});

test("evaluateCompanySubscription handles founder, active, expired, cancelled, and platform_admin", () => {
  const now = new Date("2026-12-28T12:00:00Z");

  // Founder never expires while active, even if access_expires_at is in the past
  assert.equal(
    evaluateCompanySubscription(
      {
        plan_type: "founder",
        subscription_status: "active",
        access_expires_at: "2020-01-01T00:00:00Z",
      },
      { now },
    ).isExpired,
    false,
  );

  // Active monthly with future expiration is not expired
  assert.equal(
    evaluateCompanySubscription(
      {
        plan_type: "monthly",
        subscription_status: "active",
        access_expires_at: "2027-01-15T00:00:00Z",
      },
      { now },
    ).isExpired,
    false,
  );

  // Active monthly with past expiration IS expired
  assert.equal(
    evaluateCompanySubscription(
      {
        plan_type: "monthly",
        subscription_status: "active",
        access_expires_at: "2026-12-01T00:00:00Z",
      },
      { now },
    ).isExpired,
    true,
  );

  // Cancelled or expired status is expired even for founder
  assert.equal(
    evaluateCompanySubscription(
      {
        plan_type: "founder",
        subscription_status: "cancelled",
        access_expires_at: null,
      },
      { now },
    ).isExpired,
    true,
  );

  // Platform admin is never blocked
  assert.equal(
    evaluateCompanySubscription(
      {
        plan_type: "monthly",
        subscription_status: "expired",
        access_expires_at: "2020-01-01T00:00:00Z",
      },
      { isPlatformAdmin: true, now },
    ).isExpired,
    false,
  );
});
