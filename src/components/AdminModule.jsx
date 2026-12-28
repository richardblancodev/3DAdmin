import { useCallback, useEffect, useState } from "react";
import { Building2, UserPlus } from "lucide-react";
import { useI18n } from "../i18n";
import { supabase } from "../lib/supabase";

function requireSupabase() {
  if (!supabase) throw new Error("Supabase is not configured.");
  return supabase;
}

export default function AdminModule({
  activeCompanyId,
  onCompanyChanged,
}) {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const [companies, setCompanies] = useState([]);
  const [email, setEmail] = useState("");
  const [selectedCompanyId, setSelectedCompanyId] = useState("");
  const [newCompanyName, setNewCompanyName] = useState("");
  const [createCompany, setCreateCompany] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");

  const loadCompanies = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const client = requireSupabase();
      const { data, error } = await client
        .from("companies")
        .select("id, name, created_at")
        .order("name");
      if (error) throw error;
      const list = data ?? [];
      setCompanies(list);
      setSelectedCompanyId((current) => {
        if (current && list.some((company) => company.id === current)) {
          return current;
        }
        return activeCompanyId || "";
      });
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not load workspaces."
            : "No se pudieron cargar las empresas.",
      );
    } finally {
      setLoading(false);
    }
  }, [activeCompanyId, isEn]);

  useEffect(() => {
    void loadCompanies();
  }, [loadCompanies]);

  async function handleCompanyChange(event) {
    const companyId = event.target.value;
    setSelectedCompanyId(companyId);
    setErrorMessage("");
    setNotice("");
    try {
      const client = requireSupabase();
      const { error } = await client.rpc("set_active_company", {
        p_company_id: companyId,
      });
      if (error) throw error;
      await onCompanyChanged();
      setNotice(isEn ? "Active workspace updated." : "Empresa activa actualizada.");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not switch active workspace."
            : "No se pudo cambiar la empresa activa.",
      );
    }
  }

  async function handleInvite(event) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage("");
    setNotice("");
    try {
      const client = requireSupabase();
      const { data, error } = await client.functions.invoke(
        "admin-provision-user",
        {
          body: createCompany
            ? { email, company_name: newCompanyName }
            : { email, company_id: selectedCompanyId },
        },
      );
      if (error) {
        let detail = data?.error ?? error.message;
        if (error.context instanceof Response) {
          const responseBody = await error.context.json().catch(() => null);
          detail = responseBody?.error ?? detail;
        }
        throw new Error(
          detail ||
            (isEn
              ? "Could not send invitation."
              : "No se pudo enviar la invitación."),
        );
      }
      if (data?.error) throw new Error(data.error);
      setNotice(
        data?.message ?? (isEn ? "Invitation sent." : "Invitación enviada."),
      );
      setEmail("");
      setNewCompanyName("");
      setCreateCompany(false);
      await loadCompanies();
      if (data?.company_id && !activeCompanyId) {
        const { error: selectionError } = await requireSupabase().rpc(
          "set_active_company",
          { p_company_id: data.company_id },
        );
        if (selectionError) throw selectionError;
        const context = await onCompanyChanged();
        setSelectedCompanyId(context?.active_company_id ?? data.company_id);
      }
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not create user."
            : "No se pudo crear el usuario.";
      setErrorMessage(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isEn ? "GLOBAL ADMINISTRATION" : "ADMINISTRACIÓN GLOBAL"}
          </p>
          <h1>{isEn ? "Companies & users" : "Empresas y usuarios"}</h1>
          <p className="muted">
            {isEn
              ? "Invite users to a workspace and switch active company. Data isolation is enforced in Supabase via RLS."
              : "Invita usuarios a una empresa y cambia el espacio de trabajo. El acceso a los datos se aplica también en Supabase mediante RLS."}
          </p>
        </div>
        <button
          className="button secondary"
          disabled={loading}
          onClick={() => void loadCompanies()}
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
      {notice && (
        <p className="message success" role="status">
          {notice}
        </p>
      )}

      <section className="inventory-panel">
        <div className="panel-heading">
          <div>
            <h2>
              <Building2 size={18} />{" "}
              {isEn ? "Active workspace" : "Espacio de trabajo activo"}
            </h2>
            <p className="muted">
              {isEn
                ? "As global admin you can inspect one company at a time."
                : "Como administrador global puedes revisar una empresa a la vez."}
            </p>
          </div>
        </div>
        {loading ? (
          <p className="muted">
            {isEn ? "Loading companies…" : "Cargando empresas…"}
          </p>
        ) : companies.length ? (
          <label>
            {isEn ? "Company" : "Empresa"}
            <select
              onChange={(event) => void handleCompanyChange(event)}
              value={selectedCompanyId}
            >
              <option disabled value="">
                {isEn
                  ? "Select a company to activate"
                  : "Selecciona una empresa para activar"}
              </option>
              {companies.map((company) => (
                <option key={company.id} value={company.id}>
                  {company.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p className="message info">
            {isEn
              ? "No companies yet. Create the first one when inviting its first user."
              : "Aún no hay empresas. Puedes crear la primera al invitar a su primer usuario."}
          </p>
        )}
        {!!companies.length && (
          <ul className="admin-company-list">
            {companies.map((company) => (
              <li key={company.id}>
                <span>{company.name}</span>
                {company.id === activeCompanyId && (
                  <strong>{isEn ? "Active" : "Activa"}</strong>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="inventory-panel">
        <div className="panel-heading">
          <div>
            <h2>
              <UserPlus size={18} />{" "}
              {isEn ? "Invite user" : "Invitar usuario"}
            </h2>
            <p className="muted">
              {isEn
                ? "An email will be sent so the user can set a password and access the selected company."
                : "Se enviará un correo para que el usuario establezca su contraseña y acceda a la empresa seleccionada."}
            </p>
          </div>
        </div>
        <form className="form-stack" onSubmit={handleInvite}>
          <label>
            {isEn ? "User email" : "Correo electrónico del usuario"}
            <input
              autoComplete="email"
              maxLength={254}
              onChange={(event) => setEmail(event.target.value)}
              required
              type="email"
              value={email}
            />
          </label>
          <label className="checkbox-field">
            <input
              checked={createCompany}
              onChange={(event) => setCreateCompany(event.target.checked)}
              type="checkbox"
            />
            {isEn
              ? "Create a new company for this user"
              : "Crear una empresa nueva para este usuario"}
          </label>
          {createCompany ? (
            <label>
              {isEn ? "Company name" : "Nombre de la empresa"}
              <input
                maxLength={160}
                minLength={2}
                onChange={(event) => setNewCompanyName(event.target.value)}
                required
                value={newCompanyName}
              />
            </label>
          ) : (
            <label>
              {isEn ? "Target company" : "Empresa a la que pertenecerá"}
              <select
                onChange={(event) => setSelectedCompanyId(event.target.value)}
                required
                value={selectedCompanyId}
              >
                <option disabled value="">
                  {isEn ? "Select a company" : "Selecciona una empresa"}
                </option>
                {companies.map((company) => (
                  <option key={company.id} value={company.id}>
                    {company.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="button primary"
            disabled={busy || loading || (!createCompany && !companies.length)}
            type="submit"
          >
            {busy
              ? isEn
                ? "Sending invitation…"
                : "Enviando invitación…"
              : isEn
                ? "Create user & send invitation"
                : "Crear usuario y enviar invitación"}
          </button>
        </form>
      </section>
    </section>
  );
}
