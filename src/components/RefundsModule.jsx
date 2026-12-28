import { useCallback, useEffect, useMemo, useState } from "react";
import { Banknote, CircleDollarSign, RotateCcw, Search } from "lucide-react";
import { useI18n } from "../i18n";
import { getWorkOrders, getWorkshopSettings } from "../services/business";
import {
  getOrderPayments,
  getOrderRefunds,
  recordOrderRefund,
} from "../services/payments";
import {
  defaultWorkshopSettings,
  formatCurrency,
  getCurrencyLocale,
} from "../utils/business";

export default function RefundsModule() {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const refundMethodLabels = {
    cash: isEn ? "Cash" : "Efectivo",
    transfer: isEn ? "Bank transfer" : "Transferencia",
    card: isEn ? "Card" : "Tarjeta",
    other: isEn ? "Other" : "Otro",
  };

  const [orders, setOrders] = useState([]);
  const [payments, setPayments] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [formError, setFormError] = useState("");
  const [search, setSearch] = useState("");
  const [selectedPayment, setSelectedPayment] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [nextOrders, nextPayments, nextRefunds, nextSettings] =
        await Promise.all([
          getWorkOrders(),
          getOrderPayments(),
          getOrderRefunds(),
          getWorkshopSettings(),
        ]);
      setOrders(nextOrders);
      setPayments(nextPayments);
      setRefunds(nextRefunds);
      setSettings(nextSettings);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not load refunds."
            : "No se pudieron cargar las devoluciones.",
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const ordersById = useMemo(
    () => new Map(orders.map((order) => [order.id, order])),
    [orders],
  );
  const refundedByPayment = useMemo(() => {
    const totals = new Map();
    for (const refund of refunds)
      totals.set(
        refund.payment_id,
        (totals.get(refund.payment_id) ?? 0) + Number(refund.amount ?? 0),
      );
    return totals;
  }, [refunds]);
  const refundablePayments = payments.filter((payment) => {
    const order = ordersById.get(payment.order_id);
    return (
      order?.status !== "cancelled" &&
      order?.status !== "delivered" &&
      Number(payment.amount ?? 0) - (refundedByPayment.get(payment.id) ?? 0) >
        0.005
    );
  });
  const visiblePayments = refundablePayments.filter((payment) => {
    const order = ordersById.get(payment.order_id);
    return `${order?.product_name ?? ""} ${order?.customer_name ?? ""}`
      .toLowerCase()
      .includes(search.trim().toLowerCase());
  });
  const totalRefunded = refunds.reduce(
    (total, refund) => total + Number(refund.amount ?? 0),
    0,
  );
  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);
  const dateLocale = getCurrencyLocale(settings.currency_code, settings.locale);

  async function handleRefund(event) {
    event.preventDefault();
    if (!selectedPayment) return;
    const form = new FormData(event.currentTarget);
    const amount = Number(form.get("amount"));
    const available =
      selectedPayment.amount - (refundedByPayment.get(selectedPayment.id) ?? 0);
    if (!Number.isFinite(amount) || amount <= 0 || amount > available + 0.004) {
      setFormError(
        isEn
          ? "Amount must be greater than zero and cannot exceed the available payment balance."
          : "El importe debe ser mayor que cero y no superar el saldo disponible del pago.",
      );
      return;
    }
    setBusy(true);
    setFormError("");
    try {
      await recordOrderRefund({
        paymentId: selectedPayment.id,
        amount,
        refundMethod: String(form.get("refund_method")),
        notes: String(form.get("notes")).trim(),
      });
      setSelectedPayment(null);
      await refresh();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not record refund."
            : "No se pudo registrar la devolución.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isEn ? "PAYMENT ADJUSTMENTS" : "AJUSTES DE COBRO"}
          </p>
          <h1>{isEn ? "Refunds" : "Devoluciones"}</h1>
          <p className="muted">
            {isEn
              ? "Record manual refunds without deleting the original payment history."
              : "Registra reembolsos manuales sin borrar el historial original del pago."}
          </p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={() => void refresh()}
          type="button"
        >
          {isEn ? "Refresh" : "Actualizar"}
        </button>
      </div>
      {errorMessage && (
        <p className="message error" role="alert">
          {errorMessage}
        </p>
      )}
      <p className="message info">
        {isEn
          ? "Confirm the refund outside the app and record it here. Delivered orders use the Product Returns module."
          : "Confirma el reembolso fuera de la aplicación y regístralo aquí. Los pedidos entregados usan el módulo de Devoluciones de producto."}
      </p>
      <div className="stats-grid">
        <article className="stat-card">
          <span className="stat-icon purple">
            <RotateCcw size={18} />
          </span>
          <span className="stat-label">
            {isEn ? "Total refunded" : "Total devuelto"}
          </span>
          <strong>{fmt(totalRefunded)}</strong>
          <small>
            {refunds.length} {isEn ? "refunds recorded" : "devoluciones registradas"}
          </small>
        </article>
        <article className="stat-card">
          <span className="stat-icon blue">
            <Banknote size={18} />
          </span>
          <span className="stat-label">
            {isEn ? "Refundable payments" : "Pagos con saldo reembolsable"}
          </span>
          <strong>{refundablePayments.length}</strong>
          <small>
            {isEn
              ? "Partial or full refund available"
              : "Se puede devolver una parte o el total"}
          </small>
        </article>
      </div>
      <section className="inventory-panel">
        <div className="panel-heading orders-toolbar">
          <div>
            <h2>
              {isEn
                ? "Payments available to refund"
                : "Pagos disponibles para devolver"}
            </h2>
            <p className="muted">
              {isEn
                ? "Each refund remains linked to the original payment and order."
                : "Cada devolución queda asociada al abono y al pedido originales."}
            </p>
          </div>
          <label className="search-box">
            <Search size={16} />
            <input
              aria-label={isEn ? "Search payments" : "Buscar pagos"}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={
                isEn ? "Search order or customer" : "Buscar pedido o cliente"
              }
              value={search}
            />
          </label>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {isEn ? "Loading payments…" : "Cargando pagos…"}
          </div>
        ) : visiblePayments.length === 0 ? (
          <div className="empty-state">
            <CircleDollarSign size={30} />
            <strong>
              {refundablePayments.length === 0
                ? isEn
                  ? "No payments to refund"
                  : "No hay pagos para devolver"
                : isEn
                  ? "No results"
                  : "No hay resultados"}
            </strong>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{isEn ? "Order" : "Pedido"}</th>
                  <th>{isEn ? "Customer" : "Cliente"}</th>
                  <th>{isEn ? "Payment date" : "Fecha del pago"}</th>
                  <th>{isEn ? "Payment" : "Abono"}</th>
                  <th>{isEn ? "Refunded" : "Ya devuelto"}</th>
                  <th>{isEn ? "Available" : "Disponible"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {visiblePayments.map((payment) => {
                  const order = ordersById.get(payment.order_id);
                  const refunded = refundedByPayment.get(payment.id) ?? 0;
                  return (
                    <tr key={payment.id}>
                      <td>
                        <strong>
                          {order?.product_name ?? (isEn ? "Order" : "Pedido")}
                        </strong>
                      </td>
                      <td>{order?.customer_name ?? "—"}</td>
                      <td>
                        {new Date(payment.created_at).toLocaleDateString(
                          dateLocale,
                        )}
                      </td>
                      <td>{fmt(payment.amount)}</td>
                      <td>{fmt(refunded)}</td>
                      <td>
                        <strong>{fmt(payment.amount - refunded)}</strong>
                      </td>
                      <td>
                        <button
                          className="button secondary payment-action"
                          onClick={() => {
                            setFormError("");
                            setSelectedPayment(payment);
                          }}
                          type="button"
                        >
                          <RotateCcw size={15} />
                          {isEn ? "Refund" : "Devolver"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="inventory-panel">
        <div className="panel-heading">
          <div>
            <h2>
              {isEn ? "Refund history" : "Historial de devoluciones"}
            </h2>
            <p className="muted">
              {isEn
                ? "Refunds are immutable audit records."
                : "Las devoluciones quedan registradas y no se pueden borrar desde la aplicación."}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {isEn ? "Loading history…" : "Cargando historial…"}
          </div>
        ) : refunds.length === 0 ? (
          <div className="empty-state">
            <RotateCcw size={28} />
            <strong>
              {isEn ? "No refunds yet" : "Aún no hay devoluciones"}
            </strong>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{isEn ? "Date" : "Fecha"}</th>
                  <th>{isEn ? "Order" : "Pedido"}</th>
                  <th>{isEn ? "Customer" : "Cliente"}</th>
                  <th>{isEn ? "Method" : "Método"}</th>
                  <th>{isEn ? "Note" : "Nota"}</th>
                  <th>{isEn ? "Amount" : "Importe"}</th>
                </tr>
              </thead>
              <tbody>
                {refunds.slice(0, 100).map((refund) => {
                  const order = ordersById.get(refund.order_id);
                  return (
                    <tr key={refund.id}>
                      <td>
                        {new Date(refund.created_at).toLocaleString(dateLocale)}
                      </td>
                      <td>
                        {order?.product_name ?? (isEn ? "Order" : "Pedido")}
                      </td>
                      <td>{order?.customer_name ?? "—"}</td>
                      <td>{refundMethodLabels[refund.refund_method]}</td>
                      <td>{refund.notes || "—"}</td>
                      <td>
                        <strong>{fmt(refund.amount)}</strong>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selectedPayment && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy)
              setSelectedPayment(null);
          }}
        >
          <section
            aria-labelledby="refund-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">
                  {isEn ? "RECORD REFUND" : "REGISTRO DE DEVOLUCIÓN"}
                </p>
                <h2 id="refund-title">
                  {isEn ? "Refund a payment" : "Devolver un pago"}
                </h2>
                <p className="muted">
                  {ordersById.get(selectedPayment.order_id)?.product_name} ·{" "}
                  {ordersById.get(selectedPayment.order_id)?.customer_name}
                </p>
              </div>
            </div>
            <form
              className="form-stack"
              onSubmit={(event) => void handleRefund(event)}
            >
              <p className="message info">
                {isEn ? "Available balance:" : "Saldo disponible:"}{" "}
                <strong>
                  {fmt(
                    selectedPayment.amount -
                      (refundedByPayment.get(selectedPayment.id) ?? 0),
                  )}
                </strong>
              </p>
              {formError && (
                <p className="message error" role="alert">
                  {formError}
                </p>
              )}
              <label>
                {isEn ? "Refund amount" : "Importe a devolver"}
                <input
                  autoFocus
                  max={
                    selectedPayment.amount -
                    (refundedByPayment.get(selectedPayment.id) ?? 0)
                  }
                  min="0.01"
                  name="amount"
                  required
                  step="0.01"
                  type="number"
                />
              </label>
              <label>
                {isEn ? "Refund method" : "Método de devolución"}
                <select defaultValue="transfer" name="refund_method">
                  <option value="cash">{refundMethodLabels.cash}</option>
                  <option value="transfer">
                    {refundMethodLabels.transfer}
                  </option>
                  <option value="card">{refundMethodLabels.card}</option>
                  <option value="other">{refundMethodLabels.other}</option>
                </select>
              </label>
              <label>
                {isEn ? "Note (optional)" : "Nota (opcional)"}
                <input
                  maxLength={500}
                  name="notes"
                  placeholder={
                    isEn ? "Reference or reason" : "Referencia o motivo"
                  }
                />
              </label>
              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setSelectedPayment(null)}
                  type="button"
                >
                  {isEn ? "Cancel" : "Cancelar"}
                </button>
                <button
                  className="button primary"
                  disabled={busy}
                  type="submit"
                >
                  {busy
                    ? isEn
                      ? "Saving…"
                      : "Guardando…"
                    : isEn
                      ? "Record refund"
                      : "Registrar devolución"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
