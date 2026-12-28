import { Archive, ArchiveRestore, Box, PackageOpen, Pencil } from "lucide-react";
import { useI18n } from "../i18n";
import { formatCurrency, getCurrencyLocale } from "../utils/business";

export default function FilamentTable({
  rolls,
  loading,
  currencyCode = "COP",
  locale = null,
  onEdit,
  onToggleArchive,
  supplierNames,
}) {
  const { lang } = useI18n();
  const isEn = lang === "en";
  const number = new Intl.NumberFormat(
    getCurrencyLocale(currencyCode, locale),
    { maximumFractionDigits: 0 },
  );

  if (loading)
    return (
      <div className="empty-state">
        <span className="spinner" />
        {isEn ? "Loading inventory…" : "Cargando inventario…"}
      </div>
    );
  if (rolls.length === 0) {
    return (
      <div className="empty-state">
        <PackageOpen size={30} />
        <strong>{isEn ? "No spools yet" : "Aún no hay bobinas"}</strong>
        <span>
          {isEn
            ? "Add your first spool to start tracking filament."
            : "Agrega tu primera bobina para empezar a controlar el material."}
        </span>
      </div>
    );
  }
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>{isEn ? "Filament" : "Filamento"}</th>
            <th>{isEn ? "Material" : "Material"}</th>
            <th>{isEn ? "Color" : "Color"}</th>
            <th>{isEn ? "Supplier" : "Proveedor"}</th>
            <th>{isEn ? "Available" : "Disponible"}</th>
            <th>{isEn ? "Cost / spool" : "Costo / rollo"}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {rolls.map((roll) => {
            const percent =
              roll.initial_weight_g > 0
                ? (roll.remaining_weight_g / roll.initial_weight_g) * 100
                : 0;
            return (
              <tr key={roll.id}>
                <td>
                  <div className="product-cell">
                    <span className="product-icon">
                      <Box size={17} />
                    </span>
                    <span>
                      <strong>{roll.brand}</strong>
                      <small>
                        {isEn ? "Spool" : "Bobina"} ·{" "}
                        {number.format(roll.initial_weight_g)} g
                      </small>
                    </span>
                  </div>
                </td>
                <td>
                  <span className="badge">{roll.material}</span>
                </td>
                <td>{roll.color}</td>
                <td>
                  {roll.supplier_id
                    ? (supplierNames[roll.supplier_id] ??
                      (isEn ? "Supplier unavailable" : "Proveedor no disponible"))
                    : "—"}
                </td>
                <td>
                  <div className="stock-cell">
                    <span>{number.format(roll.remaining_weight_g)} g</span>
                    <span className="progress-track">
                      <span
                        className="progress-bar"
                        style={{
                          width: `${Math.min(100, Math.max(0, percent))}%`,
                        }}
                      />
                    </span>
                  </div>
                </td>
                <td>{formatCurrency(roll.cost, currencyCode, locale)}</td>
                <td>
                  <div className="row-actions">
                    <button
                      aria-label={`${isEn ? "Edit spool" : "Editar bobina"} ${roll.brand} ${roll.color}`}
                      className="icon-button"
                      onClick={() => onEdit(roll)}
                      title={isEn ? "Edit spool" : "Editar bobina"}
                      type="button"
                    >
                      <Pencil size={15} />
                    </button>
                    {onToggleArchive && (
                      <button
                        aria-label={
                          roll.status === "archived"
                            ? `${isEn ? "Restore spool" : "Restaurar bobina"} ${roll.brand} ${roll.color}`
                            : `${isEn ? "Archive spool" : "Archivar bobina"} ${roll.brand} ${roll.color}`
                        }
                        className="icon-button"
                        onClick={() => onToggleArchive(roll)}
                        title={
                          roll.status === "archived"
                            ? isEn
                              ? "Restore spool"
                              : "Restaurar bobina"
                            : isEn
                              ? "Archive spool"
                              : "Archivar bobina"
                        }
                        type="button"
                      >
                        {roll.status === "archived" ? (
                          <ArchiveRestore size={15} />
                        ) : (
                          <Archive size={15} />
                        )}
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
