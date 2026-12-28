import { useCallback, useEffect, useState } from "react";
import { Pencil, Plus, Trash2, UserRound } from "lucide-react";
import { useI18n } from "../i18n";
import {
  createCustomer,
  deleteCustomer,
  getCustomers,
  updateCustomer,
} from "../services/business";

const emptyForm = {
  name: "",
  email: "",
  phone: "",
  privacyConsent: false,
  privacyConsentMethod: "written",
};

export default function CustomersModule() {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const consentMethodLabels = {
    written: isEn ? "Written" : "Escrita",
    verbal: "Verbal",
    digital: "Digital",
    other: isEn ? "Other" : "Otro medio",
  };

  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(emptyForm);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      setCustomers(await getCustomers());
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not load customers."
            : "No se pudieron cargar los clientes.",
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  function startCreate() {
    setEditing(null);
    setForm(emptyForm);
    setShowForm(true);
  }

  function startEdit(customer) {
    setEditing(customer);
    setForm({
      name: customer.name,
      email: customer.email ?? "",
      phone: customer.phone ?? "",
      privacyConsent: customer.privacy_consent_status === "granted",
      privacyConsentMethod: customer.privacy_consent_method ?? "written",
    });
    setShowForm(true);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setErrorMessage("");
    try {
      if (!form.privacyConsent) {
        setErrorMessage(
          isEn
            ? "Please confirm that the customer authorized saving their contact details."
            : "Para guardar los datos en el directorio debes confirmar que el cliente autorizó su tratamiento.",
        );
        return;
      }
      const customerData = {
        ...form,
        privacy_consent_method: form.privacyConsentMethod,
      };
      if (editing) await updateCustomer(editing.id, customerData);
      else await createCustomer(customerData);
      setShowForm(false);
      setEditing(null);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not save customer."
            : "No se pudo guardar el cliente.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(customer) {
    if (
      !window.confirm(
        isEn
          ? `Delete customer "${customer.name}"?`
          : `¿Eliminar al cliente "${customer.name}"?`,
      )
    )
      return;
    setErrorMessage("");
    try {
      await deleteCustomer(customer.id);
      setCustomers((current) =>
        current.filter((item) => item.id !== customer.id),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not delete customer."
            : "No se pudo eliminar el cliente.",
      );
    }
  }

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isEn ? "BUSINESS RELATIONSHIPS" : "RELACIONES COMERCIALES"}
          </p>
          <h1>{isEn ? "Customers" : "Clientes"}</h1>
          <p className="muted">
            {isEn
              ? "Manage contacts linked to your quotes and orders."
              : "Administra contactos asociados a pedidos."}
          </p>
        </div>
        <button className="button primary" onClick={startCreate} type="button">
          <Plus size={17} />
          {isEn ? "New customer" : "Nuevo cliente"}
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
            <h2>{isEn ? "Customer directory" : "Directorio de clientes"}</h2>
            <p className="muted">
              {isEn
                ? "Legacy records without documented consent require confirmation before reusing in new orders."
                : "Los registros antiguos sin autorización registrada requieren confirmación antes de reutilizarse en nuevos pedidos."}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {isEn ? "Loading customers…" : "Cargando clientes…"}
          </div>
        ) : customers.length === 0 ? (
          <div className="empty-state">
            <UserRound size={30} />
            <strong>
              {isEn ? "No customers yet" : "Sin clientes registrados"}
            </strong>
            <span>
              {isEn
                ? "Add a customer here or directly when creating an order."
                : "Agrega un cliente desde aquí o directamente al crear un pedido."}
            </span>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{isEn ? "Name" : "Nombre"}</th>
                  <th>{isEn ? "Email" : "Correo"}</th>
                  <th>{isEn ? "Phone" : "Teléfono"}</th>
                  <th>{isEn ? "Data consent" : "Autorización de datos"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {customers.map((customer) => (
                  <tr key={customer.id}>
                    <td>
                      <strong>{customer.name}</strong>
                    </td>
                    <td>{customer.email || "—"}</td>
                    <td>{customer.phone || "—"}</td>
                    <td>
                      {customer.privacy_consent_status === "granted"
                        ? `${isEn ? "Granted" : "Autorizó"} · ${consentMethodLabels[customer.privacy_consent_method] ?? (isEn ? "Recorded" : "Registrada")}`
                        : isEn
                          ? "Consent pending"
                          : "Pendiente de autorización"}
                      {customer.privacy_consent_at && (
                        <small className="consent-date">
                          {new Date(customer.privacy_consent_at).toLocaleString(
                            isEn ? "en-US" : "es-CO",
                          )}
                        </small>
                      )}
                    </td>
                    <td>
                      <div className="row-actions">
                        <button
                          aria-label={`${isEn ? "Edit" : "Editar"} ${customer.name}`}
                          className="icon-button"
                          onClick={() => startEdit(customer)}
                          type="button"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          aria-label={`${isEn ? "Delete" : "Eliminar"} ${customer.name}`}
                          className="icon-button danger-icon"
                          onClick={() => {
                            void handleDelete(customer);
                          }}
                          type="button"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {showForm && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !busy)
              setShowForm(false);
          }}
        >
          <section
            aria-labelledby="customer-form-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{isEn ? "CUSTOMERS" : "CLIENTES"}</p>
                <h2 id="customer-form-title">
                  {editing
                    ? isEn
                      ? "Edit customer"
                      : "Editar cliente"
                    : isEn
                      ? "New customer"
                      : "Nuevo cliente"}
                </h2>
              </div>
              <button
                aria-label={isEn ? "Close" : "Cerrar"}
                className="icon-button"
                onClick={() => setShowForm(false)}
                type="button"
              >
                ×
              </button>
            </div>
            <form
              className="form-stack"
              onSubmit={(event) => {
                void handleSubmit(event);
              }}
            >
              <p className="message info">
                {isEn
                  ? "Store only the necessary contact details and confirm the customer authorized their use for quotes, orders, and related updates."
                  : "Guarda solo los datos necesarios. Antes de continuar, informa al cliente para qué se usarán y confirma su autorización."}
              </p>
              <label>
                {isEn ? "Name" : "Nombre"}
                <input
                  autoFocus
                  maxLength={120}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      name: event.target.value,
                    })
                  }
                  required
                  value={form.name}
                />
              </label>
              <label>
                {isEn ? "Email" : "Correo electrónico"}
                <input
                  autoComplete="email"
                  onChange={(event) =>
                    setForm({
                      ...form,
                      email: event.target.value,
                    })
                  }
                  type="email"
                  value={form.email}
                />
              </label>
              <label>
                {isEn ? "Phone" : "Teléfono"}
                <input
                  autoComplete="tel"
                  onChange={(event) =>
                    setForm({
                      ...form,
                      phone: event.target.value,
                    })
                  }
                  value={form.phone}
                />
              </label>
              <label className="checkbox-field">
                <input
                  checked={form.privacyConsent}
                  onChange={(event) =>
                    setForm({
                      ...form,
                      privacyConsent: event.target.checked,
                    })
                  }
                  required
                  type="checkbox"
                />
                {isEn
                  ? "I confirm the customer authorized storing these contact details."
                  : "Confirmo que el cliente autorizó el tratamiento de estos datos y recibió la información sobre su uso."}
              </label>
              <label>
                {isEn
                  ? "How consent was obtained"
                  : "Medio por el que se obtuvo la autorización"}
                <select
                  onChange={(event) =>
                    setForm({
                      ...form,
                      privacyConsentMethod: event.target.value,
                    })
                  }
                  required
                  value={form.privacyConsentMethod}
                >
                  {Object.entries(consentMethodLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {errorMessage && (
                <p className="message error" role="alert">
                  {errorMessage}
                </p>
              )}
              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => setShowForm(false)}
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
                      ? "Save customer"
                      : "Guardar cliente"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
