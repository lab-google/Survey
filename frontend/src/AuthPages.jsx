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


// Use the existing MonsterPort Google OAuth redirect with server-side PKCE.
// The browser keeps only the opaque, one-time Survey challenge identifier.
const googleAuthEnabled = import.meta.env.VITE_GOOGLE_AUTH_ENABLED === "true";
const googleFlowKey = "survey.google.flow.v2";
let callbackRequest;
let callbackChallenge;
function readGoogleCallback() {
  const url = new URL(location.href);
  if (!url.searchParams.has("code") && !url.searchParams.has("error")) return null;
  const challengeId = sessionStorage.getItem(googleFlowKey);
  const code = url.searchParams.get("code");
  const denied = url.searchParams.has("error");
  for (const key of ["code","error","error_code","error_description","state"]) url.searchParams.delete(key);
  url.hash = "/admin/login";
  history.replaceState(history.state,"",url);
  if (denied || !code || !challengeId) return { error: "Google 登入已取消或已逾期，請重新登入。" };
  return { code, challengeId };
}
const googleCallback = googleAuthEnabled ? readGoogleCallback() : null;

function GoogleLogin({ busy, setBusy, setError }) {
  const [needsLink, setNeedsLink] = useState(false);
  const [password, setPassword] = useState("");
  const busyRef = useRef(false);
  const challengeRef = useRef(null);

  function complete(result) {
    if (!result.data?.token || !result.data?.admin) throw new Error("登入服務未回傳有效的工作階段。");
    sessionStorage.removeItem(googleFlowKey);
    adminSession.set(result.data);
    go("/admin");
  }

  useEffect(() => {
    if (!googleAuthEnabled || !googleCallback || callbackChallenge === "done") return;
    let active = true;
    if (googleCallback.error) {
      callbackChallenge = "done";
      sessionStorage.removeItem(googleFlowKey);
      setError(googleCallback.error);
      return;
    }
    const { code, challengeId } = googleCallback;
    callbackChallenge = challengeId;
    challengeRef.current = challengeId;
    busyRef.current = true;
    setBusy(true);
    if (!callbackRequest) callbackRequest = api.googleAuthLogin({mode:"redirect",code,challengeId});
    callbackRequest.then(result => {
      if (!active) return;
      complete(result);
      callbackChallenge = "done";
    }).catch(error => {
      if (!active) return;
      if (error.code === "GOOGLE_LINK_REQUIRED") {
        setNeedsLink(true);
      } else {
        callbackChallenge = "done";
        sessionStorage.removeItem(googleFlowKey);
        setError(error);
      }
    }).finally(() => {
      busyRef.current = false;
      if (active) setBusy(false);
    });
    return () => { active = false; };
  }, [setBusy, setError]);

  async function start() {
    if (busyRef.current || busy) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.googleAuthStart({mode:"redirect"});
      const {url,challengeId} = result.data || {};
      const target = new URL(url);
      if (target.origin !== "https://unapiwajmgqqtdkixaab.supabase.co" || target.pathname !== "/auth/v1/authorize" || !/^[a-f0-9]{64}$/i.test(challengeId || "")) {
        throw new Error("Google 登入設定異常，請稍後重試。");
      }
      sessionStorage.setItem(googleFlowKey,challengeId);
      location.assign(target.href);
    } catch (error) {
      setError(error);
      busyRef.current = false;
      setBusy(false);
    }
  }
  async function linkAccount() {
    if (!password || !challengeRef.current || busyRef.current || busy) return;
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const result = await api.googleAuthLogin({mode:"redirect",challengeId:challengeRef.current,password});
      complete(result);
      callbackChallenge = "done";
    } catch (error) {
      callbackChallenge = "done";
      sessionStorage.removeItem(googleFlowKey);
      setError(error);
      setNeedsLink(false);
      setPassword("");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  function cancelLink() {
    callbackChallenge = "done";
    sessionStorage.removeItem(googleFlowKey);
    challengeRef.current = null;
    setNeedsLink(false);
    setPassword("");
    setError(null);
  }
  if (!googleAuthEnabled) return null;
  return (
    <div className="stack">
      {!needsLink && <button type="button" className="btn" onClick={start} disabled={busy} aria-label="使用 Google 帳號繼續" style={{display:"flex",justifyContent:"center",alignItems:"center",gap:10,background:"#fff",color:"#1f1f1f",border:"1px solid #dadce0"}}>
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#4285F4" d="M43.61 24.46c0-1.42-.13-2.78-.36-4.1H24v7.76h11.02a9.42 9.42 0 0 1-4.09 6.18v5.05h6.62c3.87-3.56 6.06-8.82 6.06-14.89z"/><path fill="#34A853" d="M24 44c5.5 0 10.12-1.82 13.5-4.93l-6.62-5.05c-1.83 1.23-4.17 1.95-6.88 1.95-5.31 0-9.82-3.59-11.43-8.42H5.74v5.21A20 20 0 0 0 24 44z"/><path fill="#FBBC05" d="M12.57 27.55a12 12 0 0 1 0-7.1v-5.21H5.74a20 20 0 0 0 0 17.52z"/><path fill="#EA4335" d="M24 12.03c3 0 5.68 1.03 7.8 3.05l5.85-5.85C34.11 5.94 29.5 4 24 4A20 20 0 0 0 5.74 15.24l6.83 5.21C14.18 15.62 18.69 12.03 24 12.03z"/></svg>
        使用 Google 帳號繼續
      </button>}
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
