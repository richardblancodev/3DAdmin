import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateAdjustedPricing,
  calculateMultiFilamentCost,
  defaultWorkshopSettings,
  estimatePrintCost,
  nonNegativeNumber,
  normalizeOrderFilaments,
  roundMoney,
} from "../src/utils/business.js";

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
