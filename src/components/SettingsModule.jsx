import { useCallback, useEffect, useState } from "react";
import { Save, Settings2, Trash2, UserPlus, Users } from "lucide-react";
import { useI18n } from "../i18n";
import {
  getCompanyMembers,
  getWorkshopSettings,
  inviteCompanyMember,
  removeCompanyMember,
  saveWorkshopSettings,
  updateCompanyMemberRole,
} from "../services/business";
import { defaultWorkshopSettings } from "../utils/business";

const supportedCurrencies = [
  { code: "COP", labelEs: "Peso colombiano (COP)", labelEn: "Colombian Peso (COP)", defaultLocale: "es-CO", defaultTaxLabel: "IVA" },
  { code: "MXN", labelEs: "Peso mexicano (MXN)", labelEn: "Mexican Peso (MXN)", defaultLocale: "es-MX", defaultTaxLabel: "IVA" },
  { code: "PEN", labelEs: "Sol peruano (PEN)", labelEn: "Peruvian Sol (PEN)", defaultLocale: "es-PE", defaultTaxLabel: "IGV" },
  { code: "ARS", labelEs: "Peso argentino (ARS)", labelEn: "Argentine Peso (ARS)", defaultLocale: "es-AR", defaultTaxLabel: "IVA" },
  { code: "CLP", labelEs: "Peso chileno (CLP)", labelEn: "Chilean Peso (CLP)", defaultLocale: "es-CL", defaultTaxLabel: "IVA" },
  { code: "VES", labelEs: "Bolívar venezolano (VES)", labelEn: "Venezuelan Bolívar (VES)", defaultLocale: "es-VE", defaultTaxLabel: "IVA" },
  { code: "EUR", labelEs: "Euro (EUR)", labelEn: "Euro (EUR)", defaultLocale: "es-ES", defaultTaxLabel: "IVA" },
  { code: "USD", labelEs: "Dólar estadounidense (USD)", labelEn: "US Dollar (USD)", defaultLocale: "en-US", defaultTaxLabel: "Sales Tax" },
  { code: "CAD", labelEs: "Dólar canadiense (CAD)", labelEn: "Canadian Dollar (CAD)", defaultLocale: "en-CA", defaultTaxLabel: "GST / HST" },
  { code: "GBP", labelEs: "Libra esterlina (GBP)", labelEn: "British Pound (GBP)", defaultLocale: "en-GB", defaultTaxLabel: "VAT" },
];

const supportedLocales = [
  { code: "es-CO", label: "Español (Colombia — 1.000)" },
  { code: "es-MX", label: "Español (México — 1,000.00)" },
  { code: "es-PE", label: "Español (Perú — 1,000.00)" },
  { code: "es-AR", label: "Español (Argentina — 1.000,00)" },
  { code: "es-CL", label: "Español (Chile — 1.000)" },
  { code: "es-EC", label: "Español (Ecuador — 1,000.00)" },
  { code: "es-VE", label: "Español (Venezuela — 1.000,00)" },
  { code: "es-ES", label: "Español (España — 1.000,00)" },
  { code: "en-US", label: "English (United States — 1,000.00)" },
  { code: "en-CA", label: "English (Canada — 1,000.00)" },
  { code: "en-GB", label: "English (United Kingdom — 1,000.00)" },
];

