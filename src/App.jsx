import { useCallback, useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  Calculator,
  ChartNoAxesCombined,
  ClipboardList,
  CreditCard,
  FileText,
  House,
  Layers3,
  LogOut,
  Printer,
  RotateCcw,
  Settings2,
  Shield,
  UserRound,
} from "lucide-react";
import AdminModule from "./components/AdminModule";
import AuthForm from "./components/AuthForm";
import CatalogModule from "./components/CatalogModule";
import CostCalculator from "./components/CostCalculator";
import CustomersModule from "./components/CustomersModule";
import Dashboard from "./components/Dashboard";
import FiscalModule from "./components/FiscalModule";
import InventoryModule from "./components/InventoryModule";
import LanguageSwitcher from "./components/LanguageSwitcher";
import OrdersModule from "./components/OrdersModule";
import PaymentsModule from "./components/PaymentsModule";
import PasswordSetupForm from "./components/PasswordSetupForm";
import ProductReturnsModule from "./components/ProductReturnsModule";
import RefundsModule from "./components/RefundsModule";
import PrintersModule from "./components/PrintersModule";
import ReportsModule from "./components/ReportsModule";
import SettingsModule from "./components/SettingsModule";
import SuppliersModule from "./components/SuppliersModule";
import { useI18n } from "./i18n";
import appLogo from "./image/3D Admin Logo.svg";
import { isSupabaseConfigured, supabase } from "./lib/supabase";
import { getFilamentRolls } from "./services/inventory";
import { evaluateCompanySubscription } from "./utils/business";

function isPasswordSetupLink() {
  const parameters = new URLSearchParams(
    `${window.location.search.slice(1)}&${window.location.hash.slice(1)}`,
  );
  return ["invite", "recovery"].includes(parameters.get("type"));
}

