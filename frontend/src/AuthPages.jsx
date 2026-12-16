import { useEffect, useRef, useState } from "react";
import { api, adminSession } from "./api";

const go = (path) => {
  location.hash = path;
};
const ErrorBox = ({ error }) =>
  error ? <div className="alert error">{error.message || error}</div> : null;
const Field = ({ label, children }) => (
  <div className="field">
    <label>{label}</label>
    {children}
  </div>
);


/*
 * Google sign-in is enabled only after the GAS backend implements the two
 * authenticated OAuth endpoints and its Google OAuth client is configured.
 * googleAuthStart -> {clientId, nonce, challengeId}; googleAuthLogin verifies
 * signature, issuer, audience, expiration, nonce and the one-use challenge
 * before issuing the normal Survey session. Never trust browser email data.
 * Existing accounts must be explicitly linked after password authentication.
 */
// Reuse the existing MonsterPort browser OAuth client from QueueMonster.
// Its public client ID is not a secret. GAS must validate the same audience.
const GOOGLE_WEB_CLIENT_ID = "113413961731-ul2hvkcuf5ljnm0dp134bbefol1ksmts.apps.googleusercontent.com";
const googleAuthEnabled = import.meta.env.VITE_GOOGLE_AUTH_ENABLED === "true";
let googleScriptPromise;
function loadGoogleIdentity() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  if (!googleScriptPromise) {
    googleScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = () => window.google?.accounts?.id
        ? resolve(window.google.accounts.id)
        : reject(new Error("Google 登入服務無法載入。"));
      script.onerror = () => {
        script.remove();
        reject(new Error("Google 登入服務無法連線，請使用 Email 登入。"));
      };
      document.head.appendChild(script);
    }).catch((error) => {
      googleScriptPromise = undefined;
      throw error;
    });
  }
  return googleScriptPromise;
}

function GoogleLogin({ busy, setBusy, setError }) {
  const target = useRef(null);
  const busyRef = useRef(busy);
  busyRef.current = busy;
  const pending = useRef(null);
  const setupRef = useRef(null);
  const [loadError, setLoadError] = useState("");
  const [needsLink, setNeedsLink] = useState(false);
  const [password, setPassword] = useState("");
  useEffect(() => {
    if (!googleAuthEnabled) return;
    let active = true;
    async function finish(credential, challengeId, linkPassword) {
      if (!active || busyRef.current || !credential) return;
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const r = await api.googleAuthLogin({ credential, challengeId, ...(linkPassword ? { password: linkPassword } : {}) });
        if (!active) return;
        if (!r.data?.token || !r.data?.admin) throw new Error("登入服務未回傳有效的工作階段。");
        pending.current = null;
        setNeedsLink(false);
        setPassword("");
        adminSession.set(r.data);
        go("/admin");
      } catch (error) {
        if (!active) return;
        if (error.code === "GOOGLE_LINK_REQUIRED" && !linkPassword) {
          pending.current = { credential, challengeId };
          setNeedsLink(true);
          return;
        }
        pending.current = null;
        setNeedsLink(false);
        setPassword("");
        setError(error);
        if (target.current) target.current.replaceChildren();
        setup();
      } finally {
        busyRef.current = false;
        if (active) setBusy(false);
      }
    }
    async function setup() {
      try {
        setLoadError("");
        const [config, identity] = await Promise.all([api.googleAuthStart(), loadGoogleIdentity()]);
        if (!active) return;
        const { clientId, nonce, challengeId } = config.data || {};
        if (clientId !== GOOGLE_WEB_CLIENT_ID || !nonce || !challengeId) throw new Error("Google 登入尚未完成設定。");
        identity.initialize({
          client_id: GOOGLE_WEB_CLIENT_ID,
          nonce,
          auto_select: false,
          ux_mode: "popup",
          callback: ({ credential }) => finish(credential, challengeId),
        });
        if (target.current) {
          target.current.replaceChildren();
          const width = Math.min(400, Math.floor(target.current.clientWidth));
          identity.renderButton(target.current, {
            theme: "outline",
            size: "large",
            text: "continue_with",
            shape: "rectangular",
            locale: "zh_TW",
            ...(width > 0 ? { width } : {}),
          });
        }
      } catch (error) {
        if (active) setLoadError(error.message || "Google 登入暫時無法使用。");
      }
    }
    setupRef.current = { setup, finish };
    setup();
    return () => {
      active = false;
      pending.current = null;
      setupRef.current = null;
    };
  }, [setBusy, setError]);

  function linkAccount() {
    const request = pending.current;
    if (!request || !password || busyRef.current) return;
    setupRef.current?.finish(request.credential, request.challengeId, password);
  }
  function cancelLink() {
    pending.current = null;
    setNeedsLink(false);
    setPassword("");
    setError(null);
    setupRef.current?.setup();
  }

  if (!googleAuthEnabled) return null;
  return (
    <div className="stack">
      <div ref={target} aria-label="使用 Google 帳號繼續" style={{ display: needsLink ? "none" : "block" }} />
      {loadError && <div className="muted" role="status">{loadError} <button type="button" className="btn ghost" onClick={() => setupRef.current?.setup()}>重試</button></div>}
      {needsLink && <div className="stack">
        <p>此 Email 已有問卷怪獸帳號。請輸入原本的問卷怪獸密碼完成首次綁定。</p>
        <input className="input" type="password" autoComplete="current-password" aria-label="原有問卷怪獸密碼" value={password} onChange={e => setPassword(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); linkAccount(); } }} />
        <button type="button" className="btn primary" disabled={busy || !password} onClick={linkAccount}>綁定 Google 帳號並登入</button>
        <button type="button" className="btn ghost" disabled={busy} onClick={cancelLink}>取消</button>
      </div>}
      <div className="muted" style={{ textAlign: "center" }}>或使用 Email</div>
    </div>
  );
}

