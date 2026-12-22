import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  ClipboardList,
  Eye,
  Pencil,
  Plus,
  Search,
  UserRound,
  X,
} from "lucide-react";
import FilamentRowsEditor, {
  createEmptyFilamentRow,
} from "./FilamentRowsEditor";
import PriceOverridePanel from "./PriceOverridePanel";
import {
  cancelWorkOrder,
  createCustomer,
  createWorkOrder,
  getCustomers,
  getPrinters,
  getProducts,
  getWorkOrders,
  getWorkshopSettings,
  updatePendingWorkOrder,
  updateWorkOrderStatus,
} from "../services/business";
import {
  calculateAdjustedPricing,
  calculateMultiFilamentCost,
  defaultWorkshopSettings,
  formatCurrency,
  formatPercent,
  getEffectiveVatRate,
  getLocalDateString,
  nonNegativeNumber,
  normalizeOrderFilaments,
  roundMoney,
} from "../utils/business";

const statusLabels = {
  pending: "Pendiente",
  printing: "En impresión",
  post_processing: "Post-procesamiento",
  delivered: "Entregado",
  cancelled: "Cancelado",
};
const statuses = [
  "pending",
  "printing",
  "post_processing",
  "delivered",
  "cancelled",
];
const nextStatus = {
  pending: "printing",
  printing: "post_processing",
  post_processing: "delivered",
  delivered: null,
  cancelled: null,
};
const adjustmentModeLabels = {
  none: "Sin ajuste",
  fixed: "Precio fijo manual",
  amount: "Ajuste en monto",
  percent: "Ajuste porcentual",
};

const numberFmt = new Intl.NumberFormat("es-CO", {
  maximumFractionDigits: 2,
});

function groupConsumedFilaments(order, rollsById) {
  const normalized = normalizeOrderFilaments(order);
  const qty = Math.max(1, Number(order.quantity) || 1);
  const grouped = new Map();
  for (const item of normalized) {
    if (!item.filament_roll_id || item.grams_per_unit <= 0) continue;
    const roll = item.roll ?? rollsById.get(item.filament_roll_id) ?? null;
    const existing = grouped.get(item.filament_roll_id);
    const addGrams = roundMoney(item.grams_per_unit * qty);
    if (existing) {
      existing.consumed_g = roundMoney(existing.consumed_g + addGrams);
    } else {
      grouped.set(item.filament_roll_id, {
        filament_roll_id: item.filament_roll_id,
        label: roll
          ? `${roll.brand} · ${roll.material} · ${roll.color}`
          : "Bobina asignada",
        consumed_g: addGrams,
      });
    }
  }
  return [...grouped.values()];
}

function getOrderTotalCost(order) {
  return roundMoney(
    Number(order.material_cost ?? 0) +
      Number(order.energy_cost ?? 0) +
      Number(order.machine_wear_cost ?? 0) +
      Number(order.labor_cost ?? 0) +
      Number(order.extra_cost ?? 0),
  );
}