const countryPresets = [
  { id: "CO", labelEs: "Colombia (COP · IVA 19%)", labelEn: "Colombia (COP · IVA 19%)", currency_code: "COP", locale: "es-CO", tax_label: "IVA", default_vat_rate: 0.19 },
  { id: "MX", labelEs: "México (MXN · IVA 16%)", labelEn: "Mexico (MXN · IVA 16%)", currency_code: "MXN", locale: "es-MX", tax_label: "IVA", default_vat_rate: 0.16 },
  { id: "PE", labelEs: "Perú (PEN · IGV 18%)", labelEn: "Peru (PEN · IGV 18%)", currency_code: "PEN", locale: "es-PE", tax_label: "IGV", default_vat_rate: 0.18 },
  { id: "AR", labelEs: "Argentina (ARS · IVA 21%)", labelEn: "Argentina (ARS · IVA 21%)", currency_code: "ARS", locale: "es-AR", tax_label: "IVA", default_vat_rate: 0.21 },
  { id: "CL", labelEs: "Chile (CLP · IVA 19%)", labelEn: "Chile (CLP · IVA 19%)", currency_code: "CLP", locale: "es-CL", tax_label: "IVA", default_vat_rate: 0.19 },
  { id: "EC", labelEs: "Ecuador (USD · IVA 15%)", labelEn: "Ecuador (USD · IVA 15%)", currency_code: "USD", locale: "es-EC", tax_label: "IVA", default_vat_rate: 0.15 },
  { id: "VE_USD", labelEs: "Venezuela — Dólares (USD · IVA 16%)", labelEn: "Venezuela — USD (IVA 16%)", currency_code: "USD", locale: "es-VE", tax_label: "IVA", default_vat_rate: 0.16 },
  { id: "VE_VES", labelEs: "Venezuela — Bolívares (VES · IVA 16%)", labelEn: "Venezuela — VES (IVA 16%)", currency_code: "VES", locale: "es-VE", tax_label: "IVA", default_vat_rate: 0.16 },
  { id: "ES", labelEs: "España (EUR · IVA 21%)", labelEn: "Spain (EUR · IVA 21%)", currency_code: "EUR", locale: "es-ES", tax_label: "IVA", default_vat_rate: 0.21 },
  { id: "US", labelEs: "Estados Unidos (USD · Sales Tax)", labelEn: "United States (USD · Sales Tax)", currency_code: "USD", locale: "en-US", tax_label: "Sales Tax", default_vat_rate: 0 },
  { id: "CA", labelEs: "Canadá (CAD · GST / HST 5%)", labelEn: "Canada (CAD · GST / HST 5%)", currency_code: "CAD", locale: "en-CA", tax_label: "GST / HST", default_vat_rate: 0.05 },
  { id: "GB", labelEs: "Reino Unido (GBP · VAT 20%)", labelEn: "United Kingdom (GBP · VAT 20%)", currency_code: "GBP", locale: "en-GB", tax_label: "VAT", default_vat_rate: 0.2 },
];

