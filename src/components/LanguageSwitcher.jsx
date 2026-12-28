import { Globe } from "lucide-react";
import { useI18n } from "../i18n";

export default function LanguageSwitcher({ compact = false }) {
  const { lang, setLang, t } = useI18n();

  return (
    <div
      aria-label={t("common.language")}
      className={`lang-switcher ${compact ? "compact" : ""}`}
      role="group"
    >
      <Globe aria-hidden="true" size={14} />
      <button
        className={lang === "es" ? "active" : ""}
        onClick={() => setLang("es")}
        type="button"
      >
        ES
      </button>
      <button
        className={lang === "en" ? "active" : ""}
        onClick={() => setLang("en")}
        type="button"
      >
        EN
      </button>
    </div>
  );
}