export function LoginPage({ Header }) {
  const [form, setForm] = useState({ email: "", password: "" }),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.adminLogin(form);
      adminSession.set(r.data);
      go("/admin");
    } catch (x) {
      setError(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell">
      <Header />
      <form className="narrow card stack" onSubmit={submit}>
        <div>
          <span className="badge">管理後台</span>
          <h1>登入</h1>
        </div>
        <ErrorBox error={error} />
        <GoogleLogin busy={busy} setBusy={setBusy} setError={setError} />
        <Field label="Email">
          <input
            autoFocus
            className="input"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
        </Field>
        <Field label="密碼">
          <input
            type="password"
            className="input"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        </Field>
        <button disabled={busy} className="btn primary">
          {busy ? "登入中…" : "登入"}
        </button>
        <div className="row spread">
          <button
            type="button"
            className="btn ghost"
            onClick={() => go("/register")}
          >
            建立帳號
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => go("/forgot-password")}
          >
            忘記密碼
          </button>
        </div>
      </form>
    </div>
  );
}
export function RegisterPage({ Header }) {
  const [form, setForm] = useState({
      email: "",
      password: "",
      confirmPassword: "",
    }),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.register(form);
      adminSession.set(r.data);
      go("/admin");
    } catch (x) {
      setError(x);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="shell">
      <Header />
      <form className="narrow card stack" onSubmit={submit}>
        <h1>建立管理帳號</h1>
        <ErrorBox error={error} />
        <GoogleLogin busy={busy} setBusy={setBusy} setError={setError} />
        <Field label="Email">
          <input
            type="email"
            className="input"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
        </Field>
        <Field label="密碼">
          <input
            type="password"
            className="input"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        </Field>
        <Field label="確認密碼">
          <input
            type="password"
            className="input"
            value={form.confirmPassword}
            onChange={(e) =>
              setForm({ ...form, confirmPassword: e.target.value })
            }
            required
          />
        </Field>
        <button disabled={busy} className="btn primary">
          {busy ? "建立中…" : "註冊"}
        </button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => go("/admin/login")}
        >
          返回登入
        </button>
      </form>
    </div>
  );
}
export function ForgotPage({ Header }) {
  const [email, setEmail] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try {
      const r = await api.forgotPassword({ email });
      setMessage(r.message);
      setError(null);
    } catch (x) {
      setError(x);
    }
  }
  return (
    <div className="shell">
      <Header />
      <form className="narrow card stack" onSubmit={submit}>
        <h1>忘記密碼</h1>
        <p className="muted">輸入註冊 Email，重設連結將在 15 分鐘後失效。</p>
        <ErrorBox error={error} />
        {message && <div className="alert success">{message}</div>}
        <Field label="Email">
          <input
            type="email"
            className="input"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </Field>
        <button className="btn primary">寄送重設信</button>
        <button
          type="button"
          className="btn ghost"
          onClick={() => go("/admin/login")}
        >
          返回登入
        </button>
      </form>
    </div>
  );
}
export function ResetPage({ Header }) {
  const token =
    new URLSearchParams(location.hash.split("?")[1] || "").get("token") || "";
  const [form, setForm] = useState({ password: "", confirmPassword: "" }),
    [message, setMessage] = useState(""),
    [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try {
      const r = await api.resetPassword({ ...form, token });
      setMessage(r.message);
      setError(null);
    } catch (x) {
      setError(x);
    }
  }
  return (
    <div className="shell">
      <Header />
      <form className="narrow card stack" onSubmit={submit}>
        <h1>設定新密碼</h1>
        <ErrorBox error={error} />
        {message && <div className="alert success">{message}</div>}
        <Field label="新密碼">
          <input
            type="password"
            className="input"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        </Field>
        <Field label="確認新密碼">
          <input
            type="password"
            className="input"
            value={form.confirmPassword}
            onChange={(e) =>
              setForm({ ...form, confirmPassword: e.target.value })
            }
            required
          />
        </Field>
        <button className="btn primary">更新密碼</button>
        {message && (
          <button
            type="button"
            className="btn secondary"
            onClick={() => go("/admin/login")}
          >
            前往登入
          </button>
        )}
      </form>
    </div>
  );
}
export function ProfilePage({ Header }) {
  const session = adminSession.get(),
    [form, setForm] = useState({
      name: session?.admin?.name || "",
      email: session?.admin?.email || "",
      password: "",
      confirmPassword: "",
    }),
    [message, setMessage] = useState(""),
    [error, setError] = useState(null);
  async function submit(e) {
    e.preventDefault();
    try {
      const r = await api.adminUpdateProfile({ token: session.token, ...form });
      const updated = { ...session, admin: r.data };
      adminSession.set(updated);
      setMessage("個人資料已更新");
      setError(null);
      setForm({ ...form, password: "", confirmPassword: "" });
    } catch (x) {
      setError(x);
    }
  }
  return (
    <div className="shell">
      <Header admin={session} />
      <main className="narrow card stack">
        <h1>個人資料</h1>
        <ErrorBox error={error} />
        {message && <div className="alert success">{message}</div>}
        <form className="stack" onSubmit={submit}>
          <Field label="顯示名稱">
            <input
              className="input"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Email／登入名稱">
            <input
              className="input"
              disabled={session?.admin?.email === "kgi"}
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
          </Field>
          <Field label="新密碼（不修改請留空）">
            <input
              type="password"
              className="input"
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
            />
          </Field>
          <Field label="確認新密碼">
            <input
              type="password"
              className="input"
              value={form.confirmPassword}
              onChange={(e) =>
                setForm({ ...form, confirmPassword: e.target.value })
              }
            />
          </Field>
          <button className="btn primary">儲存</button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => go("/admin")}
          >
            返回專案
          </button>
        </form>
      </main>
    </div>
  );
}
