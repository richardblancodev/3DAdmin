import { useCallback, useEffect, useState } from "react";
import { FileText, Printer } from "lucide-react";
import { useI18n } from "../i18n";
import { getWorkOrders, getWorkshopSettings } from "../services/business";
import {
  defaultWorkshopSettings,
  formatCurrency,
  getCurrencyLocale,
} from "../utils/business";

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => {
    const entities = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

function createQuotationHtml(order, { lang, t, locale }) {
  const prefix = order.document_prefix || "COT";
  const orderReference = order.id.replaceAll("-", "").slice(-8).toUpperCase();
  const number = `${prefix}-${orderReference}`;
  const currency = order.currency_code || "COP";
  const effectiveLocale = getCurrencyLocale(currency, locale);
  const fmt = (amount) => formatCurrency(amount, currency, effectiveLocale);
  const subtotal = order.sale_subtotal ?? order.sale_price;
  const vatRate = order.vat_rate ?? 0;
  const vatAmount = order.vat_amount ?? 0;
  const taxLabel = order.tax_label || "IVA";
  const businessName =
    order.fiscal_business_name || t("common.appName");
  const taxId = order.fiscal_tax_id
    ? `<p>${escapeHtml(t("fiscal.taxIdLabel"))}: ${escapeHtml(order.fiscal_tax_id)}</p>`
    : "";
  const issueDate = new Date(order.created_at).toLocaleDateString(effectiveLocale);
  const entityLabel =
    order.fiscal_entity_type === "JURIDICAL_PERSON_SAS"
      ? t("settings.entityCompany")
      : t("settings.entityNatural");
  const regimeLabel =
    order.fiscal_tax_regime === "ORDINARY"
      ? t("settings.regimeOrdinary")
      : order.fiscal_tax_regime === "SIMPLE"
        ? t("settings.regimeSimple")
        : t("settings.regimeNotApplicable");
  const vatLine = order.is_vat_responsible
    ? `<tr><th>${escapeHtml(taxLabel)} (${(vatRate * 100).toFixed(2)}%)</th><td>${escapeHtml(fmt(vatAmount))}</td></tr>`
    : `<tr><th>${escapeHtml(taxLabel)}</th><td>${escapeHtml(t("fiscal.taxNotApplied"))}</td></tr>`;

  return `<!doctype html>
<html lang="${escapeHtml(lang)}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(number)} - ${escapeHtml(t("fiscal.docTitle"))}</title>
    <style>
      body { color: #0f2137; font: 15px Arial, sans-serif; margin: 0 auto; max-width: 800px; padding: 48px 36px; }
      header { border-bottom: 2px solid #005691; margin-bottom: 28px; padding-bottom: 18px; }
      h1 { color: #0f2137; font-size: 26px; margin: 0 0 8px; }
      h2 { font-size: 18px; margin: 30px 0 12px; }
      p { margin: 5px 0; }
      .muted { color: #4a5568; }
      .banner { background: #fff4db; border: 1px solid #f0d18f; border-radius: 6px; color: #684b12; font-weight: 700; margin: 22px 0; padding: 12px; text-align: center; }
      table { border-collapse: collapse; margin-top: 18px; width: 100%; }
      th, td { border-bottom: 1px solid #e2e8f0; padding: 12px 8px; text-align: left; }
      .totals { margin-left: auto; max-width: 360px; }
      .grand-total { font-size: 19px; font-weight: 700; }
      footer { border-top: 1px solid #e2e8f0; color: #4a5568; font-size: 12px; margin-top: 42px; padding-top: 16px; }
      @media print { body { padding: 0; } .banner { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
    </style>
  </head>
  <body>
    <header>
      <h1>${escapeHtml(businessName)}</h1>
      ${taxId}
      <p class="muted">${escapeHtml(entityLabel)} · ${escapeHtml(regimeLabel)}</p>
    </header>
    <h2>${escapeHtml(t("fiscal.docTitle"))}</h2>
    <p><strong>${escapeHtml(t("fiscal.reference"))}:</strong> ${escapeHtml(number)}</p>
    <p><strong>${escapeHtml(t("common.date"))}:</strong> ${escapeHtml(issueDate)}</p>
    <p><strong>${escapeHtml(t("fiscal.customer"))}:</strong> ${escapeHtml(order.customer_name)}</p>
    <p><strong>${escapeHtml(t("fiscal.order"))}:</strong> ${escapeHtml(order.product_name)}</p>
    <p><strong>${escapeHtml(t("common.status"))}:</strong> ${escapeHtml(t(`statuses.${order.status}`) || order.status)}</p>
    <table>
      <thead><tr><th>${escapeHtml(t("fiscal.concept"))}</th><th>${escapeHtml(t("common.quantity"))}</th><th>${escapeHtml(t("fiscal.amount"))}</th></tr></thead>
      <tbody><tr><td>${escapeHtml(order.product_name)}</td><td>${escapeHtml(order.quantity)}</td><td>${escapeHtml(fmt(subtotal))}</td></tr></tbody>
    </table>
    <table class="totals">
      <tbody>
        <tr><th>${escapeHtml(t("common.subtotal"))}</th><td>${escapeHtml(fmt(subtotal))}</td></tr>
        ${vatLine}
        <tr class="grand-total"><th>${escapeHtml(t("common.total"))}</th><td>${escapeHtml(fmt(order.sale_price))}</td></tr>
      </tbody>
    </table>
    <div class="banner">${escapeHtml(t("fiscal.banner"))}</div>
    <footer>${escapeHtml(t("fiscal.footer"))}</footer>
  </body>
</html>`;
}

export default function FiscalModule() {
  const { lang, t } = useI18n();
  const [orders, setOrders] = useState([]);
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [nextOrders, nextSettings] = await Promise.all([
        getWorkOrders(),
        getWorkshopSettings(),
      ]);
      setOrders(nextOrders.filter((order) => order.status !== "cancelled"));
      setSettings(nextSettings);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("settings.loadingError"),
      );
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function printQuotation(order) {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setErrorMessage(t("fiscal.popupBlocked"));
      return;
    }
    printWindow.opener = null;
    printWindow.document.open();
    printWindow.document.write(
      createQuotationHtml(order, { lang, t, locale: settings.locale }),
    );
    printWindow.document.close();
    printWindow.focus();
    printWindow.setTimeout(() => printWindow.print(), 250);
  }

  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);

  const taxLabel = settings.tax_label || "IVA";

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("fiscal.eyebrow")}</p>
          <h1>{t("fiscal.title")}</h1>
          <p className="muted">{t("fiscal.subtitle", { taxLabel })}</p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={() => void refresh()}
          type="button"
        >
          {t("common.refresh")}
        </button>
      </div>
      {errorMessage && (
        <p className="message error" role="alert">
          {errorMessage}
        </p>
      )}
      <section className="inventory-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon purple">
              <FileText size={18} />
            </span>
            <h2>{t("fiscal.docTitle")}</h2>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {t("common.loading")}
          </div>
        ) : orders.length === 0 ? (
          <div className="empty-state">
            <FileText size={30} />
            <strong>{t("fiscal.empty")}</strong>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("fiscal.order")}</th>
                  <th>{t("fiscal.customer")}</th>
                  <th>{t("common.status")}</th>
                  <th>{t("common.subtotal")}</th>
                  <th>{taxLabel}</th>
                  <th>{t("common.total")}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {orders.map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.product_name}</strong>
                      <small>{order.quantity}</small>
                    </td>
                    <td>{order.customer_name}</td>
                    <td>{t(`statuses.${order.status}`) || order.status}</td>
                    <td>
                      {fmt(order.sale_subtotal ?? order.sale_price)}
                    </td>
                    <td>
                      {order.is_vat_responsible
                        ? fmt(order.vat_amount)
                        : t("common.none")}
                    </td>
                    <td>
                      <strong>{fmt(order.sale_price)}</strong>
                    </td>
                    <td>
                      <button
                        className="button secondary payment-action"
                        onClick={() => printQuotation(order)}
                        type="button"
                      >
                        <Printer size={15} />
                        {t("fiscal.printButton")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
