import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { translate } from "./translate.js";

const STORAGE_KEY = "3dadmin_lang";

function detectInitialLang() {
  if (typeof window === "undefined") return "es";
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "es" || saved === "en") return saved;
    const nav = (window.navigator?.language || "").toLowerCase();
    return nav.startsWith("en") ? "en" : "es";
  } catch {
    return "es";
  }
}

const I18nContext = createContext({
  lang: "es",
  setLang: () => {},
  t: (key, vars) => translate("es", key, vars),
});

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(detectInitialLang);

  const setLang = useCallback((nextLang) => {
    const normalized = nextLang === "en" ? "en" : "es";
    setLangState(normalized);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(STORAGE_KEY, normalized);
        document.documentElement.lang = normalized;
      } catch {
        // Ignore storage errors
      }
    }
  }, []);

  const t = useCallback((key, vars) => translate(lang, key, vars), [lang]);

  const value = useMemo(() => ({ lang, setLang, t }), [lang, setLang, t]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  return useContext(I18nContext);
}

export { translate };