export default function SettingsModule({
  accessContext = null,
  companySubscription = null,
}) {
  const { lang, t } = useI18n();
  const roleLabels = {
    owner: t("settings.roleOwner"),
    admin: t("settings.roleAdmin"),
    member: t("settings.roleMember"),
  };
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [preferencesNotice, setPreferencesNotice] = useState("");
  const [fiscalNotice, setFiscalNotice] = useState("");

  const [members, setMembers] = useState([]);
  const [membersLoading, setMembersLoading] = useState(true);
  const [teamBusy, setTeamBusy] = useState(false);
  const [teamNotice, setTeamNotice] = useState("");
  const [teamError, setTeamError] = useState("");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("member");

  const companyRole = accessContext?.active_company_role ?? "owner";
  const canManageAdmin =
    Boolean(accessContext?.is_platform_admin) ||
    ["owner", "admin"].includes(companyRole);

  const loadMembers = useCallback(async () => {
    setMembersLoading(true);
    setTeamError("");
    try {
      setMembers(await getCompanyMembers());
    } catch (error) {
      setTeamError(
        error instanceof Error
          ? error.message
          : "No se pudo cargar la lista de equipo.",
      );
    } finally {
      setMembersLoading(false);
    }
  }, []);

  useEffect(() => {
    getWorkshopSettings()
      .then(setSettings)
      .catch((error) =>
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "No se pudo cargar la configuración.",
        ),
      )
      .finally(() => setLoading(false));
    void loadMembers();
  }, [loadMembers]);
  async function handleSubmit(event, section) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage("");
    if (section === "preferences") setPreferencesNotice("");
    else setFiscalNotice("");
    try {
      const fiscalSettings = {
        ...settings,
        business_name: settings.business_name.trim(),
        invoice_prefix: settings.invoice_prefix.trim().toUpperCase(),
        tax_id: (settings.tax_id ?? "").trim(),
        tax_label: (settings.tax_label ?? "IVA").trim() || "IVA",
        locale: settings.locale || "es-CO",
      };
      if (
        !Number.isFinite(fiscalSettings.default_vat_rate) ||
        fiscalSettings.default_vat_rate < 0 ||
        fiscalSettings.default_vat_rate > 1 ||
        !/^[A-Z0-9-]{2,10}$/.test(fiscalSettings.invoice_prefix)
      ) {
        throw new Error(t("settings.invalidTaxOrPrefix"));
      }
      await saveWorkshopSettings(fiscalSettings);
      setSettings(fiscalSettings);
      if (section === "preferences") {
        setPreferencesNotice(t("settings.preferencesSaved"));
      } else {
        setFiscalNotice(t("settings.fiscalSaved"));
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudo guardar la configuración.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function handleInviteMember(event) {
    event.preventDefault();
    if (!accessContext?.active_company_id) return;
    setTeamBusy(true);
    setTeamError("");
    setTeamNotice("");
    try {
      const result = await inviteCompanyMember({
        email: inviteEmail.trim(),
        companyId: accessContext.active_company_id,
        role: inviteRole,
      });
      setInviteEmail("");
      setTeamNotice(result?.message ?? "Invitación enviada.");
      await loadMembers();
    } catch (error) {
      setTeamError(
        error instanceof Error
          ? error.message
          : "No se pudo enviar la invitación.",
      );
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleRoleChange(userId, nextRole) {
    setTeamBusy(true);
    setTeamError("");
    setTeamNotice("");
    try {
      await updateCompanyMemberRole(userId, nextRole);
      setMembers((current) =>
        current.map((member) =>
          member.user_id === userId ? { ...member, role: nextRole } : member,
        ),
      );
      setTeamNotice(lang === "en" ? "Role updated." : "Rol actualizado.");
    } catch (error) {
      setTeamError(
        error instanceof Error
          ? error.message
          : lang === "en"
            ? "Could not update role."
            : "No se pudo cambiar el rol.",
      );
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleRemoveMember(member) {
    if (
      !window.confirm(
        lang === "en"
          ? `Remove ${member.email} from this workspace?`
          : `¿Remover a ${member.email} de esta empresa?`,
      )
    )
      return;
    setTeamBusy(true);
    setTeamError("");
    setTeamNotice("");
    try {
      await removeCompanyMember(member.user_id);
      setMembers((current) =>
        current.filter((item) => item.user_id !== member.user_id),
      );
      setTeamNotice(lang === "en" ? "Member removed." : "Miembro removido.");
    } catch (error) {
      setTeamError(
        error instanceof Error
          ? error.message
          : lang === "en"
            ? "Could not remove member."
            : "No se pudo remover al miembro.",
      );
    } finally {
      setTeamBusy(false);
    }
  }

  const planLabels = {
    founder: t("subscription.planFounder"),
    monthly: t("subscription.planMonthly"),
    annual: t("subscription.planAnnual"),
    trial: t("subscription.planTrial"),
  };
  const planType = companySubscription?.plan_type || "founder";
  const subStatus = companySubscription?.subscription_status || "active";
  const expiresAt = companySubscription?.access_expires_at || null;
  const formattedExpiry = expiresAt
    ? new Date(expiresAt).toLocaleDateString(
        lang === "en" ? "en-US" : "es-CO",
        { year: "numeric", month: "long", day: "numeric" },
      )
    : null;

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">{t("settings.eyebrow")}</p>
          <h1>{t("titles.settings")}</h1>
          <p className="muted">{t("settings.subtitle")}</p>
        </div>
      </div>
      {companySubscription && (
        <div className="message info plan-summary-banner">
          <strong>{t("subscription.currentPlanLabel")}:</strong>{" "}
          <span>{planLabels[planType] ?? planType}</span> ·{" "}
          <span>
            {planType === "founder"
              ? t("subscription.noExpiration")
              : formattedExpiry
                ? t("subscription.expiresOn", { date: formattedExpiry })
                : t(`subscription.status${subStatus.charAt(0).toUpperCase()}${subStatus.slice(1)}`)}
          </span>
        </div>
      )}
      {!canManageAdmin && (
        <p className="message info">
          {lang === "en"
            ? `Your current role is ${roleLabels[companyRole] ?? companyRole}. Only owners or admins can edit rates, tax profile, and team members.`
            : `Tu rol actual es ${roleLabels[companyRole] ?? companyRole}. Solo propietarios o administradores pueden modificar tarifas, perfil fiscal y miembros del equipo.`}
        </p>
      )}
      {errorMessage && (
        <p className="message error" role="alert">
          {errorMessage}
        </p>
      )}
      <section className="inventory-panel settings-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon purple">
              <Settings2 size={18} />
            </span>
            <h2>{t("settings.workshopPrefsTitle")}</h2>
            <p className="muted">
              {lang === "en"
                ? "These settings apply to quotes and display formats in this workspace."
                : "Estos valores aplican a cotizaciones y formatos de este taller."}
            </p>
          </div>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            void handleSubmit(event, "preferences");
          }}
        >
          <label>
            {t("settings.countryPreset")}
            <select
              disabled={loading}
              onChange={(event) => {
                const preset = countryPresets.find(
                  (item) => item.id === event.target.value,
                );
                if (!preset) return;
                setSettings({
                  ...settings,
                  currency_code: preset.currency_code,
                  locale: preset.locale,
                  tax_label: preset.tax_label,
                  default_vat_rate: preset.default_vat_rate,
                });
              }}
              value=""
            >
              <option value="">{t("settings.selectCountryPreset")}</option>
              {countryPresets.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {lang === "en" ? preset.labelEn : preset.labelEs}
                </option>
              ))}
            </select>
          </label>
          <p className="muted" style={{ marginTop: "-6px", fontSize: "12px" }}>
            {t("settings.countryPresetHint")}
          </p>
          <label>
            {t("settings.currencyLabel")}
            <select
              disabled={loading}
              onChange={(event) => {
                const nextCode = event.target.value;
                const match = supportedCurrencies.find((c) => c.code === nextCode);
                setSettings({
                  ...settings,
                  currency_code: nextCode,
                  locale: match?.defaultLocale ?? settings.locale,
                  tax_label: match?.defaultTaxLabel ?? settings.tax_label,
                });
              }}
              value={settings.currency_code}
            >
              {supportedCurrencies.map((item) => (
                <option key={item.code} value={item.code}>
                  {lang === "en" ? item.labelEn : item.labelEs}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("settings.localeLabel")}
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  locale: event.target.value,
                })
              }
              value={settings.locale ?? "es-CO"}
            >
              {supportedLocales.map(({ code, label }) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("settings.laborRate", { currency: settings.currency_code })}
            <input
              disabled={loading}
              min="0"
              onChange={(event) =>
                setSettings({
                  ...settings,
                  labor_rate_per_hour: Number(event.target.value),
                })
              }
              step="0.01"
              type="number"
              value={settings.labor_rate_per_hour}
            />
          </label>
          {preferencesNotice && (
            <p className="message success" role="status">
              {preferencesNotice}
            </p>
          )}
          <button
            className="button primary full-width"
            disabled={busy || loading || !canManageAdmin}
            type="submit"
          >
            <Save size={16} />
            {busy ? t("common.saving") : t("settings.savePreferences")}
          </button>
        </form>
      </section>
      <section className="inventory-panel settings-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon blue">
              <Settings2 size={18} />
            </span>
            <h2>{t("settings.fiscalTitle")}</h2>
            <p className="muted">{t("settings.subtitle")}</p>
          </div>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            void handleSubmit(event, "fiscal");
          }}
        >
          <label>
            {t("settings.entityType")}
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({ ...settings, entity_type: event.target.value })
              }
              value={settings.entity_type}
            >
              <option value="NATURAL_PERSON">{t("settings.entityNatural")}</option>
              <option value="JURIDICAL_PERSON_SAS">{t("settings.entityCompany")}</option>
            </select>
          </label>
          <label>
            {t("settings.businessName")}
            <input
              disabled={loading}
              maxLength={160}
              onChange={(event) =>
                setSettings({ ...settings, business_name: event.target.value })
              }
              value={settings.business_name}
            />
          </label>
          <label>
            {t("settings.taxId")}
            <input
              disabled={loading}
              maxLength={40}
              onChange={(event) =>
                setSettings({ ...settings, tax_id: event.target.value })
              }
              value={settings.tax_id ?? ""}
            />
          </label>
          <label>
            {t("settings.taxRegime")}
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({ ...settings, tax_regime: event.target.value })
              }
              value={settings.tax_regime}
            >
              <option value="NOT_APPLICABLE">{t("settings.regimeNotApplicable")}</option>
              <option value="ORDINARY">{t("settings.regimeOrdinary")}</option>
              <option value="SIMPLE">{t("settings.regimeSimple")}</option>
            </select>
          </label>
          <label>
            {t("settings.taxLabelField")}
            <input
              disabled={loading}
              maxLength={24}
              onChange={(event) =>
                setSettings({ ...settings, tax_label: event.target.value })
              }
              placeholder="IVA / Sales Tax / GST / VAT"
              value={settings.tax_label ?? "IVA"}
            />
          </label>
          <p className="muted" style={{ marginTop: "-6px", fontSize: "12px" }}>
            {t("settings.taxLabelHint")}
          </p>
          <label>
            {t("settings.taxApplies", { taxLabel: settings.tax_label || "IVA" })}
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  is_vat_responsible: event.target.value === "true",
                })
              }
              value={String(settings.is_vat_responsible)}
            >
              <option value="false">{t("settings.taxAppliesNo")}</option>
              <option value="true">{t("settings.taxAppliesYes")}</option>
            </select>
          </label>
          <label>
            {t("settings.defaultTaxRate", { taxLabel: settings.tax_label || "IVA" })}
            <input
              disabled={loading}
              max="100"
              min="0"
              onChange={(event) =>
                setSettings({
                  ...settings,
                  default_vat_rate: Number(event.target.value) / 100,
                })
              }
              step="0.01"
              type="number"
              value={Number((settings.default_vat_rate * 100).toFixed(2))}
            />
          </label>
          <label>
            {t("settings.invoicePrefix")}
            <input
              disabled={loading}
              maxLength={10}
              minLength={2}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  invoice_prefix: event.target.value
                    .toUpperCase()
                    .replace(/[^A-Z0-9-]/g, ""),
                })
              }
              value={settings.invoice_prefix}
            />
          </label>
          {fiscalNotice && (
            <p className="message success" role="status">
              {fiscalNotice}
            </p>
          )}
          <button
            className="button primary full-width"
            disabled={busy || loading || !canManageAdmin}
            type="submit"
          >
            <Save size={16} />
            {busy ? t("common.saving") : t("settings.saveFiscal")}
          </button>
        </form>
      </section>
      <section className="inventory-panel settings-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon blue">
              <Users size={18} />
            </span>
            <h2>{t("settings.teamTitle")}</h2>
          </div>
        </div>
        <div className="settings-form">
          {teamError && (
            <p className="message error" role="alert">
              {teamError}
            </p>
          )}
          {teamNotice && (
            <p className="message success" role="status">
              {teamNotice}
            </p>
          )}
          {membersLoading ? (
            <p className="muted">{t("common.loading")}</p>
          ) : members.length === 0 ? (
            <p className="muted">{t("settings.noMembers")}</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>{t("auth.email")}</th>
                    <th>{t("settings.inviteRole")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {members.map((member) => (
                    <tr key={member.user_id}>
                      <td>
                        <strong>{member.email}</strong>
                      </td>
                      <td>
                        {member.role === "owner" || !canManageAdmin ? (
                          <span className="badge">
                            {roleLabels[member.role] ?? member.role}
                          </span>
                        ) : (
                          <select
                            aria-label={member.email}
                            disabled={teamBusy}
                            onChange={(event) =>
                              void handleRoleChange(
                                member.user_id,
                                event.target.value,
                              )
                            }
                            value={member.role}
                          >
                            <option value="admin">{t("settings.roleAdmin")}</option>
                            <option value="member">{t("settings.roleMember")}</option>
                          </select>
                        )}
                      </td>
                      <td>
                        {canManageAdmin && member.role !== "owner" && (
                          <button
                            aria-label={member.email}
                            className="icon-button danger-icon"
                            disabled={teamBusy}
                            onClick={() => void handleRemoveMember(member)}
                            title={t("common.delete")}
                            type="button"
                          >
                            <Trash2 size={15} />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {canManageAdmin && (
            <form
              className="form-stack"
              onSubmit={(event) => void handleInviteMember(event)}
              style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}
            >
              <div className="field-grid">
                <label>
                  {t("settings.inviteEmail")}
                  <input
                    maxLength={254}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="operator@workshop.com"
                    required
                    type="email"
                    value={inviteEmail}
                  />
                </label>
                <label>
                  {t("settings.inviteRole")}
                  <select
                    onChange={(event) => setInviteRole(event.target.value)}
                    value={inviteRole}
                  >
                    <option value="member">{t("settings.roleMember")}</option>
                    <option value="admin">{t("settings.roleAdmin")}</option>
                  </select>
                </label>
              </div>
              <button
                className="button secondary"
                disabled={teamBusy}
                type="submit"
              >
                <UserPlus size={15} />
                {teamBusy ? t("settings.sendingInvite") : t("settings.sendInvite")}
              </button>
            </form>
          )}
        </div>
      </section>
    </section>
  );
}
