import { useState } from "react";
import appLogo from "../image/3D Admin Logo.svg";
import { supabase } from "../lib/supabase";

export default function AuthForm() {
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
        setNotice(
          "Si el correo existe en el sistema, recibirás un enlace para restablecer tu contraseña.",
        );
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
        error instanceof Error
          ? error.message
          : "No se pudo conectar con Supabase.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <img alt="3D Admin" className="auth-logo" src={appLogo} />
        <h1>{mode === "reset" ? "Recuperar acceso" : "Bienvenido"}</h1>
        <p className="muted">
          {mode === "reset"
            ? "Ingresa tu correo para recibir un enlace de restablecimiento."
            : "Accede al espacio de trabajo de tu empresa de impresión 3D."}
        </p>
        <form className="form-stack" onSubmit={handleSubmit}>
          <label>
            Correo electrónico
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
              Contraseña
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
              ? "Procesando…"
              : mode === "reset"
                ? "Enviar enlace de recuperación"
                : "Iniciar sesión"}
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
              ? "¿Olvidaste tu contraseña?"
              : "Volver a iniciar sesión"}
          </button>
        </div>
        <p className="muted auth-invite-note">
          El acceso es por invitación del administrador de tu empresa o plataforma.
        </p>
      </section>
    </main>
  );
}
