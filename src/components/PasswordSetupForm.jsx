import { useState } from "react";
import { useI18n } from "../i18n";
import { supabase } from "../lib/supabase";
import LanguageSwitcher from "./LanguageSwitcher";

export default function PasswordSetupForm({ onComplete }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!supabase) {
      setErrorMessage(t("auth.supabaseMissingTitle"));
      return;
    }
    if (password !== confirmation) {
      setErrorMessage(t("auth.passwordMismatch"));
      return;
    }
    setBusy(true);
    setErrorMessage("");
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      window.history.replaceState(
        {},
        document.title,
        `${window.location.pathname}${window.location.search}`,
      );
      await onComplete();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("auth.savePassword"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-lang-row">
          <LanguageSwitcher compact />
        </div>
        <div className="brand-mark">3D</div>
        <p className="eyebrow">{t("auth.passwordSetupEyebrow")}</p>
        <h1>{t("auth.passwordSetupTitle")}</h1>
        <p className="muted">{t("auth.passwordSetupBody")}</p>
        <form className="form-stack" onSubmit={handleSubmit}>
          <label>
            {t("auth.newPassword")}
            <input
              autoComplete="new-password"
              minLength={8}
              onChange={(event) => setPassword(event.target.value)}
              required
              type="password"
              value={password}
            />
          </label>
          <label>
            {t("auth.confirmPassword")}
            <input
              autoComplete="new-password"
              minLength={8}
              onChange={(event) => setConfirmation(event.target.value)}
              required
              type="password"
              value={confirmation}
            />
          </label>
          {errorMessage && (
            <p className="message error" role="alert">
              {errorMessage}
            </p>
          )}
          <button
            className="button primary full-width"
            disabled={busy}
            type="submit"
          >
            {busy ? t("auth.savingPassword") : t("auth.savePassword")}
          </button>
        </form>
      </section>
    </main>
  );
}
