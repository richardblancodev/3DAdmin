import { useCallback, useEffect, useState } from "react";
import { Save, Settings2, Trash2, UserPlus, Users } from "lucide-react";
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
  {
    code: "COP",
    label: "Peso colombiano (COP)",
  },
  {
    code: "USD",
    label: "Dólar estadounidense (USD)",
  },
  {
    code: "MXN",
    label: "Peso mexicano (MXN)",
  },
  {
    code: "ARS",
    label: "Peso argentino (ARS)",
  },
  {
    code: "CLP",
    label: "Peso chileno (CLP)",
  },
  {
    code: "PEN",
    label: "Sol peruano (PEN)",
  },
  {
    code: "EUR",
    label: "Euro (EUR)",
  },
];
const roleLabels = {
  owner: "Propietario",
  admin: "Administrador",
  member: "Operario",
};

export default function SettingsModule({ accessContext = null }) {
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
      };
      if (
        !Number.isFinite(fiscalSettings.default_vat_rate) ||
        fiscalSettings.default_vat_rate < 0 ||
        fiscalSettings.default_vat_rate > 1 ||
        !/^[A-Z0-9-]{2,10}$/.test(fiscalSettings.invoice_prefix)
      ) {
        throw new Error(
          "Verifica que la tarifa de IVA esté entre 0% y 100% y que el prefijo tenga 2 a 10 letras, números o guiones.",
        );
      }
      await saveWorkshopSettings(fiscalSettings);
      setSettings(fiscalSettings);
      if (section === "preferences") {
        setPreferencesNotice("Preferencias del taller guardadas.");
      } else {
        setFiscalNotice("Perfil fiscal guardado correctamente.");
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
      setTeamNotice("Rol actualizado.");
    } catch (error) {
      setTeamError(
        error instanceof Error ? error.message : "No se pudo cambiar el rol.",
      );
    } finally {
      setTeamBusy(false);
    }
  }

  async function handleRemoveMember(member) {
    if (!window.confirm(`¿Remover a ${member.email} de esta empresa?`)) return;
    setTeamBusy(true);
    setTeamError("");
    setTeamNotice("");
    try {
      await removeCompanyMember(member.user_id);
      setMembers((current) =>
        current.filter((item) => item.user_id !== member.user_id),
      );
      setTeamNotice("Miembro removido.");
    } catch (error) {
      setTeamError(
        error instanceof Error
          ? error.message
          : "No se pudo remover al miembro.",
      );
    } finally {
      setTeamBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">PREFERENCIAS</p>
          <h1>Configuración</h1>
          <p className="muted">
            Ajustes generales que usa el taller para cotizar y presentar
            importes.
          </p>
        </div>
      </div>
      {!canManageAdmin && (
        <p className="message info">
          Tu rol actual es <strong>{roleLabels[companyRole] ?? companyRole}</strong>.
          Solo propietarios o administradores pueden modificar tarifas, perfil
          fiscal y miembros del equipo.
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
            <h2>Preferencias del taller</h2>
            <p className="muted">
              Estos valores son privados para tu cuenta de usuario.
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
            Moneda de presentación
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({
                  ...settings,
                  currency_code: event.target.value,
                })
              }
              value={settings.currency_code}
            >
              {supportedCurrencies.map(({ code, label }) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tarifa de mano de obra / postprocesamiento ({settings.currency_code} / h)
            <input
              disabled={loading}
              min="0"
              onChange={(event) =>
                setSettings({
                  ...settings,
                  labor_rate_per_hour: Number(event.target.value),
                })
              }
              step="1"
              type="number"
              value={settings.labor_rate_per_hour}
            />
          </label>
          <p className="message info">
            La selección define el formato de importes en los módulos. No
            convierte valores existentes ni cambia el valor numérico guardado.
          </p>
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
            {busy ? "Guardando…" : "Guardar configuración"}
          </button>
        </form>
      </section>
      <section className="inventory-panel settings-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon blue">
              <Settings2 size={18} />
            </span>
            <h2>Perfil fiscal de Colombia</h2>
            <p className="muted">
              La tarifa y responsabilidad se guardan con cada nuevo pedido;
              cambiar el perfil no altera cotizaciones anteriores.
            </p>
          </div>
        </div>
        <form
          className="settings-form"
          onSubmit={(event) => {
            void handleSubmit(event, "fiscal");
          }}
        >
          <label>
            Tipo de entidad
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({ ...settings, entity_type: event.target.value })
              }
              value={settings.entity_type}
            >
              <option value="NATURAL_PERSON">Persona natural</option>
              <option value="JURIDICAL_PERSON_SAS">Persona jurídica (SAS)</option>
            </select>
          </label>
          <label>
            Razón social o nombre comercial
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
            NIT o identificación (opcional)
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
            Régimen tributario configurado
            <select
              disabled={loading}
              onChange={(event) =>
                setSettings({ ...settings, tax_regime: event.target.value })
              }
              value={settings.tax_regime}
            >
              <option value="NOT_APPLICABLE">Sin especificar / no aplica</option>
              <option value="ORDINARY">Régimen ordinario</option>
              <option value="SIMPLE">Régimen Simple de Tributación</option>
            </select>
          </label>
          <label>
            ¿Responsable de IVA?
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
              <option value="false">No (perfil actual)</option>
              <option value="true">Sí</option>
            </select>
          </label>
          <label>
            Tarifa predeterminada de IVA (%)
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
            Prefijo para cotizaciones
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
          <p className="message info">
            El perfil actual deja el IVA en 0% y lo considera incluido en los
            costos de compra. La tarifa predeterminada del 19% queda preparada
            para activarse manualmente al cambiar tu situación tributaria; la
            app no cambiará el perfil automáticamente en 2027. Confirma tus
            responsabilidades y fechas con un contador.
          </p>
          <p className="message info">
            Las cotizaciones que se imprimen desde el módulo fiscal son
            documentos internos y no son factura electrónica DIAN ni documento
            equivalente validado. El prefijo no es una numeración autorizada.
          </p>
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
            {busy ? "Guardando…" : "Guardar perfil fiscal"}
          </button>
        </form>
      </section>
      <section className="inventory-panel settings-panel">
        <div className="panel-heading">
          <div>
            <span className="stat-icon blue">
              <Users size={18} />
            </span>
            <h2>Equipo y roles</h2>
            <p className="muted">
              Administra los usuarios de tu empresa y sus permisos.
            </p>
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
            <p className="muted">Cargando equipo…</p>
          ) : members.length === 0 ? (
            <p className="muted">No hay miembros registrados en esta empresa.</p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Usuario</th>
                    <th>Rol</th>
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
                            aria-label={`Rol de ${member.email}`}
                            disabled={teamBusy}
                            onChange={(event) =>
                              void handleRoleChange(
                                member.user_id,
                                event.target.value,
                              )
                            }
                            value={member.role}
                          >
                            <option value="admin">Administrador</option>
                            <option value="member">Operario</option>
                          </select>
                        )}
                      </td>
                      <td>
                        {canManageAdmin && member.role !== "owner" && (
                          <button
                            aria-label={`Remover a ${member.email}`}
                            className="icon-button danger-icon"
                            disabled={teamBusy}
                            onClick={() => void handleRemoveMember(member)}
                            title="Remover de la empresa"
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
                  Invitar usuario por correo
                  <input
                    maxLength={254}
                    onChange={(event) => setInviteEmail(event.target.value)}
                    placeholder="operario@taller.com"
                    required
                    type="email"
                    value={inviteEmail}
                  />
                </label>
                <label>
                  Rol inicial
                  <select
                    onChange={(event) => setInviteRole(event.target.value)}
                    value={inviteRole}
                  >
                    <option value="member">Operario</option>
                    <option value="admin">Administrador</option>
                  </select>
                </label>
              </div>
              <button
                className="button secondary"
                disabled={teamBusy}
                type="submit"
              >
                <UserPlus size={15} />
                {teamBusy ? "Enviando…" : "Invitar al equipo"}
              </button>
            </form>
          )}
        </div>
      </section>
    </section>
  );
}
