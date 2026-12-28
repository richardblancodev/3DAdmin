import { useState } from "react";
import { useI18n } from "../i18n";
import appLogo from "../image/3D Admin Logo.svg";
import { supabase } from "../lib/supabase";
import LanguageSwitcher from "./LanguageSwitcher";

export default function AuthForm() {
  const { t } = useI18n();
  const [mode, setMode] = useState("login"); // 'login' | 'reset'
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    if (!supabase) return;
    setBusy(true);
    setErrorMessage("");
    setNotice("");
    try {
      if (mode === "reset") {
        const { error } = await supabase.auth.resetPasswordForEmail(
          email.trim(),
          { redirectTo: window.location.origin },
        );
        if (error) {
          setErrorMessage(error.message);
          return;
        }
        setNotice(t("auth.recoverySent"));
      } else {
        const result = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (result.error) {
          setErrorMessage(result.error.message);
          return;
        }
      }
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : t("auth.accessUnavailableFallback"),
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
        <img alt="3D Admin" className="auth-logo" src={appLogo} />
        <h1>
          {mode === "reset" ? t("auth.forgotPassword") : t("auth.loginTitle")}
        </h1>
        <p className="muted">{t("auth.loginSubtitle")}</p>
        <form className="form-stack" onSubmit={handleSubmit}>
          <label>
            {t("auth.email")}
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          {mode === "login" && (
            <label>
              {t("auth.password")}
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
          )}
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
          <button
            className="button primary full-width"
            disabled={busy}
            type="submit"
          >
            {busy
              ? t("auth.signingIn")
              : mode === "reset"
                ? t("auth.sendRecovery")
                : t("auth.signIn")}
          </button>
        </form>
        <div className="auth-footer-actions">
          <button
            className="inline-link"
            onClick={() => {
              setMode(mode === "login" ? "reset" : "login");
              setErrorMessage("");
              setNotice("");
            }}
            type="button"
          >
            {mode === "login"
              ? t("auth.forgotPassword")
              : t("auth.backToLogin")}
          </button>
        </div>
      </section>
    </main>
  );
}
