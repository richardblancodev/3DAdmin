import { useCallback, useEffect, useState } from "react";
import { BookOpen, Pencil, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import {
  createProduct,
  deleteProduct,
  getProducts,
  getWorkshopSettings,
  updateProduct,
} from "../services/business";
import { defaultWorkshopSettings, formatCurrency } from "../utils/business";

export default function CatalogModule() {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const [products, setProducts] = useState([]);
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
      const [nextProducts, nextSettings] = await Promise.all([
        getProducts(),
        getWorkshopSettings(),
      ]);
      setProducts(nextProducts);
      setSettings(nextSettings);
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudo cargar el catálogo.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  async function handleSubmit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name")).trim(),
      category: String(form.get("category")).trim(),
      description: String(form.get("description")).trim(),
      material: String(form.get("material")).trim(),
      grams_per_unit: Number(form.get("grams_per_unit")),
      hours_per_unit: Number(form.get("hours_per_unit")),
      post_processing_hours_per_unit: Number(
        form.get("post_processing_hours_per_unit"),
      ),
      default_price: Number(form.get("default_price")),
      vat_rate:
        form.get("vat_rate") === ""
          ? null
          : Number(form.get("vat_rate")) / 100,
    };
    setBusy(true);
    setErrorMessage("");
    try {
      if (editing) await updateProduct(editing.id, input);
      else await createProduct(input);
      setShowForm(false);
      setEditing(null);
      await refresh();
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudo guardar el producto.",
      );
    } finally {
      setBusy(false);
    }
  }
  function startEdit(product) {
    setEditing(product);
    setShowForm(true);
  }
  const fmt = (amount) =>
    formatCurrency(amount, settings.currency_code, settings.locale);
  async function handleDelete(product) {
    if (
      !window.confirm(
        `¿Eliminar "${product.name}" del catálogo? No se puede eliminar si ya está asociado a un pedido.`,
      )
    )
      return;
    setErrorMessage("");
    try {
      await deleteProduct(product.id);
      setProducts((current) =>
        current.filter((item) => item.id !== product.id),
      );
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "No se pudo eliminar el producto.",
      );
    }
  }
  return (
    <section className="module-page">
      <div className="page-heading">
        <div>
          <p className="eyebrow">
            {isEn ? "PRODUCTS & COLLECTIONS" : "PRODUCTOS Y COLECCIONES"}
          </p>
          <h1>{isEn ? "Catalog" : "Catálogo"}</h1>
          <p className="muted">
            {isEn
              ? "Save standard print parameters to quote orders faster."
              : "Guarda parámetros habituales para cotizar pedidos rápidamente."}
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
          {isEn ? "New product" : "Nuevo producto"}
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
            <h2>{isEn ? "Registered products" : "Productos registrados"}</h2>
            <p className="muted">
              {isEn
                ? "Grams, print hours, and base price are copied into new orders."
                : "Los gramos, horas y precio base se copian al pedido como valores iniciales."}
            </p>
          </div>
        </div>
        {loading ? (
          <div className="empty-state">
            <span className="spinner" />
            {isEn ? "Loading catalog…" : "Cargando catálogo…"}
          </div>
        ) : products.length === 0 ? (
          <div className="empty-state">
            <BookOpen size={30} />
            <strong>{isEn ? "Empty catalog" : "Catálogo vacío"}</strong>
            <span>
              {isEn
                ? "Register custom products or collection items."
                : "Registra productos personalizados o de tus colecciones."}
            </span>
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{isEn ? "Product" : "Producto"}</th>
                  <th>{isEn ? "Material" : "Material"}</th>
                  <th>{isEn ? "Grams / unit" : "Consumo / unidad"}</th>
                  <th>{isEn ? "Hours / unit" : "Tiempo / unidad"}</th>
                  <th>{settings.tax_label || "IVA"}</th>
                  <th>{isEn ? "Base price" : "Precio base"}</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr key={product.id}>
                    <td>
                      <div className="product-cell">
                        <span>
                          <strong>{product.name}</strong>
                          <small>
                            {product.category ||
                              product.description ||
                              (isEn ? "Uncategorized" : "Sin categoría")}
                          </small>
                        </span>
                      </div>
                    </td>
                    <td>{product.material || "—"}</td>
                    <td>{product.grams_per_unit} g</td>
                    <td>{product.hours_per_unit} h</td>
                    <td>
                      {product.vat_rate == null
                        ? `${isEn ? "Default" : "Predeterminado"} (${(settings.default_vat_rate * 100).toFixed(0)}%)`
                        : `${(product.vat_rate * 100).toFixed(2)}%`}
                    </td>
                    <td>{fmt(product.default_price)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          aria-label={`${isEn ? "Edit" : "Editar"} ${product.name}`}
                          className="icon-button"
                          onClick={() => startEdit(product)}
                          type="button"
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          aria-label={`${isEn ? "Delete" : "Eliminar"} ${product.name}`}
                          className="icon-button danger-icon"
                          onClick={() => {
                            void handleDelete(product);
                          }}
                          type="button"
                        >
                          <Trash2 size={16} />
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
            if (event.target === event.currentTarget && !busy) {
              setShowForm(false);
              setEditing(null);
            }
          }}
        >
          <section
            aria-labelledby="product-title"
            aria-modal="true"
            className="modal-card"
            role="dialog"
          >
            <div className="modal-heading">
              <div>
                <p className="eyebrow">{isEn ? "CATALOG" : "CATÁLOGO"}</p>
                <h2 id="product-title">
                  {editing
                    ? isEn
                      ? "Edit product"
                      : "Editar producto"
                    : isEn
                      ? "New product"
                      : "Nuevo producto"}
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
                <label className="span-two">
                  {isEn ? "Name" : "Nombre"}
                  <input
                    autoFocus
                    defaultValue={editing?.name ?? ""}
                    maxLength={160}
                    name="name"
                    required
                  />
                </label>
                <label>
                  {isEn ? "Collection / category" : "Colección / categoría"}
                  <input
                    defaultValue={editing?.category ?? ""}
                    maxLength={100}
                    name="category"
                    placeholder={isEn ? "e.g. Decor" : "Ej. Decoración"}
                  />
                </label>
                <label>
                  {isEn ? "Material" : "Material"}
                  <input
                    defaultValue={editing?.material ?? ""}
                    maxLength={80}
                    name="material"
                    placeholder="PLA, PETG…"
                  />
                </label>
                <label>
                  {isEn ? "Material per unit (g)" : "Material por unidad (g)"}
                  <input
                    defaultValue={editing?.grams_per_unit ?? 0}
                    min="0"
                    name="grams_per_unit"
                    required
                    step="0.1"
                    type="number"
                  />
                </label>
                <label>
                  {isEn ? "Print time per unit (h)" : "Tiempo por unidad (h)"}
                  <input
                    defaultValue={editing?.hours_per_unit ?? 0}
                    min="0"
                    name="hours_per_unit"
                    required
                    step="0.1"
                    type="number"
                  />
                </label>
                <label>
                  {isEn
                    ? "Post-processing / labor (h)"
                    : "Postprocesamiento / mano de obra (h)"}
                  <input
                    defaultValue={editing?.post_processing_hours_per_unit ?? 0}
                    min="0"
                    name="post_processing_hours_per_unit"
                    required
                    step="0.1"
                    type="number"
                  />
                </label>
                <label>
                  {isEn
                    ? `Product ${settings.tax_label || "Tax"} (%; blank = default)`
                    : `${settings.tax_label || "IVA"} del producto (%; vacío = predeterminado)`}
                  <input
                    defaultValue={
                      editing?.vat_rate == null
                        ? ""
                        : Number((editing.vat_rate * 100).toFixed(2))
                    }
                    max="100"
                    min="0"
                    name="vat_rate"
                    step="0.01"
                    type="number"
                  />
                </label>
                <label className="span-two">
                  {isEn
                    ? `Suggested base price (${settings.currency_code})`
                    : `Precio base sugerido (${settings.currency_code})`}
                  <input
                    defaultValue={editing?.default_price ?? 0}
                    min="0"
                    name="default_price"
                    required
                    step="0.01"
                    type="number"
                  />
                </label>
                <label className="span-two">
                  {isEn ? "Description" : "Descripción"}
                  <input
                    defaultValue={editing?.description ?? ""}
                    maxLength={500}
                    name="description"
                  />
                </label>
              </div>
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
                      ? "Save product"
                      : "Guardar producto"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </section>
  );
}
