import { useEffect, useState } from "react";
import {
  ArrowRight,
  BadgeCheck,
  Box,
  ClipboardList,
  Clock3,
  Layers3,
} from "lucide-react";
import { useI18n } from "../i18n";
import { getWorkOrders, getWorkshopSettings } from "../services/business";
import { getOrderRefunds } from "../services/payments";
import {
  defaultWorkshopSettings,
  formatCurrency,
  getCurrencyLocale,
} from "../utils/business";

export default function Dashboard({ rolls, onNavigate }) {
  const { t } = useI18n();
  const [orders, setOrders] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");
  useEffect(() => {
    Promise.all([getWorkOrders(), getWorkshopSettings(), getOrderRefunds()])
      .then(([nextOrders, nextSettings, nextRefunds]) => {
        setOrders(nextOrders);
        setSettings(nextSettings);
        setRefunds(nextRefunds);
      })
      .catch((error) =>
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "No se pudieron cargar los indicadores.",
        ),
      )
      .finally(() => setLoading(false));
  }, []);
  const activeOrders = orders.filter(
    (order) => order.status !== "delivered" && order.status !== "cancelled",
  ).length;
  const deliveredOrderIds = new Set(
    orders
      .filter((order) => order.status === "delivered")
      .map((order) => order.id),
  );
  const deliveredRevenue =
    orders
      .filter((order) => order.status === "delivered")
      .reduce((total, order) => total + Number(order.sale_price ?? 0), 0) -
    refunds.reduce(
      (total, refund) =>
        refund.product_return_id && deliveredOrderIds.has(refund.order_id)
          ? total + Number(refund.amount ?? 0)
          : total,
      0,
    );
  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);
  const numberLocale = getCurrencyLocale(settings.currency_code, settings.locale);
  const remainingWeight = rolls.reduce(
    (total, roll) => total + Number(roll.remaining_weight_g ?? 0),
    0,
  );
  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("dashboard.eyebrow")}</p>
          <h1>{t("dashboard.title")}</h1>
          <p className="muted">{t("dashboard.subtitle")}</p>
        </div>
        <button className="button primary" onClick={() => onNavigate("orders")}>
          <ClipboardList size={16} />
          {t("dashboard.goOrders")}
        </button>
      </div>
      {errorMessage && (
        <p className="message error" role="alert">
          {errorMessage}
        </p>
      )}
      <div className="stats-grid dashboard-stats">
        <article className="stat-card">
          <span className="stat-icon purple">
            <Layers3 size={18} />
          </span>
          <span className="stat-label">{t("inventory.tabFilaments")}</span>
          <strong>{rolls.length}</strong>
        </article>
        <article className="stat-card">
          <span className="stat-icon blue">
            <Box size={18} />
          </span>
          <span className="stat-label">{t("dashboard.totalFilament")}</span>
          <strong>
            {new Intl.NumberFormat(numberLocale, {
              maximumFractionDigits: 0,
            }).format(remainingWeight)}{" "}
            <small>g</small>
          </strong>
        </article>
        <article className="stat-card">
          <span className="stat-icon purple">
            <Clock3 size={18} />
          </span>
          <span className="stat-label">{t("dashboard.activeOrders")}</span>
          <strong>{loading ? "—" : activeOrders}</strong>
        </article>
        <article className="stat-card">
          <span className="stat-icon green">
            <BadgeCheck size={18} />
          </span>
          <span className="stat-label">{t("dashboard.totalRevenue")}</span>
          <strong>{loading ? "—" : fmt(deliveredRevenue)}</strong>
        </article>
      </div>
      <section className="inventory-panel dashboard-panel">
        <div className="panel-heading">
          <div>
            <h2>{t("dashboard.recentOrders")}</h2>
          </div>
          <button className="inline-link" onClick={() => onNavigate("orders")}>
            {t("dashboard.goOrders")} <ArrowRight size={14} />
          </button>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {t("common.loading")}
          </div>
        ) : orders.length === 0 ? (
          <div className="empty-state">
            <ClipboardList size={30} />
            <strong>{t("orders.empty")}</strong>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{t("fiscal.order")}</th>
                  <th>{t("fiscal.customer")}</th>
                  <th>{t("common.date")}</th>
                  <th>{t("common.status")}</th>
                  <th>{t("common.total")}</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0, 5).map((order) => (
                  <tr key={order.id}>
                    <td>
                      <strong>{order.product_name}</strong>
                    </td>
                    <td>{order.customer_name}</td>
                    <td>
                      {new Date(order.created_at).toLocaleDateString(
                        numberLocale,
                      )}
                    </td>
                    <td>
                      <span className={`order-status ${order.status}`}>
                        {t(`statuses.${order.status}`) || order.status}
                      </span>
                    </td>
                    <td>{fmt(order.sale_price)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <div className="quick-links">
        <button onClick={() => onNavigate("inventory")}>
          <Layers3 size={16} />
          <span>
            <strong>{t("dashboard.goInventory")}</strong>
          </span>
          <ArrowRight size={15} />
        </button>
        <button onClick={() => onNavigate("costs")}>
          <Box size={16} />
          <span>
            <strong>{t("dashboard.goCalculator")}</strong>
          </span>
          <ArrowRight size={15} />
        </button>
      </div>
    </section>
  );
}
