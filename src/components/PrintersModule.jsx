import { useCallback, useEffect, useState } from "react";
import { Pencil, Printer, Plus, Wrench } from "lucide-react";
import { useI18n } from "../i18n";
import {
  createPrinter,
  getPrinters,
  getWorkshopSettings,
  updatePrinter,
  updatePrinterStatus,
} from "../services/business";
import { defaultWorkshopSettings, formatCurrency } from "../utils/business";

export default function PrintersModule() {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const statusLabels = {
    available: isEn ? "Available" : "Disponible",
    printing: isEn ? "Printing" : "Imprimiendo",
    maintenance: isEn ? "Maintenance" : "Mantenimiento",
    inactive: isEn ? "Inactive" : "Inactiva",
  };

  const [printers, setPrinters] = useState([]);
  const [settings, setSettings] = useState(defaultWorkshopSettings);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const [nextPrinters, nextSettings] = await Promise.all([
        getPrinters(),
        getWorkshopSettings(),
      ]);
      setPrinters(nextPrinters);
      setSettings(nextSettings);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not load printers."
            : "No se pudieron cargar las impresoras.",
      );
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name")).trim(),
      model: String(form.get("model")).trim(),
      power_w: Number(form.get("power_w")),
      wear_per_hour: Number(form.get("wear_per_hour")),
      notes: String(form.get("notes")).trim(),
    };
    setBusy(true);
    setErrorMessage("");
    try {
      if (editing) await updatePrinter(editing.id, input);
      else await createPrinter(input);
      setShowForm(false);
      setEditing(null);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not save printer."
            : "No se pudo guardar la impresora.",
      );
    } finally {
      setBusy(false);
    }
  }

  async function handleStatusChange(id, status) {
    try {
      await updatePrinterStatus(id, status);
      setPrinters((current) =>
        current.map((printer) =>
          printer.id === id ? { ...printer, status } : printer,
        ),
      );
      setErrorMessage("");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : isEn
            ? "Could not update status."
            : "No se pudo actualizar el estado.",
      );
    }
  }

  function startEdit(printer) {
    setEditing(printer);
    setShowForm(true);
  }

  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);

  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isEn ? "WORKSHOP EQUIPMENT" : "EQUIPOS DEL TALLER"}
          </p>
          <h1>{isEn ? "Printers" : "Impresoras"}</h1>
          <p className="muted">
            {isEn
              ? "Track power draw and wear cost per printer for accurate quoting."
              : "Mantén potencias y desgaste por equipo para cotizar con precisión."}
          </p>
        </div>
        <button
          className="button primary"
          onClick={() => {
            setEditing(null);
            setShowForm(true);
          }}
          type="button"
        >
          <Plus size={17} />
          {isEn ? "Add printer" : "Agregar impresora"}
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
            <h2>{isEn ? "Registered printers" : "Equipos registrados"}</h2>
            <p className="muted">
              {isEn
                ? "Power and wear rates are used in cost estimates."
                : "Los valores de potencia y desgaste se utilizan en las estimaciones."}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {isEn ? "Loading printers…" : "Cargando impresoras…"}
          </div>
        ) : printers.length === 0 ? (
          <div className="empty-state">
            <Printer size={30} />
            <strong>
              {isEn ? "No printers yet" : "Aún no hay impresoras"}
            </strong>
            <span>
              {isEn
                ? "Register your printer model and operating parameters."
                : "Registra el modelo y sus parámetros de funcionamiento."}
            </span>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{isEn ? "Printer" : "Impresora"}</th>
                  <th>{isEn ? "Power" : "Consumo"}</th>
                  <th>{isEn ? "Wear / hour" : "Desgaste / hora"}</th>
                  <th>{isEn ? "Status" : "Estado"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {printers.map((printer) => (
                  <tr key={printer.id}>
                    <td>
                      <div className="product-cell">
                        <span className="product-icon">
                          <Printer size={17} />
                        </span>
                        <span>
                          <strong>{printer.name}</strong>
                          <small>
                            {printer.model ||
                              (isEn
                                ? "Model not specified"
                                : "Modelo sin especificar")}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>{printer.power_w} W</td>
                    <td>{fmt(printer.wear_per_hour)}</td>
                    <td>
                      <select
                        aria-label={`${isEn ? "Status of" : "Estado de"} ${printer.name}`}
                        className={`status-select ${printer.status}`}
                        onChange={(event) => {
                          void handleStatusChange(
                            printer.id,
                            event.target.value,
                          );
                        }}
                        value={printer.status}
                      >
                        {Object.keys(statusLabels).map((status) => (
                          <option key={status} value={status}>
                            {statusLabels[status]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <button
                        aria-label={`${isEn ? "Edit" : "Editar"} ${printer.name}`}
                        className="icon-button"
                        onClick={() => startEdit(printer)}
                        type="button"
                      >
                        <Pencil size={15} />
                      </button>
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
            if (event.target === event.currentTarget && !busy) {
              setShowForm(false);
              setEditing(null);
            }
          }}
        >
          <section
            aria-labelledby="printer-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{isEn ? "PRINTER" : "EQUIPO"}</p>
                <h2 id="printer-title">
                  {editing
                    ? isEn
                      ? "Edit printer"
                      : "Editar impresora"
                    : isEn
                      ? "Add printer"
                      : "Agregar impresora"}
                </h2>
              </div>
              <button
                aria-label={isEn ? "Close" : "Cerrar"}
                className="icon-button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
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
              <div className="field-grid">
                <label>
                  {isEn ? "Name" : "Nombre"}
                  <input
                    autoFocus
                    defaultValue={editing?.name ?? ""}
                    maxLength={120}
                    name="name"
                    placeholder={isEn ? "e.g. Bambu A1" : "Ej. Sparkx i7"}
                    required
                  />
                </label>
                <label>
                  {isEn ? "Model" : "Modelo"}
                  <input
                    defaultValue={editing?.model ?? ""}
                    maxLength={120}
                    name="model"
                    placeholder={
                      isEn ? "Model or variant" : "Modelo o variante"
                    }
                  />
                </label>
                <label>
                  {isEn ? "Average power (W)" : "Consumo promedio (W)"}
                  <input
                    defaultValue={editing?.power_w ?? 200}
                    min="0"
                    name="power_w"
                    required
                    step="1"
                    type="number"
                  />
                </label>
                <label>
                  {isEn
                    ? `Wear per hour (${settings.currency_code})`
                    : `Desgaste por hora (${settings.currency_code})`}
                  <input
                    defaultValue={editing?.wear_per_hour ?? 0}
                    min="0"
                    name="wear_per_hour"
                    required
                    step="0.01"
                    type="number"
                  />
                </label>
                <label className="span-two">
                  {isEn ? "Notes" : "Notas"}
                  <input
                    defaultValue={editing?.notes ?? ""}
                    maxLength={500}
                    name="notes"
                  />
                </label>
              </div>
              <p className="message info">
                <Wrench size={14} />{" "}
                {isEn
                  ? "This printer's power draw and wear cost are used when quoting."
                  : "Se usa el consumo real estimado y costo de desgaste de este equipo al cotizar."}
              </p>
              {errorMessage && (
                <p className="message error" role="alert">
                  {errorMessage}
                </p>
              )}
              <div className="form-actions">
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => {
                    setShowForm(false);
                    setEditing(null);
                  }}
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
                      ? "Save printer"
                      : "Guardar impresora"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