export default function OrdersModule({
  rolls,
  onInventoryUpdated,
  initialDraft = null,
  onDraftConsumed = null,
}) {
  const [customers, setCustomers] = useState([]);
  const [orders, setOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [printers, setPrinters] = useState([]);
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  const [modalError, setModalError] = useState("");
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [editingOrder, setEditingOrder] = useState(null);
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [busy, setBusy] = useState(false);

  // Order form controlled state
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerNameInput, setCustomerNameInput] = useState("");
  const [customerConsentChecked, setCustomerConsentChecked] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState("");
  const [selectedPrinterId, setSelectedPrinterId] = useState("");
  const [orderProductName, setOrderProductName] = useState("");
  const [filamentRows, setFilamentRows] = useState(() => [
    createEmptyFilamentRow(),
  ]);
  const [quantity, setQuantity] = useState("1");
  const [hoursEach, setHoursEach] = useState("0");
  const [postProcessingHoursEach, setPostProcessingHoursEach] = useState("0");
  const [extraUnitCost, setExtraUnitCost] = useState("0");
  const [marginPercent, setMarginPercent] = useState(
    String(defaultWorkshopSettings.default_margin_percent),
  );
  const [overrideMode, setOverrideMode] = useState("none");
  const [overrideValue, setOverrideValue] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [orderNotes, setOrderNotes] = useState("");

  // Filters & dialogs
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [cancellationOrder, setCancellationOrder] = useState(null);
  const [recoveryByRoll, setRecoveryByRoll] = useState({});

  const rollsById = useMemo(
    () => new Map(rolls.map((roll) => [roll.id, roll])),
    [rolls],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [
        nextCustomers,
        nextOrders,
        nextSettings,
        nextProducts,
        nextPrinters,
      ] = await Promise.all([
        getCustomers(),
        getWorkOrders(),
        getWorkshopSettings(),
        getProducts(),
        getPrinters(),
      ]);
      setCustomers(nextCustomers);
      setOrders(nextOrders);
      setSettings(nextSettings);
      setProducts(nextProducts);
      setPrinters(nextPrinters);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudieron cargar los pedidos.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const openNewOrderForm = useCallback(
    (draft = null) => {
      setEditingOrder(null);
      setModalError("");
      setSelectedCustomerId("");
      setCustomerNameInput("");
      setCustomerConsentChecked(false);
      setSelectedProductId("");
      setOrderProductName("");
      setDueDate("");

      if (draft) {
        setSelectedPrinterId(draft.printer_id ?? "");
        const rows =
          Array.isArray(draft.filament_rows) && draft.filament_rows.length > 0
            ? draft.filament_rows.map((row) => ({
                ...createEmptyFilamentRow(),
                filament_roll_id: row.filament_roll_id ?? "",
                grams_per_unit: row.grams_per_unit ?? "",
              }))
            : [createEmptyFilamentRow()];
        setFilamentRows(rows);
        setQuantity(String(draft.quantity ?? 1));
        setHoursEach(String(draft.print_hours_per_unit ?? 0));
        setPostProcessingHoursEach(
          String(draft.post_processing_hours_per_unit ?? 0),
        );
        setExtraUnitCost(String(draft.extra_unit_cost ?? 0));
        setMarginPercent(
          String(draft.margin_percent ?? settings.default_margin_percent),
        );
        setOverrideMode(draft.price_adjustment_mode ?? "none");
        setOverrideValue(draft.price_adjustment_value ?? "");
        setOrderNotes(draft.extra_notes ?? "");
      } else {
        setSelectedPrinterId("");
        setFilamentRows([createEmptyFilamentRow()]);
        setQuantity("1");
        setHoursEach("0");
        setPostProcessingHoursEach("0");
        setExtraUnitCost("0");
        setMarginPercent(String(settings.default_margin_percent));
        setOverrideMode("none");
        setOverrideValue("");
        setOrderNotes("");
      }
      setShowOrderForm(true);
    },
    [settings.default_margin_percent],
  );

  // Consume quote draft sent from CostCalculator ("Convertir en pedido")
  useEffect(() => {
    if (!initialDraft || loading) return;
    openNewOrderForm(initialDraft);
    if (onDraftConsumed) onDraftConsumed();
  }, [initialDraft, loading, openNewOrderForm, onDraftConsumed]);

  function openEditOrderForm(order) {
    setEditingOrder(order);
    setModalError("");
    setSelectedCustomerId(order.customer_id ?? "");
    setCustomerNameInput(
      order.customer_id ? "" : order.customer_name === "Cliente ocasional" ? "" : order.customer_name,
    );
    setCustomerConsentChecked(Boolean(!order.customer_id && order.customer_name && order.customer_name !== "Cliente ocasional"));
    setSelectedProductId(order.product_id ?? "");
    setSelectedPrinterId(order.printer_id ?? "");
    setOrderProductName(order.product_name ?? "");
    const existingFilaments = normalizeOrderFilaments(order);
    setFilamentRows(
      existingFilaments.length > 0
        ? existingFilaments.map((item) => ({
            ...createEmptyFilamentRow(),
            filament_roll_id: item.filament_roll_id ?? "",
            grams_per_unit: String(item.grams_per_unit ?? ""),
          }))
        : [createEmptyFilamentRow()],
    );
    const qty = Math.max(1, Number(order.quantity) || 1);
    setQuantity(String(qty));
    setHoursEach(String(order.print_hours_per_unit ?? 0));
    setPostProcessingHoursEach(
      String(order.post_processing_hours_per_unit ?? 0),
    );
    setExtraUnitCost(String(roundMoney(Number(order.extra_cost ?? 0) / qty)));

    const totalCost = getOrderTotalCost(order);
    const suggested = Number(order.suggested_price ?? 0);
    const inferredMargin =
      totalCost > 0
        ? Math.max(0, ((suggested - totalCost) / totalCost) * 100)
        : settings.default_margin_percent;
    setMarginPercent(String(Number(inferredMargin.toFixed(2))));

    const savedMode = order.price_adjustment_mode ?? "none";
    setOverrideMode(savedMode);
    setOverrideValue(
      savedMode === "none" ? "" : String(order.price_adjustment_value ?? ""),
    );
    setDueDate(order.due_date ?? "");
    setOrderNotes(order.notes ?? "");
    setShowOrderForm(true);
  }

  function openCancelModal(order) {
    setModalError("");
    setErrorMessage("");
    const grouped = groupConsumedFilaments(order, rollsById);
    const initial = {};
    for (const item of grouped) {
      initial[item.filament_roll_id] = "0";
    }
    setRecoveryByRoll(initial);
    setCancellationOrder(order);
  }

  const selectedProduct = products.find((p) => p.id === selectedProductId);
  const selectedPrinter = printers.find((p) => p.id === selectedPrinterId);
  const safeQuantity = Math.max(
    1,
    Math.floor(nonNegativeNumber(quantity) || 1),
  );
  const effectiveSettings = useMemo(() => {
    const base = editingOrder
      ? {
          ...settings,
          is_vat_responsible: Boolean(editingOrder.is_vat_responsible),
        }
      : settings;
    return selectedPrinter
      ? {
          ...base,
          printer_power_w: selectedPrinter.power_w,
          machine_wear_per_hour: selectedPrinter.wear_per_hour,
        }
      : base;
  }, [settings, editingOrder, selectedPrinter]);

  const estimate = useMemo(
    () =>
      calculateMultiFilamentCost({
        filamentRows,
        rolls,
        hours: hoursEach,
        settings: effectiveSettings,
        marginPercent,
        postProcessingHours: postProcessingHoursEach,
        extraUnitCost,
        quantity: safeQuantity,
      }),
    [
      filamentRows,
      rolls,
      hoursEach,
      effectiveSettings,
      marginPercent,
      postProcessingHoursEach,
      extraUnitCost,
      safeQuantity,
    ],
  );

  // If no calculated cost and a catalog product has a default price, use it as base suggested price
  const suggestedSubtotal =
    estimate.totalSuggestedPrice > 0
      ? estimate.totalSuggestedPrice
      : roundMoney((selectedProduct?.default_price ?? 0) * safeQuantity);

  const vatRate = editingOrder
    ? editingOrder.is_vat_responsible
      ? nonNegativeNumber(selectedProduct?.vat_rate ?? editingOrder.vat_rate)
      : 0
    : getEffectiveVatRate(effectiveSettings, selectedProduct?.vat_rate);

  const pricing = useMemo(
    () =>
      calculateAdjustedPricing({
        totalCost: estimate.totalCost,
        suggestedSubtotal,
        mode: overrideMode,
        value: overrideValue,
        vatRate,
        isVatResponsible: Boolean(effectiveSettings.is_vat_responsible),
      }),
    [
      estimate.totalCost,
      suggestedSubtotal,
      overrideMode,
      overrideValue,
      vatRate,
      effectiveSettings.is_vat_responsible,
    ],
  );

  const totals = useMemo(
    () =>
      statuses.map((status) => ({
        status,
        count: orders.filter((order) => order.status === status).length,
      })),
    [orders],
  );
  const visibleOrders = orders.filter((order) => {
    const matchesSearch = `${order.product_name} ${order.customer_name}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
    return (
      matchesSearch && (statusFilter === "all" || order.status === statusFilter)
    );
  });
  const fmt = (amount, currency = settings.currency_code) =>
    formatCurrency(amount, currency);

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

  async function handleCreateCustomer(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("privacy_consent") !== "on") {
      setModalError(
        "La autorización del cliente es necesaria para guardarlo en el directorio.",
      );
      return;
    }
    const customer = {
      name: String(form.get("name")).trim(),
      email: String(form.get("email")).trim(),
      phone: String(form.get("phone")).trim(),
      privacy_consent_method: String(form.get("privacy_consent_method")),
    };
    setBusy(true);
    setModalError("");
    try {
      const created = await createCustomer(customer);
      setCustomers((existing) =>
        [...existing, created].sort((left, right) =>
          left.name.localeCompare(right.name),
        ),
      );
      setShowCustomerForm(false);
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : "No se pudo guardar el cliente.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitOrder(event) {
    event.preventDefault();
    setModalError("");

    const customer = customers.find(
      (item) =>
        item.id === selectedCustomerId &&
        item.privacy_consent_status === "granted",
    );
    const enteredCustomerName = customerNameInput.trim();
    const customerName =
      (customer?.name ?? enteredCustomerName) || "Cliente ocasional";

    if (!customer && enteredCustomerName && !customerConsentChecked) {
      setModalError(
        "Confirma que el cliente autorizó guardar su nombre en el pedido o deja el campo vacío para usar “Cliente ocasional”.",
      );
      return;
    }
    if (!orderProductName.trim()) {
      setModalError("El nombre del producto o trabajo es obligatorio.");
      return;
    }

    const parsedQty = Number(quantity);
    if (!Number.isInteger(parsedQty) || parsedQty < 1) {
      setModalError("La cantidad de unidades debe ser un entero mayor o igual a 1.");
      return;
    }
    if (
      Number(hoursEach) < 0 ||
      Number(postProcessingHoursEach) < 0 ||
      Number(extraUnitCost) < 0 ||
      Number(marginPercent) < 0
    ) {
      setModalError("Los tiempos, costos extra y margen no pueden ser negativos.");
      return;
    }

    // Validate every filament row
    const preparedFilaments = [];
    for (let i = 0; i < filamentRows.length; i += 1) {
      const row = filamentRows[i];
      const hasRoll = Boolean(row.filament_roll_id);
      const rawGrams = String(row.grams_per_unit ?? "").trim();
      const hasGrams = rawGrams !== "";
      if (!hasRoll && !hasGrams) continue; // skip completely empty row

      const gramsNum = Number(rawGrams);
      if (!Number.isFinite(gramsNum) || gramsNum < 0) {
        setModalError(`Los gramos de la fila ${i + 1} no pueden ser negativos.`);
        return;
      }
      if (hasRoll && gramsNum <= 0) {
        setModalError(
          `Indica una cantidad de gramos mayor que cero para el filamento ${i + 1}.`,
        );
        return;
      }
      if (!hasRoll && gramsNum > 0) {
        setModalError(
          `Selecciona una bobina del inventario para el filamento ${i + 1}.`,
        );
        return;
      }
      preparedFilaments.push({
        filament_roll_id: row.filament_roll_id,
        grams_per_unit: roundMoney(gramsNum),
      });
    }

    if (overrideMode !== "none" && overrideValue.trim() === "") {
      setModalError(
        "Ingresa el valor del ajuste manual o restablece al precio sugerido.",
      );
      return;
    }
    if (overrideMode === "fixed" && Number(overrideValue) < 0) {
      setModalError("El precio final manual no puede ser negativo.");
      return;
    }

    const input = {
      customer_id: customer?.id ?? null,
      product_id: selectedProduct?.id ?? null,
      filament_roll_id: preparedFilaments[0]?.filament_roll_id ?? null,
      printer_id: selectedPrinter?.id ?? null,
      customer_name: customerName,
      product_name: orderProductName.trim(),
      quantity: parsedQty,
      due_date: dueDate || null,
      material_cost: roundMoney(estimate.totalMaterialCost),
      energy_cost: roundMoney(estimate.totalEnergyCost),
      machine_wear_cost: roundMoney(estimate.totalMachineWearCost),
      labor_cost: roundMoney(estimate.totalLaborCost),
      extra_cost: roundMoney(estimate.totalExtraCost),
      filament_grams_per_unit: roundMoney(estimate.totalGramsPerUnit),
      print_hours_per_unit: roundMoney(nonNegativeNumber(hoursEach)),
      post_processing_hours_per_unit: roundMoney(
        nonNegativeNumber(postProcessingHoursEach),
      ),
      suggested_price: roundMoney(pricing.suggestedSubtotal),
      sale_subtotal: roundMoney(pricing.finalSubtotal),
      vat_rate: pricing.vatRate,
      vat_amount: roundMoney(pricing.vatAmount),
      sale_price: roundMoney(pricing.finalSubtotal + pricing.vatAmount),
      price_adjustment_mode: pricing.isAdjusted ? overrideMode : "none",
      price_adjustment_value: pricing.isAdjusted
        ? roundMoney(Number(overrideValue))
        : 0,
      price_adjustment_amount: roundMoney(pricing.adjustmentAmount),
      price_adjusted: pricing.isAdjusted,
      fiscal_entity_type: editingOrder
        ? editingOrder.fiscal_entity_type
        : settings.entity_type,
      is_vat_responsible: editingOrder
        ? Boolean(editingOrder.is_vat_responsible)
        : Boolean(settings.is_vat_responsible),
      fiscal_tax_regime: editingOrder
        ? editingOrder.fiscal_tax_regime
        : settings.tax_regime,
      fiscal_business_name: editingOrder
        ? editingOrder.fiscal_business_name
        : settings.business_name,
      fiscal_tax_id: editingOrder
        ? editingOrder.fiscal_tax_id
        : settings.tax_id || null,
      document_prefix: editingOrder
        ? editingOrder.document_prefix
        : settings.invoice_prefix,
      currency_code: editingOrder
        ? editingOrder.currency_code
        : settings.currency_code,
      notes: orderNotes.trim() || null,
    };

    setBusy(true);
    try {
      if (editingOrder) {
        await updatePendingWorkOrder(editingOrder.id, input, preparedFilaments);
      } else {
        await createWorkOrder(input, preparedFilaments);
      }
      setShowOrderForm(false);
      setEditingOrder(null);
      await refresh();
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : editingOrder
            ? "No se pudo actualizar el pedido."
            : "No se pudo crear el pedido.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(order, status) {
    setErrorMessage("");
    setBusy(true);
    try {
      await updateWorkOrderStatus(order.id, status);
      setOrders((current) =>
        current.map((item) =>
          item.id === order.id ? { ...item, status } : item,
        ),
      );
      await Promise.all([refresh(), onInventoryUpdated()]);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudo actualizar el pedido.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleCancel(event) {
    event.preventDefault();
    if (!cancellationOrder) return;
    const form = new FormData(event.currentTarget);
    const consumedList =
      cancellationOrder.status === "pending"
        ? []
        : groupConsumedFilaments(cancellationOrder, rollsById);

    const recoveredFilaments = [];
    for (const item of consumedList) {
      const val = Number(recoveryByRoll[item.filament_roll_id] || 0);
      if (!Number.isFinite(val) || val < 0) {
        setModalError("Los gramos recuperados no pueden ser negativos.");
        return;
      }
      if (val > item.consumed_g + 0.005) {
        setModalError(
          `Los gramos recuperados para ${item.label} no pueden superar los ${item.consumed_g} g consumidos.`,
        );
        return;
      }
      recoveredFilaments.push({
        filament_roll_id: item.filament_roll_id,
        recovered_g: roundMoney(val),
      });
    }

    setBusy(true);
    setModalError("");
    try {
      await cancelWorkOrder(
        cancellationOrder.id,
        String(form.get("reason")).trim(),
        0,
        recoveredFilaments.length > 0 ? recoveredFilaments : null,
      );
      setCancellationOrder(null);
      await Promise.all([refresh(), onInventoryUpdated()]);
    } catch (error) {
      setModalError(
        error instanceof Error
          ? error.message
          : "No se pudo cancelar el pedido.",
      );
    } finally {
      setBusy(false);
    }
  }

  const cancellationFilaments = cancellationOrder
    ? groupConsumedFilaments(cancellationOrder, rollsById)
    : [];

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">CLIENTES Y PRODUCCIÓN</p>
          <h1>Pedidos</h1>
          <p className="muted">
            Registra ventas mono o multicolor, ajusta precios y sigue cada
            pedido hasta su entrega.
          </p>
        </div>
        <div className="heading-actions">
          <button
            className="button secondary"
            onClick={() => {
              setModalError("");
              setShowCustomerForm(true);
            }}
            type="button"
          >
            <UserRound size={16} />
            Nuevo cliente
          </button>
          <button
            className="button primary"
            onClick={() => openNewOrderForm(null)}
            type="button"
          >
            <Plus size={17} />
            Crear pedido
          </button>
        </div>
      </div>

      {errorMessage && (
        <p className="message error" role="alert">
          {errorMessage}
        </p>
      )}

      <div className="order-stats">
        {totals.map(({ status, count }) => (
          <article className="order-stat" key={status}>
            <span className={`status-dot ${status}`} />
            <span>{statusLabels[status]}</span>
            <strong>{count}</strong>
          </article>
        ))}
      </div>

      <section className="inventory-panel orders-panel">
        <div className="panel-heading orders-toolbar">
          <div>
            <h2>Seguimiento de producción</h2>
            <p className="muted">
              Actualiza el estado de cada trabajo según avanza el taller. Los
              pedidos pendientes se pueden editar.
            </p>
          </div>
          <div className="order-filters">
            <label className="search-box">
              <Search size={16} />
              <input
                aria-label="Buscar pedidos"
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar pedido o cliente"
                value={search}
              />
            </label>
            <select
              aria-label="Filtrar por estado"
              onChange={(event) => setStatusFilter(event.target.value)}
              value={statusFilter}
            >
              <option value="all">Todos los estados</option>
              {statuses.map((status) => (
                <option key={status} value={status}>
                  {statusLabels[status]}
                </option>
              ))}
            </select>
            <span className="order-count">{visibleOrders.length} pedidos</span>
          </div>
        </div>

        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            Cargando pedidos…
          </div>
        ) : orders.length === 0 ? (
          <div className="empty-state">
            <ClipboardList size={30} />
            <strong>Aún no hay pedidos</strong>
            <span>
              Crea un cliente y registra el primer trabajo de producción.
            </span>
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="empty-state">
            <ClipboardList size={30} />
            <strong>No hay resultados</strong>
            <span>Cambia la búsqueda o el filtro de estado.</span>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="orders-table">
              <thead>
                <tr>
                  <th>Producto / pedido</th>
                  <th>Cliente</th>
                  <th>Entrega</th>
                  <th>Total acordado</th>
                  <th>Producción</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visibleOrders.map((order) => {
                  const totalCost = getOrderTotalCost(order);
                  const filaments = normalizeOrderFilaments(order);
                  return (
                    <tr key={order.id}>
                      <td>
                        <div className="order-product">
                          <strong>{order.product_name}</strong>
                          <small>
                            {order.quantity}{" "}
                            {order.quantity === 1 ? "unidad" : "unidades"} ·
                            Costo {fmt(totalCost, order.currency_code)}
                            {filaments.length > 1
                              ? ` · ${filaments.length} filamentos`
                              : ""}
                            {order.price_adjusted ? " · Precio ajustado" : ""}
                          </small>
                        </div>
                      </td>
                      <td>{order.customer_name}</td>
                      <td>
                        {order.due_date
                          ? new Date(
                              `${order.due_date}T00:00:00`,
                            ).toLocaleDateString("es-CO")
                          : "—"}
                      </td>
                      <td>
                        <strong>
                          {fmt(order.sale_price, order.currency_code)}
                        </strong>
                      </td>
                      <td>
                        <select
                          aria-label={`Estado de ${order.product_name}`}
                          className={`status-select ${order.status}`}
                          disabled={busy || order.status === "cancelled"}
                          onChange={(event) => {
                            void handleStatusChange(order, event.target.value);
                          }}
                          value={order.status}
                        >
                          {statuses
                            .filter(
                              (status) =>
                                status === order.status ||
                                status === nextStatus[order.status],
                            )
                            .map((status) => (
                              <option key={status} value={status}>
                                {statusLabels[status]}
                              </option>
                            ))}
                        </select>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            aria-label={`Ver ${order.product_name}`}
                            className="icon-button"
                            onClick={() => setSelectedOrder(order)}
                            title="Ver detalle"
                            type="button"
                          >
                            <Eye size={15} />
                          </button>
                          {order.status === "pending" && (
                            <button
                              aria-label={`Editar ${order.product_name}`}
                              className="icon-button"
                              disabled={busy}
                              onClick={() => openEditOrderForm(order)}
                              title="Editar pedido pendiente"
                              type="button"
                            >
                              <Pencil size={15} />
                            </button>
                          )}
                          {["pending", "printing", "post_processing"].includes(
                            order.status,
                          ) && (
                            <button
                              aria-label={`Cancelar ${order.product_name}`}
                              className="icon-button danger-icon"
                              disabled={busy}
                              onClick={() => openCancelModal(order)}
                              title="Cancelar pedido"
                              type="button"
                            >
                              <Ban size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedOrder && (() => {
        const orderFilaments = normalizeOrderFilaments(selectedOrder);
        const totalCost = getOrderTotalCost(selectedOrder);
        const subtotal = Number(
          selectedOrder.sale_subtotal ?? selectedOrder.sale_price ?? 0,
        );
        const netProfit = roundMoney(subtotal - totalCost);
        const realMargin =
          totalCost > 0 ? (netProfit / totalCost) * 100 : 0;
        const adjustmentDiff = roundMoney(
          Number(selectedOrder.price_adjustment_amount ?? 0),
        );
        return (
          <div
            className="modal-backdrop"
            role="presentation"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setSelectedOrder(null);
            }}
          >
            <section
              aria-labelledby="order-detail-title"
              aria-modal="true"
              className="modal-card wide-modal"
              role="dialog"
            >
              <div className="modal-heading">
                <div>
                  <p className="eyebrow">DETALLE DEL PEDIDO</p>
                  <h2 id="order-detail-title">{selectedOrder.product_name}</h2>
                </div>
                <button
                  aria-label="Cerrar detalle"
                  className="icon-button"
                  onClick={() => setSelectedOrder(null)}
                  type="button"
                >
                  <X size={18} />
                </button>
              </div>
              <dl className="detail-grid">
                <dt>Cliente</dt>
                <dd>{selectedOrder.customer_name}</dd>
                <dt>Estado</dt>
                <dd>{statusLabels[selectedOrder.status]}</dd>
                <dt>Unidades</dt>
                <dd>{selectedOrder.quantity}</dd>
                <dt>Entrega</dt>
                <dd>
                  {selectedOrder.due_date
                    ? new Date(
                        `${selectedOrder.due_date}T00:00:00`,
                      ).toLocaleDateString("es-CO")
                    : "Sin fecha"}
                </dd>
                <dt>Filamentos</dt>
                <dd>
                  {orderFilaments.length === 0 ? (
                    `${selectedOrder.filament_grams_per_unit * selectedOrder.quantity} g · ${fmt(selectedOrder.material_cost, selectedOrder.currency_code)}`
                  ) : (
                    <ul className="order-filaments-list order-filaments-detail">
                      {orderFilaments.map((item) => {
                        const roll =
                          item.roll ?? rollsById.get(item.filament_roll_id);
                        const totalG = roundMoney(
                          item.grams_per_unit * selectedOrder.quantity,
                        );
                        return (
                          <li key={item.id ?? item.filament_roll_id}>
                            <span>
                              {roll
                                ? `${roll.brand} · ${roll.material} · ${roll.color}`
                                : "Bobina asignada"}{" "}
                              ({numberFmt.format(item.grams_per_unit)} g/u ·{" "}
                              {numberFmt.format(totalG)} g total)
                            </span>
                            <strong>
                              {fmt(
                                item.material_cost,
                                selectedOrder.currency_code,
                              )}
                            </strong>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </dd>
                <dt>Energía</dt>
                <dd>
                  {fmt(selectedOrder.energy_cost, selectedOrder.currency_code)}
                </dd>
                <dt>Desgaste</dt>
                <dd>
                  {fmt(
                    selectedOrder.machine_wear_cost,
                    selectedOrder.currency_code,
                  )}
                </dd>
                <dt>Mano de obra / postprocesamiento</dt>
                <dd>
                  {selectedOrder.post_processing_hours_per_unit ?? 0} h/u ·{" "}
                  {fmt(selectedOrder.labor_cost ?? 0, selectedOrder.currency_code)}
                </dd>
                {Number(selectedOrder.extra_cost ?? 0) > 0 && (
                  <>
                    <dt>Costos extra (empaque / otros)</dt>
                    <dd>
                      {fmt(selectedOrder.extra_cost, selectedOrder.currency_code)}
                    </dd>
                  </>
                )}
                <dt>Costo total estimado</dt>
                <dd>{fmt(totalCost, selectedOrder.currency_code)}</dd>
                <dt>
                  {selectedOrder.is_vat_responsible
                    ? "Precio sugerido original (sin IVA)"
                    : "Precio sugerido original"}
                </dt>
                <dd>
                  {fmt(
                    selectedOrder.suggested_price,
                    selectedOrder.currency_code,
                  )}
                </dd>
                {selectedOrder.price_adjusted && (
                  <>
                    <dt>Ajuste manual aplicado</dt>
                    <dd
                      className={
                        adjustmentDiff < 0 ? "text-orange" : "text-green"
                      }
                    >
                      {adjustmentModeLabels[selectedOrder.price_adjustment_mode] ??
                        "Ajustado"}{" "}
                      · {adjustmentDiff > 0 ? "+" : ""}
                      {fmt(adjustmentDiff, selectedOrder.currency_code)}
                    </dd>
                  </>
                )}
                <dt>Subtotal final</dt>
                <dd>{fmt(subtotal, selectedOrder.currency_code)}</dd>
                <dt>Ganancia neta / Margen real</dt>
                <dd className={netProfit < 0 ? "text-danger" : "text-blue"}>
                  {fmt(netProfit, selectedOrder.currency_code)} (
                  {formatPercent(realMargin)} sobre costo)
                </dd>
                {selectedOrder.is_vat_responsible && (
                  <>
                    <dt>IVA ({(selectedOrder.vat_rate * 100).toFixed(2)}%)</dt>
                    <dd>
                      {fmt(
                        selectedOrder.vat_amount,
                        selectedOrder.currency_code,
                      )}
                    </dd>
                  </>
                )}
                <dt>Total acordado</dt>
                <dd>
                  {fmt(selectedOrder.sale_price, selectedOrder.currency_code)}
                </dd>
                {selectedOrder.notes && (
                  <>
                    <dt>Notas</dt>
                    <dd>{selectedOrder.notes}</dd>
                  </>
                )}
                <dt>Creado</dt>
                <dd>
                  {new Date(selectedOrder.created_at).toLocaleString("es-CO")}
                </dd>
              </dl>
              {selectedOrder.status === "pending" && (
                <div className="form-actions" style={{ marginTop: 18 }}>
                  <button
                    className="button secondary"
                    onClick={() => {
                      const target = selectedOrder;
                      setSelectedOrder(null);
                      openEditOrderForm(target);
                    }}
                    type="button"
                  >
                    <Pencil size={15} />
                    Editar pedido
                  </button>
                </div>
              )}
            </section>
          </div>
        );
      })()}

      {cancellationOrder && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy)
              setCancellationOrder(null);
          }}
        >
          <section
            aria-labelledby="cancel-order-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">CANCELACIÓN SEGURA</p>
                <h2 id="cancel-order-title">
                  Cancelar {cancellationOrder.product_name}
                </h2>
                <p className="muted">{cancellationOrder.customer_name}</p>
              </div>
              <button
                aria-label="Cerrar"
                className="icon-button"
                disabled={busy}
                onClick={() => setCancellationOrder(null)}
                type="button"
              >
                <X size={18} />
              </button>
            </div>
            <form
              className="form-stack"
              onSubmit={(event) => void handleCancel(event)}
            >
              <p className="message info">
                {cancellationOrder.status === "pending"
                  ? "Este pedido aún no ha consumido material."
                  : cancellationFilaments.length > 0
                    ? "Indica cuántos gramos reales se recuperaron de cada bobina; el resto quedará contado como consumo."
                    : "Este pedido no tiene consumo de filamento asociado."}{" "}
                Si tiene abonos, registra primero su devolución desde el módulo
                Devoluciones.
              </p>

              {cancellationOrder.status !== "pending" &&
                cancellationFilaments.map((item) => (
                  <div className="recovery-row" key={item.filament_roll_id}>
                    <div>
                      <strong>{item.label}</strong>
                      <small>
                        Consumido: {numberFmt.format(item.consumed_g)} g
                      </small>
                    </div>
                    <input
                      aria-label={`Gramos recuperados de ${item.label}`}
                      max={item.consumed_g}
                      min="0"
                      onChange={(event) =>
                        setRecoveryByRoll((prev) => ({
                          ...prev,
                          [item.filament_roll_id]: event.target.value,
                        }))
                      }
                      required
                      step="0.01"
                      type="number"
                      value={recoveryByRoll[item.filament_roll_id] ?? "0"}
                    />
                  </div>
                ))}

              <label>
                Motivo (opcional)
                <input
                  autoFocus
                  maxLength={500}
                  name="reason"
                  placeholder="Describe brevemente el motivo"
                />
              </label>

              {modalError && (
                <p className="message error" role="alert">
                  {modalError}
                </p>
              )}

              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setCancellationOrder(null)}
                  type="button"
                >
                  Volver
                </button>
                <button
                  className="button primary danger-button"
                  disabled={busy}
                  type="submit"
                >
                  {busy ? "Cancelando…" : "Confirmar cancelación"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showOrderForm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy) {
              setShowOrderForm(false);
              setEditingOrder(null);
            }
          }}
        >
          <section
            aria-labelledby="order-title"
            aria-modal="true"
            className="modal-card wide-modal"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">
                  {editingOrder ? "EDITAR PENDIENTE" : "PRODUCCIÓN"}
                </p>
                <h2 id="order-title">
                  {editingOrder ? "Editar pedido" : "Crear pedido"}
                </h2>
              </div>
              <button
                aria-label="Cerrar"
                className="icon-button"
                disabled={busy}
                onClick={() => {
                  setShowOrderForm(false);
                  setEditingOrder(null);
                }}
                type="button"
              >
                <X size={18} />
              </button>
            </div>

            <form className="form-stack" onSubmit={handleSubmitOrder}>
              <div className="field-grid">
                <label className="span-two">
                  Cliente registrado
                  <select
                    onChange={(event) => {
                      const nextId = event.target.value;
                      setSelectedCustomerId(nextId);
                      if (nextId) {
                        setCustomerNameInput("");
                        setCustomerConsentChecked(false);
                      }
                    }}
                    value={selectedCustomerId}
                  >
                    <option value="">Pedido sin cliente registrado</option>
                    {customers
                      .filter(
                        (customer) =>
                          customer.privacy_consent_status === "granted" ||
                          customer.id === editingOrder?.customer_id,
                      )
                      .map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.name}
                        </option>
                      ))}
                  </select>
                </label>

                <label className="span-two">
                  Nombre del cliente ocasional (opcional)
                  <input
                    disabled={Boolean(selectedCustomerId)}
                    maxLength={120}
                    onChange={(event) =>
                      setCustomerNameInput(event.target.value)
                    }
                    placeholder={
                      selectedCustomerId
                        ? "Se usará el cliente seleccionado arriba"
                        : "Cliente ocasional"
                    }
                    value={customerNameInput}
                  />
                </label>

                {!selectedCustomerId && customerNameInput.trim() && (
                  <label className="checkbox-field span-two">
                    <input
                      checked={customerConsentChecked}
                      onChange={(event) =>
                        setCustomerConsentChecked(event.target.checked)
                      }
                      type="checkbox"
                    />
                    Confirmo que el cliente autorizó incluir su nombre en este
                    pedido.
                  </label>
                )}

                <label>
                  Plantilla del catálogo
                  <select
                    onChange={(event) => {
                      const product = products.find(
                        (item) => item.id === event.target.value,
                      );
                      setSelectedProductId(product?.id ?? "");
                      if (product) {
                        setOrderProductName(product.name ?? "");
                        setHoursEach(String(product.hours_per_unit ?? 0));
                        setPostProcessingHoursEach(
                          String(product.post_processing_hours_per_unit ?? 0),
                        );
                        const fallbackRow = {
                          ...createEmptyFilamentRow(),
                          grams_per_unit: String(product.grams_per_unit ?? 0),
                        };
                        setFilamentRows((current) => {
                          if (current.length === 0) {
                            return [fallbackRow];
                          }
                          return current.map((row, index) =>
                            index === 0
                              ? {
                                  ...row,
                                  grams_per_unit: String(
                                    product.grams_per_unit ?? 0,
                                  ),
                                }
                              : row,
                          );
                        });
                      }
                    }}
                    value={selectedProductId}
                  >
                    <option value="">Trabajo personalizado</option>
                    {products.map((product) => (
                      <option key={product.id} value={product.id}>
                        {product.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Impresora
                  <select
                    onChange={(event) =>
                      setSelectedPrinterId(event.target.value)
                    }
                    value={selectedPrinterId}
                  >
                    <option value="">Usar parámetros promedio</option>
                    {printers
                      .filter(
                        (printer) =>
                          printer.status !== "inactive" ||
                          printer.id === editingOrder?.printer_id,
                      )
                      .map((printer) => (
                        <option key={printer.id} value={printer.id}>
                          {printer.name} · {printer.power_w} W
                        </option>
                      ))}
                  </select>
                </label>

                <label className="span-two">
                  Producto o trabajo
                  <input
                    autoFocus
                    maxLength={160}
                    onChange={(event) =>
                      setOrderProductName(event.target.value)
                    }
                    placeholder="Ej. Soporte personalizado bicolor"
                    required
                    value={orderProductName}
                  />
                </label>
              </div>

              <FilamentRowsEditor
                currencyCode={
                  editingOrder?.currency_code ?? settings.currency_code
                }
                onAddRow={() => {
                  const newRow = createEmptyFilamentRow();
                  setFilamentRows((current) => [...current, newRow]);
                }}
                onRemoveRow={(rowId) =>
                  setFilamentRows((current) =>
                    current.filter((row) => row.id !== rowId),
                  )
                }
                onUpdateRow={(rowId, patch) =>
                  setFilamentRows((current) =>
                    current.map((row) =>
                      row.id === rowId ? { ...row, ...patch } : row,
                    ),
                  )
                }
                quantity={safeQuantity}
                rolls={rolls}
                rows={filamentRows}
              />

              <div className="field-grid">
                <label>
                  Unidades
                  <input
                    min="1"
                    onChange={(event) => setQuantity(event.target.value)}
                    required
                    step="1"
                    type="number"
                    value={quantity}
                  />
                </label>
                <label>
                  Impresión por unidad (h)
                  <input
                    min="0"
                    onChange={(event) => setHoursEach(event.target.value)}
                    required
                    step="0.1"
                    type="number"
                    value={hoursEach}
                  />
                </label>
                <label>
                  Postprocesamiento por unidad (h)
                  <input
                    min="0"
                    onChange={(event) =>
                      setPostProcessingHoursEach(event.target.value)
                    }
                    required
                    step="0.1"
                    type="number"
                    value={postProcessingHoursEach}
                  />
                </label>
                <label>
                  Costos extra / pieza (empaque, etc.)
                  <input
                    min="0"
                    onChange={(event) => setExtraUnitCost(event.target.value)}
                    step="1"
                    type="number"
                    value={extraUnitCost}
                  />
                </label>
                <label>
                  Margen (% sobre costo)
                  <input
                    min="0"
                    onChange={(event) => setMarginPercent(event.target.value)}
                    required
                    step="1"
                    type="number"
                    value={marginPercent}
                  />
                </label>
                <label>
                  Fecha de entrega
                  <input
                    min={editingOrder ? undefined : getLocalDateString()}
                    onChange={(event) => setDueDate(event.target.value)}
                    type="date"
                    value={dueDate}
                  />
                </label>
                <label className="span-two">
                  Notas del pedido (opcional)
                  <input
                    maxLength={500}
                    onChange={(event) => setOrderNotes(event.target.value)}
                    placeholder="Detalles de empaque, colores o entrega…"
                    value={orderNotes}
                  />
                </label>
              </div>

              <div className="order-summary-strip">
                <div>
                  <span>Material total</span>
                  <strong>{fmt(estimate.totalMaterialCost)}</strong>
                </div>
                {estimate.filamentBreakdown.filter(
                  (item) => item.roll && item.gramsPerUnit > 0,
                ).length > 1 &&
                  estimate.filamentBreakdown
                    .filter((item) => item.roll && item.gramsPerUnit > 0)
                    .map((item) => (
                      <div className="estimate-subitem" key={item.id}>
                        <span>
                          ↳ {item.roll.brand} · {item.roll.material} ·{" "}
                          {item.roll.color} ({numberFmt.format(item.totalGrams)}{" "}
                          g)
                        </span>
                        <strong>{fmt(item.totalMaterialCost)}</strong>
                      </div>
                    ))}
                <div>
                  <span>Energía + desgaste</span>
                  <strong>
                    {fmt(
                      estimate.totalEnergyCost + estimate.totalMachineWearCost,
                    )}
                  </strong>
                </div>
                <div>
                  <span>Mano de obra + extras</span>
                  <strong>
                    {fmt(estimate.totalLaborCost + estimate.totalExtraCost)}
                  </strong>
                </div>
              </div>

              <PriceOverridePanel
                currencyCode={
                  editingOrder?.currency_code ?? settings.currency_code
                }
                isVatResponsible={Boolean(effectiveSettings.is_vat_responsible)}
                mode={overrideMode}
                onModeChange={handleOverrideModeChange}
                onReset={() => {
                  setOverrideMode("none");
                  setOverrideValue("");
                }}
                onValueChange={setOverrideValue}
                pricing={pricing}
                totalCost={estimate.totalCost}
                value={overrideValue}
              />

              <p className="message info">
                Al cambiar el pedido a “En impresión”, Supabase descontará
                atómicamente todos los filamentos asignados y registrará cada
                movimiento en el inventario.
              </p>

              {modalError && (
                <p className="message error" role="alert">
                  {modalError}
                </p>
              )}

              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => {
                    setShowOrderForm(false);
                    setEditingOrder(null);
                  }}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  type="submit"
                >
                  {busy
                    ? "Guardando…"
                    : editingOrder
                      ? "Guardar cambios"
                      : "Guardar pedido"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {showCustomerForm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy)
              setShowCustomerForm(false);
          }}
        >
          <section
            aria-labelledby="customer-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">CLIENTES</p>
                <h2 id="customer-title">Nuevo cliente</h2>
              </div>
              <button
                aria-label="Cerrar"
                className="icon-button"
                disabled={busy}
                onClick={() => setShowCustomerForm(false)}
                type="button"
              >
                <X size={18} />
              </button>
            </div>
            <form className="form-stack" onSubmit={handleCreateCustomer}>
              <p className="message info">
                Este registro agregará al cliente al directorio del taller.
                Confirma que autorizó guardar sus datos para gestionar
                cotizaciones, pedidos y comunicaciones relacionadas.
              </p>
              <label>
                Nombre
                <input autoFocus maxLength={120} name="name" required />
              </label>
              <label>
                Correo electrónico
                <input autoComplete="email" name="email" type="email" />
              </label>
              <label>
                Teléfono
                <input autoComplete="tel" name="phone" />
              </label>
              <label className="checkbox-field">
                <input name="privacy_consent" required type="checkbox" />
                El cliente autorizó el tratamiento de sus datos y recibió
                información sobre su uso.
              </label>
              <label>
                Medio por el que se obtuvo la autorización
                <select
                  defaultValue="written"
                  name="privacy_consent_method"
                  required
                >
                  <option value="written">Escrita</option>
                  <option value="verbal">Verbal</option>
                  <option value="digital">Digital</option>
                  <option value="other">Otro medio</option>
                </select>
              </label>
              {modalError && (
                <p className="message error" role="alert">
                  {modalError}
                </p>
              )}
              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setShowCustomerForm(false)}
                  type="button"
                >
                  Cancelar
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  type="submit"
                >
                  {busy ? "Guardando…" : "Guardar cliente"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