export default function App() {
  const { lang, t } = useI18n();
  const [session, setSession] = useState(null);
  const [authLoading, setAuthLoading] = useState(isSupabaseConfigured);
  const [passwordSetupRequired, setPasswordSetupRequired] = useState(
    isPasswordSetupLink,
  );
  const [accessLoading, setAccessLoading] = useState(false);
  const [accessContext, setAccessContext] = useState(null);
  const [companySubscription, setCompanySubscription] = useState(null);
  const [rolls, setRolls] = useState([]);
  const [loadingRolls, setLoadingRolls] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [activeModule, setActiveModule] = useState("dashboard");
  const [orderDraft, setOrderDraft] = useState(null);
  const companyRequestId = useRef(0);

  const loadCompanySubscription = useCallback(async (companyId) => {
    if (!supabase || !companyId) return null;
    const { data, error } = await supabase
      .from("companies")
      .select("id, name, plan_type, subscription_status, access_expires_at")
      .eq("id", companyId)
      .maybeSingle();
    if (error) {
      return null;
    }
    return data ?? null;
  }, []);

  const refreshAccessContext = useCallback(async () => {
    if (!supabase) throw new Error("Supabase no está configurado.");
    const { data, error } = await supabase.rpc("get_current_access_context");
    if (error) {
      throw new Error(`No se pudo verificar el acceso: ${error.message}`);
    }
    const nextSubscription = data?.active_company_id
      ? await loadCompanySubscription(data.active_company_id)
      : null;
    setAccessContext(data);
    setCompanySubscription(nextSubscription);
    setActiveModule(
      data?.is_platform_admin && !data?.active_company_id
        ? "admin"
        : "dashboard",
    );
    companyRequestId.current += 1;
    setRolls([]);
    setOrderDraft(null);
    return data;
  }, [loadCompanySubscription]);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth
      .getSession()
      .then(({ data, error }) => {
        if (error)
          setLoadError(`No se pudo verificar la sesión: ${error.message}`);
        setSession(data.session);
        setAuthLoading(false);
      })
      .catch((error) => {
        setLoadError(
          error instanceof Error
            ? `No se pudo verificar la sesión: ${error.message}`
            : "No se pudo verificar la sesión.",
        );
        setAuthLoading(false);
      });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      companyRequestId.current += 1;
      setRolls([]);
      if (event === "PASSWORD_RECOVERY" || isPasswordSetupLink()) {
        setPasswordSetupRequired(true);
      }
      setSession(nextSession);
    });
    const activeRolls = rolls.filter((roll) => roll.status !== "archived");
  return () => subscription.unsubscribe();
  }, []);
  useEffect(() => {
    if (!session) {
      setAccessContext(null);
      setCompanySubscription(null);
      setAccessLoading(false);
      return;
    }
    let active = true;
    setAccessLoading(true);
    supabase
      .rpc("get_current_access_context")
      .then(async ({ data, error }) => {
        if (!active) return;
        if (error) {
          setLoadError(`No se pudo verificar el acceso: ${error.message}`);
          setAccessContext(null);
          setCompanySubscription(null);
          return;
        }
        const nextSubscription = data?.active_company_id
          ? await loadCompanySubscription(data.active_company_id)
          : null;
        if (!active) return;
        setLoadError("");
        setAccessContext(data);
        setCompanySubscription(nextSubscription);
        if (data?.is_platform_admin && !data?.active_company_id) {
          setActiveModule("admin");
        } else {
          setActiveModule("dashboard");
        }
      })
      .catch((error) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "No se pudo verificar el acceso.",
        );
        setAccessContext(null);
        setCompanySubscription(null);
      })
      .finally(() => {
        if (active) setAccessLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session?.user.id, loadCompanySubscription]);

  const loadRolls = useCallback(async () => {
    if (!session || !accessContext?.active_company_id) return;
    const requestId = ++companyRequestId.current;
    setLoadingRolls(true);
    setLoadError("");
    try {
      const nextRolls = await getFilamentRolls();
      if (requestId === companyRequestId.current) setRolls(nextRolls);
    } catch (error) {
      if (requestId === companyRequestId.current) {
        setLoadError(
          error instanceof Error
            ? error.message
            : "No se pudo cargar el inventario.",
        );
      }
    } finally {
      if (requestId === companyRequestId.current) setLoadingRolls(false);
    }
  }, [session, accessContext?.active_company_id]);
  async function handleSignOut() {
    if (!supabase) return;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) setLoadError(`No se pudo cerrar la sesión: ${error.message}`);
    } catch (error) {
      setLoadError(
        error instanceof Error
          ? `No se pudo cerrar la sesión: ${error.message}`
          : "No se pudo cerrar la sesión.",
      );
    }
  }
  useEffect(() => {
    void loadRolls();
  }, [loadRolls]);
  if (!isSupabaseConfigured) {
    return (
      <main className="setup-page">
        <section className="setup-card">
          <div className="brand-mark">3D</div>
          <p className="eyebrow">CONFIGURACIÓN INICIAL</p>
          <h1>Conecta tu proyecto de Supabase</h1>
          <p className="muted">
            La interfaz ya está lista. Para conectar autenticación e inventario,
            copia <code>.env.example</code> como <code>.env</code> y agrega la
            URL y la clave pública (anon/publishable) de tu proyecto.
          </p>
          <div className="setup-steps">
            <span>1</span>
            <p>
              Ejecuta el esquema SQL descrito en{" "}
              <strong>docs/SUPABASE.md</strong>.
            </p>
            <span>2</span>
            <p>
              Completa <code>VITE_SUPABASE_URL</code> y{" "}
              <code>VITE_SUPABASE_ANON_KEY</code> en <code>.env</code>.
            </p>
            <span>3</span>
            <p>
              Reinicia el servidor con <code>npm run dev</code>.
            </p>
          </div>
          <p className="security-note">
            No uses la clave <code>service_role</code> en el navegador.
          </p>
        </section>
      </main>
    );
  }
  if (authLoading)
    return (
      <main className="loading-page">
        <span className="spinner" />
        Verificando sesión…
      </main>
    );
  if (!session) return <AuthForm />;
  if (passwordSetupRequired) {
    return (
      <PasswordSetupForm
        onComplete={async () => {
          await refreshAccessContext();
          setPasswordSetupRequired(false);
        }}
      />
    );
  }
  if (accessLoading)
    return (
      <main className="loading-page">
        <span className="spinner" />
        {t("auth.checkingAccess")}
      </main>
    );
  if (!accessContext) {
    return (
      <main className="setup-page">
        <section className="setup-card">
          <div className="auth-lang-row">
            <LanguageSwitcher compact />
          </div>
          <p className="eyebrow">{t("auth.accessUnavailableEyebrow")}</p>
          <h1>{t("auth.accessUnavailableTitle")}</h1>
          <p className="muted" role="alert">
            {loadError || t("auth.accessUnavailableFallback")}
          </p>
          <button
            className="button secondary"
            onClick={() => void handleSignOut()}
            type="button"
          >
            {t("common.signOut")}
          </button>
        </section>
      </main>
    );
  }
  if (!accessContext.active_company_id && !accessContext.is_platform_admin) {
    return (
      <main className="setup-page">
        <section className="setup-card">
          <div className="auth-lang-row">
            <LanguageSwitcher compact />
          </div>
          <p className="eyebrow">{t("auth.pendingCompanyEyebrow")}</p>
          <h1>{t("auth.pendingCompanyTitle")}</h1>
          <p className="muted">{t("auth.pendingCompanyBody")}</p>
          <button
            className="button secondary"
            onClick={() => void handleSignOut()}
            type="button"
          >
            {t("common.signOut")}
          </button>
        </section>
      </main>
    );
  }
  const subscriptionState = evaluateCompanySubscription(companySubscription, {
    isPlatformAdmin: Boolean(accessContext.is_platform_admin),
  });

  if (accessContext.active_company_id && subscriptionState.isExpired) {
    const expiredDateText = subscriptionState.accessExpiresAt
      ? new Date(subscriptionState.accessExpiresAt).toLocaleDateString(
          lang === "en" ? "en-US" : "es-CO",
          { year: "numeric", month: "short", day: "numeric" },
        )
      : null;
    const isCancelled = subscriptionState.subscriptionStatus === "cancelled";

    return (
      <main className="setup-page">
        <section className="setup-card">
          <div className="auth-lang-row">
            <LanguageSwitcher compact />
          </div>
          <p className="eyebrow">{t("subscription.expiredEyebrow")}</p>
          <h1>
            {isCancelled
              ? t("subscription.cancelledTitle")
              : t("subscription.expiredTitle")}
          </h1>
          <p className="muted">{t("subscription.expiredBody")}</p>
          {accessContext.active_company_name && (
            <p className="message info">
              <strong>{accessContext.active_company_name}</strong>
              {expiredDateText
                ? ` · ${t("subscription.expiredDateLabel")} ${expiredDateText}`
                : ""}
            </p>
          )}
          <div className="form-actions" style={{ marginTop: 18 }}>
            <a
              className="button primary"
              href="https://3d-admin-lp.vercel.app/#pricing"
              rel="noopener noreferrer"
              target="_blank"
            >
              {t("subscription.renewPlan")}
            </a>
            <button
              className="button secondary"
              onClick={() => void handleSignOut()}
              type="button"
            >
              {t("common.signOut")}
            </button>
          </div>
        </section>
      </main>
    );
  }

  const planLabels = {
    founder: t("subscription.planFounder"),
    monthly: t("subscription.planMonthly"),
    annual: t("subscription.planAnnual"),
    trial: t("subscription.planTrial"),
  };
  const planBadgeText =
    planLabels[subscriptionState.planType] ?? t("subscription.planFounder");

  const moduleTitles = {
    dashboard: t("titles.dashboard"),
    inventory: t("titles.inventory"),
    costs: t("titles.costs"),
    orders: t("titles.orders"),
    payments: t("titles.payments"),
    refunds: t("titles.refunds"),
    productReturns: t("titles.productReturns"),
    fiscal: t("titles.fiscal"),
    printers: t("titles.printers"),
    catalog: t("titles.catalog"),
    customers: t("titles.customers"),
    suppliers: t("titles.suppliers"),
    reports: t("titles.reports"),
    settings: t("titles.settings"),
    admin: t("titles.admin"),
  };
  const activeRolls = rolls.filter((roll) => roll.status !== "archived");
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="sidebar-brand" href="#">
          <img alt="3D Admin" className="sidebar-brand-logo" src={appLogo} />
        </a>
        <p className="nav-label">{t("nav.management")}</p>
        <nav aria-label={t("nav.management")}>
          {accessContext.is_platform_admin && (
            <button
              className={`nav-link ${activeModule === "admin" ? "active" : ""}`}
              onClick={() => setActiveModule("admin")}
              type="button"
            >
              <Shield size={18} />
              {t("nav.admin")}
            </button>
          )}
          {accessContext.active_company_id && (
            <>
          <button
            className={`nav-link ${activeModule === "dashboard" ? "active" : ""}`}
            onClick={() => setActiveModule("dashboard")}
            type="button"
          >
            <House size={18} />
            {t("nav.dashboard")}
          </button>
          <button
            className={`nav-link ${activeModule === "inventory" ? "active" : ""}`}
            onClick={() => setActiveModule("inventory")}
            type="button"
          >
            <Layers3 size={18} />
            {t("nav.inventory")}
          </button>
          <button
            className={`nav-link ${activeModule === "costs" ? "active" : ""}`}
            onClick={() => setActiveModule("costs")}
            type="button"
          >
            <Calculator size={18} />
            {t("nav.costs")}
          </button>
          <button
            className={`nav-link ${activeModule === "orders" ? "active" : ""}`}
            onClick={() => setActiveModule("orders")}
            type="button"
          >
            <ClipboardList size={18} />
            {t("nav.orders")}
          </button>
          <button
            className={`nav-link ${activeModule === "payments" ? "active" : ""}`}
            onClick={() => setActiveModule("payments")}
            type="button"
          >
            <CreditCard size={18} />
            {t("nav.payments")}
          </button>
          <button
            className={`nav-link ${activeModule === "refunds" ? "active" : ""}`}
            onClick={() => setActiveModule("refunds")}
            type="button"
          >
            <RotateCcw size={18} />
            {t("nav.refunds")}
          </button>
          <button
            className={`nav-link ${activeModule === "productReturns" ? "active" : ""}`}
            onClick={() => setActiveModule("productReturns")}
            type="button"
          >
            <RotateCcw size={18} />
            {t("nav.productReturns")}
          </button>
          <button
            className={`nav-link ${activeModule === "printers" ? "active" : ""}`}
            onClick={() => setActiveModule("printers")}
            type="button"
          >
            <Printer size={18} />
            {t("nav.printers")}
          </button>
          <button
            className={`nav-link ${activeModule === "catalog" ? "active" : ""}`}
            onClick={() => setActiveModule("catalog")}
            type="button"
          >
            <BookOpen size={18} />
            {t("nav.catalog")}
          </button>
          <button
            className={`nav-link ${activeModule === "customers" ? "active" : ""}`}
            onClick={() => setActiveModule("customers")}
            type="button"
          >
            <UserRound size={18} />
            {t("nav.customers")}
          </button>
          <button
            className={`nav-link ${activeModule === "suppliers" ? "active" : ""}`}
            onClick={() => setActiveModule("suppliers")}
            type="button"
          >
            <Building2 size={18} />
            {t("nav.suppliers")}
          </button>
          <button
            className={`nav-link ${activeModule === "reports" ? "active" : ""}`}
            onClick={() => setActiveModule("reports")}
            type="button"
          >
            <ChartNoAxesCombined size={18} />
            {t("nav.reports")}
          </button>
          <button
            className={`nav-link ${activeModule === "fiscal" ? "active" : ""}`}
            onClick={() => setActiveModule("fiscal")}
            type="button"
          >
            <FileText size={18} />
            {t("nav.fiscal")}
          </button>
          <button
            className={`nav-link ${activeModule === "settings" ? "active" : ""}`}
            onClick={() => setActiveModule("settings")}
            type="button"
          >
            <Settings2 size={18} />
            {t("nav.settings")}
          </button>
            </>
          )}
        </nav>
        <div className="sidebar-bottom">
          <div className="account-row">
            <span className="avatar">
              {session.user.email?.slice(0, 1).toUpperCase() ?? "U"}
            </span>
            <span className="account-email">{session.user.email}</span>
            <button
              aria-label={t("common.signOut")}
              className="icon-button"
              onClick={() => {
                void handleSignOut();
              }}
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <div>
            <span className="breadcrumb">{t("common.workshop")}</span>
            <span className="breadcrumb-separator">/</span>
            <strong>{moduleTitles[activeModule]}</strong>
          </div>
          <div className="topbar-status">
            <LanguageSwitcher compact />
            {accessContext.active_company_id && companySubscription && (
              <span className="plan-pill" title={t("subscription.currentPlanLabel")}>
                {planBadgeText}
              </span>
            )}
            {accessContext.active_company_name && (
              <span className="active-company">
                <Building2 size={15} />
                {accessContext.active_company_name}
              </span>
            )}
            <span className="status-indicator">
              <span />
              {t("common.connected")}
            </span>
          </div>
        </header>
        <section className="page-content">
          {activeModule === "admin" && accessContext.is_platform_admin && (
            <AdminModule
              activeCompanyId={accessContext.active_company_id}
              onCompanyChanged={refreshAccessContext}
            />
          )}
          {activeModule === "dashboard" && (
            <Dashboard onNavigate={setActiveModule} rolls={activeRolls} />
          )}
          {loadError && activeModule === "inventory" && (
            <p className="message error" role="alert">
              {loadError}
            </p>
          )}
          {activeModule === "inventory" && (
            <InventoryModule
              loadingRolls={loadingRolls}
              onRollsChanged={loadRolls}
              rolls={rolls}
            />
          )}
          {activeModule === "costs" && (
            <CostCalculator
              onConvertToOrder={(draft) => {
                setOrderDraft(draft);
                setActiveModule("orders");
              }}
              rolls={activeRolls}
            />
          )}
          {activeModule === "orders" && (
            <OrdersModule
              initialDraft={orderDraft}
              onDraftConsumed={() => setOrderDraft(null)}
              onInventoryUpdated={loadRolls}
              rolls={activeRolls}
            />
          )}
          {activeModule === "payments" && <PaymentsModule />}
          {activeModule === "refunds" && <RefundsModule />}
          {activeModule === "productReturns" && <ProductReturnsModule />}
          {activeModule === "printers" && <PrintersModule />}
          {activeModule === "catalog" && <CatalogModule />}
          {activeModule === "customers" && <CustomersModule />}
          {activeModule === "suppliers" && <SuppliersModule />}
          {activeModule === "reports" && <ReportsModule />}
          {activeModule === "fiscal" && <FiscalModule />}
          {activeModule === "settings" && (
            <SettingsModule
              accessContext={accessContext}
              companySubscription={companySubscription}
            />
          )}
        </section>
      </main>
    </div>
  );
}
