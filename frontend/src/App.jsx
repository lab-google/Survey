import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import { api, adminSession, userSession, createRequestId } from "./api";
import { mergeSurveyAnswers, resumeGuestId, resumeUrl } from "./surveySync";
import {
  LoginPage,
  RegisterPage,
  ForgotPage,
  ResetPage,
  ProfilePage,
} from "./AuthPages";
import {
  AdvancedEditor,
  AdvancedOptionFields,
  AdvancedQuestion,
  ADVANCED_OPTION_TYPES,
} from "./AdvancedQuestions";
import Landing from "./Landing";
import { parseUserPaste } from "./userPaste";
import { decodeAnswer } from "./answerDisplay";
import { focusSurveyError, validationNotice, matrixErrors, matrixCellId, serverErrors } from "./surveyErrors";

const toastEvent = new EventTarget();
window.toast = (message, type = "success") => {
  toastEvent.dispatchEvent(new CustomEvent("toast", { detail: { message, type } }));
};

export function ToastContainer() {
  const [toasts, setToasts] = useState([]);
  useEffect(() => {
    const handler = (e) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, ...e.detail }]);
      setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3000);
    };
    toastEvent.addEventListener("toast", handler);
    return () => toastEvent.removeEventListener("toast", handler);
  }, []);
  return (
    <div className="toast-container">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          {t.message}
        </div>
      ))}
    </div>
  );
}

const TYPES = {
  short: "簡答",
  paragraph: "詳答",
  single: "單選題",
  checkbox: "核取方塊",
  dropdown: "下拉式選單",
  scale: "線性刻度",
  radio_grid: "單選方格",
  checkbox_grid: "核取方塊格",
  date: "日期",
  time: "時間",
  signature: "簽名題",
  multi_image: "檔案/圖片上傳",
  linked_multi: "連結型多選題",
  linked_short: "連結型簡答題",
  linked_matrix: "連結型矩陣題",
  image_choice: "圖片選擇題",
  star_rating: "星級評分題",
  cascading: "巢狀選擇題",
  ranking: "項目排序題",
  allocation: "總計分配題",
  inventory: "限量／庫存題",
  heatmap: "熱點點擊題",
  text_highlight: "文字螢光筆題",
  maxdiff: "最大差異法題",
  location: "地圖定位題",
  terms: "條款同意題",
};
const TYPE_GROUPS = [
  {
    label: "基礎與文字",
    types: ["short", "paragraph", "date", "time"],
  },
  {
    label: "標準選擇",
    types: ["single", "checkbox", "dropdown", "image_choice"],
  },
  {
    label: "評分與矩陣",
    types: ["scale", "star_rating", "radio_grid", "checkbox_grid", "allocation"],
  },
  {
    label: "視覺與多媒體",
    types: ["signature", "multi_image", "heatmap", "text_highlight", "location"],
  },
  {
    label: "進階研究與邏輯",
    types: ["cascading", "ranking", "inventory", "maxdiff", "terms"],
  },
  {
    label: "個人化動態",
    types: ["linked_multi", "linked_short", "linked_matrix"],
  },
];
const TABS = [
  "專案設定",
  "使用者設定",
  "問卷設計",
  "填寫狀況",
  "回答資料",
  "統計分析",
  "庫存管理",
  "附件管理",
  "分享設定",
  "操作紀錄",
];
let routeNavigationBlocker = null;
const go = (path) => {
  const request = new CustomEvent("app:navigate-request", { detail: { path }, cancelable: true });
  if (window.dispatchEvent(request)) {
    const currentHash = location.hash.replace(/^#/, "");
    if (currentHash === path) {
      window.dispatchEvent(new Event("hashchange"));
    } else {
      location.hash = path;
    }
  }
};
const fmt = (v) => (v ? new Date(v).toLocaleString("zh-TW") : "—");
const imageUrl = (url = "") => {
  const match = String(url).match(/[?&]id=([\w-]+)/);
  return match && String(url).includes("drive.google.com/uc") ? `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1600` : url;
};
function usePath() {
  const read = () => {
    if (location.hash.startsWith("#/")) return location.hash.slice(1).split("?")[0];
    const base = (import.meta.env.BASE_URL || "/").replace(/\/$/, "");
    let pathname = location.pathname;
    if (base && pathname.startsWith(base)) {
      pathname = pathname.slice(base.length);
    }
    if (pathname && pathname !== "/" && pathname !== "") {
      return (pathname.startsWith("/") ? pathname : "/" + pathname).split("?")[0];
    }
    return "/";
  };
  const [p, setP] = useState(read);
  useEffect(() => {
    if (!location.hash.startsWith("#/") && p !== "/") {
      location.hash = "#" + p;
    }
    const h = () => {
      const next = read();
      if (routeNavigationBlocker?.(next)) {
        history.replaceState(null, "", `#${p}`);
        return;
      }
      setP(next);
    };
    addEventListener("hashchange", h);
    addEventListener("popstate", h);
    return () => {
      removeEventListener("hashchange", h);
      removeEventListener("popstate", h);
    };
  }, [p]);
  return p;
}
function ErrorBox({ error }) {
  return error ? (
    <div className="alert error">{error.message || error}</div>
  ) : null;
}
function Header({ admin }) {
  return (
    <header className="topbar">
      <div className="brand" onClick={() => go(admin ? "/admin" : "/")}>
        <img className="monster-logo" src={import.meta.env.BASE_URL + "favicon.svg"} alt="" aria-hidden="true" /><span>問卷怪獸</span>
      </div>
      {admin && (
        <div className="row account-actions">
          <button className="account-menu" onClick={() => go("/profile")} aria-label={`開啟 ${admin.admin.name} 的個人資料`} title="個人資料與帳號設定">
            <span className="account-avatar" aria-hidden="true">{String(admin.admin.name || "帳").trim().charAt(0).toUpperCase()}</span>
            <span className="account-menu-copy"><strong>{admin.admin.name}</strong><small>個人資料與帳號設定</small></span>
            <span className="account-chevron" aria-hidden="true">›</span>
          </button>
          <button
            className="btn ghost"
            onClick={() => {
              adminSession.clear();
              go("/admin/login");
            }}
          >
            登出
          </button>
        </div>
      )}
    </header>
  );
}

export default function App() {
  const path = usePath();
  const project = path.match(/^\/admin\/projects\/([^/]+)/);
  const survey = path.match(/^\/survey\/([^/]+)(\/login)?$/);
  if (survey)
    return <Survey key={survey[1]} projectId={survey[1]} loginOnly={Boolean(survey[2])} />;
  if (path === "/") return <Landing />;
  if (path === "/admin/login") return <LoginPage Header={Header} />;
  if (path === "/register") return <RegisterPage Header={Header} />;
  if (path === "/forgot-password") return <ForgotPage Header={Header} />;
  if (path.startsWith("/reset-password")) return <><ResetPage Header={Header} /><ToastContainer /></>;
  if (path === "/profile") return <><ProfilePage Header={Header} /><ToastContainer /></>;
  if (project) return <><ProjectEditor key={project[1]} projectId={project[1]} /><ToastContainer /></>;
  if (path.startsWith("/admin")) return <><Dashboard /><ToastContainer /></>;
  go("/");
  return <ToastContainer />;
}

function useAdmin() {
  const session = adminSession.get();
  useEffect(() => {
    if (!session) go("/admin/login");
  }, [session]);
  return session;
}
function Dashboard() {
  const admin = useAdmin(),
    [projects, setProjects] = useState([]),
    [error, setError] = useState(null),
    [creating, setCreating] = useState(false),
    [showCreate, setShowCreate] = useState(false),
    [projectName, setProjectName] = useState(""),
    [pendingCreate, setPendingCreate] = useState(null),
    [createNotice, setCreateNotice] = useState(""),
    [loading, setLoading] = useState(true);
  const createBusyRef = useRef(false);
  const createStorageKey = admin ? `survey.create.pending.${admin.admin?.id || admin.admin?.email || admin.admin?.name || "admin"}` : null;
  function rememberCreate(value) {
    setPendingCreate(value);
    if (createStorageKey) {
      if (value) sessionStorage.setItem(createStorageKey, JSON.stringify(value));
      else sessionStorage.removeItem(createStorageKey);
    }
  }
  function finishCreate(id) {
    rememberCreate(null);
    setCreateNotice("");
    go("/admin/projects/" + id);
  }
  async function confirmCreate(operation, allowSubmit = false) {
    const r = await api.adminCreateProjectStatus({token:admin.token, requestId:operation.requestId});
    const state = r.data?.state;
    if (state === "complete" && r.data.project_id) { finishCreate(r.data.project_id); return; }
    if (state === "failed") { rememberCreate(null); setCreateNotice(""); setError(new Error("專案尚未建立，請重新建立。")); return; }
    if (allowSubmit && (state === "not_started" || state === "ready")) {
      const created = await api.adminCreateProject({token:admin.token, requestId:operation.requestId, project:{name:operation.name}});
      if (!created.data?.project_id) throw new Error("建立結果尚待確認。");
      finishCreate(created.data.project_id); return;
    }
    setCreateNotice(state === "unconfirmed" ? "建立結果仍未確認，請稍後再確認進度，避免重複建立。" : "建立結果尚待確認，請按「確認建立進度」，不用重新新增。");
  }
  useEffect(() => {
    if (!admin || !createStorageKey) return;
    let operation;
    try { operation = JSON.parse(sessionStorage.getItem(createStorageKey) || "null"); } catch (_) { return; }
    if (!operation?.requestId || !operation.name || createBusyRef.current) return;
    setPendingCreate(operation);setProjectName(operation.name);setShowCreate(true);
    setCreateNotice("正在確認上一次的建立結果…");
    createBusyRef.current=true;setCreating(true);
    confirmCreate(operation).catch(() => setCreateNotice("尚未取得建立結果，請按「確認建立進度」。")).finally(() => {createBusyRef.current=false;setCreating(false);});
  }, [admin?.token, createStorageKey]);
  useEffect(() => {
    if (!admin) return;
    let active=true;
    (async()=>{
      setLoading(true);
      try {
        const list=(await api.adminProjects({token:admin.token,summaryOnly:true})).data;
        if(!active)return;
        setProjects(list);setLoading(false);
        for(let offset=0;offset<list.length&&active;offset+=4){
          const projectIds=list.slice(offset,offset+4).map(p=>p.project_id);
          const batch=(await api.adminProjects({token:admin.token,projectIds})).data;
          if(!active)return;
          const byId=new Map(batch.map(p=>[p.project_id,p]));
          setProjects(current=>current.map(p=>byId.get(p.project_id)||p));
        }
      }catch(x){if(active)setError(x);}
      finally{if(active)setLoading(false);}
    })();
    return ()=>{active=false;};
  },[admin?.token]);
  async function create(event) {
    event.preventDefault();
    const name = projectName.trim();
    if (!name || createBusyRef.current) return;
    createBusyRef.current=true;setCreating(true);setError(null);
    const operation = pendingCreate || {name,requestId:createRequestId()};
    rememberCreate(operation);
    setCreateNotice(pendingCreate ? "正在確認建立進度…" : "正在建立專案，請勿重複送出…");
    try {
      if (pendingCreate) { await confirmCreate(operation,true); return; }
      const r = await api.adminCreateProject({token:admin.token,requestId:operation.requestId,project:{name:operation.name}});
      if (!r.data?.project_id) throw new Error("建立結果尚待確認。");
      finishCreate(r.data.project_id);
    } catch (x) {
      if (["CREATE_FAILED","VALIDATION","FORBIDDEN","CREATE_CONFLICT"].includes(x.code)) {
        rememberCreate(null);setCreateNotice("");setError(x);
      } else {
        try { await confirmCreate(operation); }
        catch (_) { setCreateNotice("尚未取得建立結果，請按「確認建立進度」，不用重新新增。"); }
      }
    } finally { createBusyRef.current=false;setCreating(false); }
  }
  if (!admin) return null;
  return (
    <div className="shell">
      <Header admin={admin} />
      <main className="page">
        <section className="hero">
          <div>
            <div className="small">歡迎回來，{admin.admin.name}</div>
            <h1>你的問卷專案</h1>
            <p>建立、發布、追蹤與匯出都集中在這裡。</p>
          </div>
          {!showCreate && <button
            type="button"
            className="btn secondary"
            onClick={() => { setProjectName(""); setError(null); setShowCreate(true); }}
          >
            ＋ 新增專案
          </button>}
        </section>
        {showCreate && (
          <form className="card stack project-create-form" onSubmit={create} aria-label="新增專案">
            <h2>新增專案</h2>
            <div className="field">
              <label htmlFor="new-project-name">問卷名稱</label>
              <input id="new-project-name" className="input" autoFocus required value={projectName}
                onChange={(event) => setProjectName(event.target.value)}
                placeholder="請輸入問卷名稱" maxLength={120} disabled={creating || !!pendingCreate} />
            </div>
            {createNotice && <p className="muted" role="status">{createNotice}</p>}
            <div className="row project-create-actions">
              <button type="submit" className="btn primary" disabled={creating || !projectName.trim()}>
                {creating ? "處理中…" : pendingCreate ? "確認建立進度" : "建立專案"}
              </button>
              <button type="button" className="btn ghost" disabled={creating || !!pendingCreate}
                onClick={() => { setShowCreate(false); setProjectName(""); setError(null); setCreateNotice(""); }}>
                取消
              </button>
            </div>
          </form>
        )}
        <ErrorBox error={error} />
        {loading ? (
          <div className="alert">資料載入中，請稍候…</div>
        ) : (
          <div className="grid">
            {projects.map((p) => (
              <article className="card project-card" key={p.project_id}>
                <div className="row spread">
                  <span className="badge">{p.project_status}</span>
                  <span className="muted small">{p.project_id}</span>
                </div>
                <h2 className="title">{p.project_name}</h2>
                <div className="grid">
                  <div>
                    <span className="metric">{p.stats ? String(p.stats.rate||0)+"%" : "—"}</span>
                    <div className="muted small">填寫率</div>
                  </div>
                  <div>
                    <span className="metric">
                      {p.stats ? (p.stats.submitted||0)+" / "+(p.stats.total||0) : "—"}
                    </span>
                    <div className="muted small">已送出／全部使用者</div>
                  </div>
                </div>
                <div className="muted small">最後更新：{fmt(p.updated_at)}</div>
                <button
                  className="btn primary"
                  onClick={() => go("/admin/projects/" + p.project_id)}
                >
                  管理專案
                </button>
              </article>
            ))}
            {!projects.length && (
              <div className="card">
                <h2>尚無專案</h2>
                <p className="muted">
                  新增第一份問卷後，系統會自動顯示於此
                </p>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function ProjectEditor({ projectId }) {
  const admin = useAdmin(),
    [data, setData] = useState(null),
    [tab, setTab] = useState(TABS[0]),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false),
    [saveStates, setSaveStates] = useState({}),
    [pendingPath, setPendingPath] = useState("");
  const [loadedTabs,setLoadedTabs]=useState({});
  const [loadingTabs,setLoadingTabs]=useState({});
  const requestSequences=useRef({});
  const activeTabRef=useRef(tab);
  activeTabRef.current=tab;
  const loadingTab=loadingTabs[tab] ? tab : "";
  const editTabs=["專案設定","使用者設定","問卷設計"];
  const hasUnsavedChanges = Object.values(saveStates).some(Boolean);
  const reportSaveState = (key, pending) => setSaveStates((current) =>
    current[key] === pending ? current : { ...current, [key]: pending });
  useEffect(() => {
    const beforeUnload = (event) => {
      if (!hasUnsavedChanges) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const beforeNavigate = (event) => {
      if (!hasUnsavedChanges || event.detail.path === `/admin/projects/${projectId}`) return;
      event.preventDefault();
      setPendingPath(event.detail.path);
    };
    routeNavigationBlocker = (path) => {
      if (!hasUnsavedChanges || path === `/admin/projects/${projectId}`) return false;
      setPendingPath(path);
      return true;
    };
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("app:navigate-request", beforeNavigate);
    return () => {
      routeNavigationBlocker = null;
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("app:navigate-request", beforeNavigate);
    };
  }, [hasUnsavedChanges, projectId]);
  const load=useCallback(async(target="專案設定")=>{
    if(!admin)return;
    const seq=(requestSequences.current[target]||0)+1;
    requestSequences.current[target]=seq;
    setLoadingTabs(old=>({...old,[target]:true}));
    try{
      const payload=(await api.adminProject({token:admin.token,projectId,tab:target,pagedUsers:true})).data;
      if(seq!==requestSequences.current[target])return payload;
      const isActive=activeTabRef.current===target;
      setData(previous=>{
        // Hidden editors may finish a refresh after the user changes tab.
        // Never let that refresh replace another tab's schema, settings or linked options.
        if(!isActive && previous){
          if(target==="使用者設定")return {...previous,fields:payload.fields??previous.fields,users:payload.users??previous.users,userPage:payload.userPage??previous.userPage};
          return previous;
        }
        const next={...previous,...payload,project:{...previous?.project,...payload.project},settings:{...previous?.settings,...payload.settings}};
        if(target==="回答資料" && previous?.linkedOptions && !payload.linkedOptions)next.linkedOptions=previous.linkedOptions;
        return next;
      });
      if(isActive||target==="使用者設定")setLoadedTabs(old=>({...old,[target]:true}));
      if(isActive)setError(null);
      return payload;
    }catch(x){if(seq===requestSequences.current[target]&&activeTabRef.current===target)setError(x);throw x;}
    finally{if(seq===requestSequences.current[target])setLoadingTabs(old=>({...old,[target]:false}));}
  },[admin?.token,projectId]);
  useEffect(()=>{
    if(!editTabs.includes(tab)||!loadedTabs[tab])load(tab).catch(()=>{});
  },[tab,load]);
  if (!admin) return null;
  const ctx = {
    admin,
    projectId,
    data,
    setData,
    setError,
    reload: () => load(tab),
    busy: busy || Boolean(loadingTab),
    setBusy,
    reportSaveState,
  };
  return (
    <div className="shell">
      <Header admin={admin} />
      <main className="page">
        <div className="row spread">
          <div>
            <button className="btn ghost" onClick={() => go("/admin")}>
              ← 返回專案
            </button>
            <h1>{data?.project.project_name || "載入中…"}</h1>
          </div>
          {data && <span className="badge">{data.project.project_status}</span>}
        </div>
        <ErrorBox error={error} />
        {!data&&!error&&<div className="alert">資料載入中…</div>}
        {!data&&error&&<button className="btn secondary" onClick={()=>load(tab).catch(()=>{})}>重新載入</button>}
        {data && (
          <>
            <nav className="tabs">
              {TABS.map((t) => (
                <button
                  key={t}
                  className={"tab " + (tab === t ? "active" : "")}
                  onClick={() => setTab(t)}
                >
                  {t}
                </button>
              ))}
            </nav>
            <section className="card">
              {loadedTabs["專案設定"]&&<div hidden={tab!=="專案設定"}><Settings {...ctx}/></div>}
              {loadedTabs["使用者設定"]&&<div hidden={tab!=="使用者設定"}><Users {...ctx} reload={()=>load("使用者設定")}/></div>}
              {loadedTabs["問卷設計"]&&<div hidden={tab!=="問卷設計"}><Builder {...ctx}/></div>}
              {loadingTab===tab&&!loadedTabs[tab]&&<div className="alert">資料載入中…</div>}
              {!loadedTabs[tab]&&error&&loadingTab!==tab&&<button className="btn secondary" onClick={()=>load(tab).catch(()=>{})}>重新載入</button>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="填寫狀況"&&<Status {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="回答資料"&&<Responses {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="統計分析"&&<Stats {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="庫存管理"&&<InventoryAdmin {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="附件管理"&&<Attachments {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="分享設定"&&<Share {...ctx}/>}
              {loadedTabs[tab]&&loadingTab!==tab&&tab==="操作紀錄"&&<Logs {...ctx}/>}
            </section>
            {pendingPath && (
              <div className="save-guard-backdrop" role="presentation">
                <div className="save-guard" role="dialog" aria-modal="true" aria-labelledby="save-guard-title">
                  <h3 id="save-guard-title">{hasUnsavedChanges ? "資料尚未保存完" : "資料已儲存"}</h3>
                  <p>{hasUnsavedChanges ? "系統仍在背景儲存變更。建議等待完成後再離開，避免資料遺失。" : "所有變更都已保存，現在可以安心離開。"}</p>
                  <div className="row end">
                    <button className="btn ghost" onClick={() => setPendingPath("")}>留在此頁</button>
                    <button className={hasUnsavedChanges ? "btn danger" : "btn"} onClick={() => { const path = pendingPath; routeNavigationBlocker = null; setPendingPath(""); location.hash = path; }}>
                      {hasUnsavedChanges ? "仍要離開" : "離開此頁"}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function Settings({ admin, projectId, data, setData, reload, setError, reportSaveState }) {
  const p = data.project,
    s = data.settings,
    [form, setForm] = useState({
      name: p.project_name,
      status: p.project_status,
      startDate: p.start_date || "",
      endDate: p.end_date || "",
      description: s.description || "",
      completionMessage: s.completion_message || "",
      showProgress: s.show_progress !== false,
    });
  const [saveStatus, setSaveStatus] = useState(""),
    initialRef = useRef(form);
  useEffect(() => {
    reportSaveState("settings", JSON.stringify(initialRef.current) !== JSON.stringify(form));
  }, [form, saveStatus, reportSaveState]);
  useEffect(() => {
    if (JSON.stringify(initialRef.current) === JSON.stringify(form)) return;
    setSaveStatus("儲存中...");
    const t = setTimeout(async () => {
      try {
        await api.adminUpdateProject({
          token: admin.token,
          projectId,
          project: form,
        });
        initialRef.current = form;
        setData((prev) =>
          prev
            ? {
                ...prev,
                project: {
                  ...prev.project,
                  project_name: form.name,
                  project_status: form.status,
                  start_date: form.startDate,
                  end_date: form.endDate,
                },
                settings: {
                  ...prev.settings,
                  description: form.description,
                  completion_message: form.completionMessage,
                  show_progress: form.showProgress,
                },
              }
            : prev
        );
        setSaveStatus("已自動儲存");
      } catch (x) {
        setError(x);
        setSaveStatus("儲存失敗");
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [form, admin.token, projectId, setError, setData]);
  async function remove() {
    const text = prompt(
      `刪除後，此專案及其問卷資料將無法再從系統中查看。請輸入「${p.project_name}」確認：`,
    );
    if (text !== p.project_name) return;
    try {
      await api.adminDeleteProject({
        token: admin.token,
        projectId,
        confirmText: text,
      });
      go("/admin");
    } catch (x) {
      setError(x);
    }
  }
  async function clone() {
    const name = prompt(`請輸入複製專案的名稱：`, p.project_name + "（複製）");
    if (!name) return;
    try {
      const r = await api.adminCloneProject({
        token: admin.token,
        projectId,
        name,
      });
      go("/admin/projects/" + r.data.project_id);
    } catch (x) {
      setError(x);
    }
  }
  return (
    <div className="stack">
      <h2>專案設定</h2>
      <div className="grid">
        <Field label="問卷名稱">
          <input
            className="input"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="專案狀態">
          <select
            className="input"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
          >
            {["草稿", "開放填寫", "停止填寫", "已截止", "已封存"].map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
        <Field label="開放日期">
          <input
            type="datetime-local"
            className="input"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
          />
        </Field>
        <Field label="截止日期">
          <input
            type="datetime-local"
            className="input"
            value={form.endDate}
            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
          />
        </Field>
      </div>
      <Field label="問卷說明">
        <textarea
          className="input"
          value={form.description}
          onChange={(e) => setForm({ ...form, description: e.target.value })}
        />
      </Field>
      <Field label="送出後訊息">
        <textarea
          className="input"
          value={form.completionMessage}
          onChange={(e) =>
            setForm({ ...form, completionMessage: e.target.value })
          }
        />
      </Field>
      <label>
        <input
          type="checkbox"
          checked={form.showProgress}
          onChange={(e) => setForm({ ...form, showProgress: e.target.checked })}
        />{" "}
        顯示填寫進度
      </label>
      <div className="row spread">
        <div className="row">
          <button className="btn danger" onClick={remove}>
            刪除專案
          </button>
          <button className="btn secondary" onClick={clone}>
            複製專案
          </button>
        </div>
        <span className="muted">{saveStatus}</span>
      </div>
    </div>
  );
}
function Field({ label, children }) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
    </div>
  );
}

function Users({ admin, projectId, data, setData, reload, setError, reportSaveState }) {
  const p = data.project, s = data.settings;
  const [accessMode, setAccessMode] = useState(s.access_mode || 'specified');
  const [fields, setFields] = useState(
      data.fields.filter((f) => !["account", "password"].includes(f.field_key)),
    ),
    [labels, setLabels] = useState({
      account:
        data.fields.find((f) => f.field_key === "account")?.field_label ||
        "業務員代碼",
      password:
        data.fields.find((f) => f.field_key === "password")?.field_label ||
        "生日後四碼",
    }),
    [paste, setPaste] = useState("account\tpassword\t姓名\nA001\t0101\t王小明"),
    [mode, setMode] = useState("skip");
  const [saveStatus, setSaveStatus] = useState(""),
    initialRef = useRef({ fields, labels, accessMode }),
    [importing, setImporting] = useState(false);
  const [pagingUsers,setPagingUsers]=useState(false);
  const userPage=data.userPage||{page:1,pageSize:100,total:(data.users||[]).length,totalPages:1};
  const combinedSettings=data.capabilities?.combinedUserSettings===true;
  async function loadUsers(page,pageSize=userPage.pageSize){
    setPagingUsers(true);
    try{
      const r=await api.adminUsers({token:admin.token,projectId,page,pageSize});
      if(!Array.isArray(r.data?.rows))throw new Error("無法載入完整的使用者名單，請重新整理。");
      const {rows,...meta}=r.data;
      setData(current=>({...current,users:rows,userPage:meta}));
    }catch(x){setError(x);}finally{setPagingUsers(false);}
  }
  const preview = useMemo(() => parseUserPaste(paste, fields, labels), [paste, fields, labels]);
  useEffect(() => {
    reportSaveState("users", JSON.stringify(initialRef.current) !== JSON.stringify({ fields, labels, accessMode }));
  }, [fields, labels, accessMode, saveStatus, reportSaveState]);
  useEffect(() => {
    if (
      JSON.stringify(initialRef.current) === JSON.stringify({ fields, labels, accessMode })
    )
      return;
    setSaveStatus("儲存中...");
    const t = setTimeout(async () => {
      try {
        if(!combinedSettings)await api.adminUpdateProject({token:admin.token,projectId,project:{accessMode}});
        const saved=await api.adminSaveUserFields({token:admin.token,projectId,accountLabel:labels.account,passwordLabel:labels.password,fields,...(combinedSettings?{accessMode}:{})});
        initialRef.current = { fields, labels, accessMode };
        setData((prev) =>
          prev
            ? {
                ...prev,
                fields:saved.data||prev.fields,
                settings: {
                  ...prev.settings,
                  access_mode: accessMode,
                },
              }
            : prev
        );
        setSaveStatus("已自動儲存");
      } catch (x) {
        setError(x);
        setSaveStatus("儲存失敗");
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [fields, labels, accessMode, admin.token, projectId, setError, setData, combinedSettings]);
  async function importUsers() {
    if (importing) return;
    setImporting(true);
    try {
      await api.adminImportUsers({
        token: admin.token,
        projectId,
        users: preview.users,
        duplicateMode: mode,
      });
      const fresh=await reload();
      if(fresh?.fields&&JSON.stringify(initialRef.current)===JSON.stringify({fields,labels,accessMode})){
        const next=fresh.fields.filter(f=>!["account","password"].includes(f.field_key));
        initialRef.current={fields:next,labels,accessMode};setFields(next);
      }
      window.toast("匯入完成", "success");
    } catch (x) {
      setError(x);
    } finally {
      setImporting(false);
    }
  }
  const userRows = useMemo(() => {
    const accountHeader = labels.account || "帳號";
    const profileKeys = Array.from(
      new Set([...(data.fields||[]).map(f=>f.field_key).filter(k=>!["account","password","password_hash"].includes(k)),...(data.users||[]).flatMap(u=>Object.keys(u.profile||{}))])
    );
    return (data.users||[]).map((u) => {
      const row = { [accountHeader]: u.account };
      profileKeys.forEach((key) => {
        row[key] = u.profile?.[key] ?? "";
      });
      return row;
    });
  }, [data.users, data.fields, labels.account]);

  return (
    <div className="stack">
      <div className="row spread">
        <h2>問卷填寫權限</h2>
        <span className="muted">{saveStatus}</span>
      </div>
      <div className="row">
        <label>
          <input
            type="radio"
            name="accessMode"
            value="specified"
            checked={accessMode === "specified"}
            onChange={(e) => setAccessMode(e.target.value)}
          />{" "}
          指定使用者 (需登入)
        </label>
        <label style={{ marginLeft: "20px" }}>
          <input
            type="radio"
            name="accessMode"
            value="public"
            checked={accessMode === "public"}
            onChange={(e) => setAccessMode(e.target.value)}
          />{" "}
          開放所有人填寫 (免登入)
        </label>
      </div>
      <hr />
      
      {accessMode === "public" ? (
        <div className="alert info">
          此問卷已設為開放填寫，取得連結的任何人皆可直接填寫，無須設定帳號密碼。系統將為每位填寫者自動產生匿名識別碼。
        </div>
      ) : (
        <>
          <div className="row spread">
            <h2>使用者欄位</h2>
            <span className="muted">{saveStatus}</span>
          </div>
          <div className="grid">
            <Field label="帳號顯示名稱">
              <input
                className="input"
                value={labels.account}
                onChange={(e) => setLabels({ ...labels, account: e.target.value })}
              />
            </Field>
            <Field label="密碼顯示名稱">
              <input
                className="input"
                value={labels.password}
                onChange={(e) => setLabels({ ...labels, password: e.target.value })}
              />
            </Field>
          </div>
          <hr />
          <h2>Excel／TXT 批次貼上</h2>
          <div className="howto-note">
            <strong>第一次使用？照這 4 步就好</strong>
            <ol>
              <li>
                在 Excel 第一列輸入欄位名稱：<strong>最少只需 <code>account</code> 與 <code>password</code>（或中文「帳號」、「密碼」）兩欄即可匯入</strong>。若有需要，可在後方自由增加備註欄位（例如：<code>姓名</code>、<code>部門</code>、<code>組別</code>等）。
              </li>
              <li>
                從第二列開始，每一列放一位使用者；<code>account</code> 和 <code>password</code> 必須填寫，後方備註欄位為選填。
              </li>
              <li>選取所有資料後按 Ctrl+C（Mac 按 ⌘C）複製。</li>
              <li>點下方大輸入框，再按 Ctrl+V（Mac 按 ⌘V）貼上。確認筆數與重複處理模式後按「確認匯入」。</li>
            </ol>
            <div style={{ marginTop: "10px", fontSize: "0.85rem", color: "var(--muted)", lineHeight: 1.6 }}>
              <strong>💡 備註欄位如何顯示與應用？</strong>
              <ul style={{ margin: "4px 0 6px", paddingLeft: "20px" }}>
                <li><strong>名單列表顯示</strong>：匯入後會自動擴充並直接顯示在下方的「使用者名單」表格中，方便識別帳號對應的使用者資訊（如姓名、部門）。</li>
                <li><strong>統計分析維度</strong>：若有備註欄位，系統將自動以該欄位作為統計分析的群組篩選與填寫率統計。</li>
                <li><strong>名單匯出</strong>：下載使用者名單或未填寫名單時，所有備註欄位皆會一併完整匯出。</li>
              </ul>
              <span>小提醒：第一次操作建議先貼 1～2 筆測試。系統以 Excel 的欄格分欄、每一列視為一位使用者。</span>
            </div>
          </div>
          <textarea
            className="input"
            value={paste}
            onChange={(e) => setPaste(e.target.value)}
          />
          <div className="row">
            <select
              className="input"
              style={{ width: "auto" }}
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="skip">跳過重複</option>
              <option value="overwrite">覆蓋既有</option>
              <option value="updateNonBlank">僅更新非空白</option>
              <option value="cancel">遇重複則取消</option>
            </select>
            <span>{preview.users.length} 筆可匯入</span>
            <button
              className="btn primary"
              disabled={importing || !preview.users.length}
              onClick={importUsers}
            >
              {importing ? "處理中…" : "確認匯入"}
            </button>
          </div>
        </>
      )}
      <hr />
      <div className="row spread">
        <h3>使用者名單</h3>
        <ExportButtons
          admin={admin}
          projectId={projectId}
          buttons={[
            { kind: "users", label: "下載使用者名單" },
            { kind: "unsubmitted", label: "下載尚未填寫名單" },
          ]}
        />
      </div>
      <PageControls page={userPage} busy={pagingUsers} label="位使用者" onPage={loadUsers}/>
      <SimpleTable rows={userRows}/>
    </div>
  );
}
function Builder({ admin, projectId, data, setData, setError, reportSaveState }) {
  const [schema, setSchema] = useState(data.schema);
  const schemaRef = useRef(schema), pastRef = useRef([]), futureRef = useRef([]), coalesceRef = useRef({ key: "", time: 0 });
  const [historyState, setHistoryState] = useState({ undo: false, redo: false });
  const [saveStatus, setSaveStatus] = useState("");
  const [dragging, setDragging] = useState(null);
  const [notice, setNotice] = useState("");
  const [collapsedSections, setCollapsedSections] = useState({});
  const savedHashRef = useRef(JSON.stringify(schema));
  const savingRef = useRef(false), queuedSaveRef = useRef(null);
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const refreshHistory = () => setHistoryState({ undo: pastRef.current.length > 0, redo: futureRef.current.length > 0 });
  const commit = (updater, coalesceKey = "") => {
    const current = schemaRef.current, next = typeof updater === "function" ? updater(current) : updater;
    if (JSON.stringify(current) === JSON.stringify(next)) return;
    const now = Date.now(), sameTypingGroup = coalesceKey && coalesceRef.current.key === coalesceKey && now - coalesceRef.current.time < 800;
    if (!sameTypingGroup) pastRef.current.push(clone(current));
    if (pastRef.current.length > 100) pastRef.current.shift();
    coalesceRef.current = { key: coalesceKey, time: now };
    futureRef.current = [];
    schemaRef.current = next;
    setSchema(next);
    refreshHistory();
  };
  const undo = () => {
    const previous = pastRef.current.pop(); if (!previous) return;
    futureRef.current.push(clone(schemaRef.current)); schemaRef.current = previous; setSchema(previous); coalesceRef.current = { key: "", time: 0 }; refreshHistory(); setNotice("已復原上一個動作");
  };
  const redo = () => {
    const next = futureRef.current.pop(); if (!next) return;
    pastRef.current.push(clone(schemaRef.current)); schemaRef.current = next; setSchema(next); coalesceRef.current = { key: "", time: 0 }; refreshHistory(); setNotice("已重做下一個動作");
  };
  const newQuestion = (sectionId, type = "short", title = "新題目") => ({ id: "Q" + crypto.randomUUID().slice(0, 8), sectionId, type, title, description: "", required: false, options: [], validation: {}, config: {} });
  const addSection = () => commit((current) => ({ ...current, sections: [...current.sections, { id: "S" + crypto.randomUUID().slice(0, 6), title: "新區段", description: "", order: current.sections.length + 1 }] }));
  const addQuestion = (sectionId = schemaRef.current.sections[0]?.id, type = "short", title = "新題目") => commit((current) => ({ ...current, questions: [...current.questions, newQuestion(sectionId, type, title)] }));
  const moveQuestion = (questionId, sectionId, beforeId = null) => commit((current) => {
    const moving = current.questions.find((q) => q.id === questionId); if (!moving) return current;
    const groups = Object.fromEntries(current.sections.map((s) => [s.id, current.questions.filter((q) => q.sectionId === s.id && q.id !== questionId)]));
    const target = groups[sectionId] || (groups[sectionId] = []), index = beforeId ? target.findIndex((q) => q.id === beforeId) : -1;
    target.splice(index < 0 ? target.length : index, 0, { ...moving, sectionId });
    return { ...current, questions: current.sections.flatMap((s) => groups[s.id] || []) };
  });
  const moveSection = (sectionId, beforeId = null) => commit((current) => {
    const moving = current.sections.find((s) => s.id === sectionId); if (!moving || sectionId === beforeId) return current;
    const sections = current.sections.filter((s) => s.id !== sectionId), index = beforeId ? sections.findIndex((s) => s.id === beforeId) : -1;
    sections.splice(index < 0 ? sections.length : index, 0, moving);
    return { ...current, sections: sections.map((s, i) => ({ ...s, order: i + 1 })), questions: sections.flatMap((s) => current.questions.filter((q) => q.sectionId === s.id)) };
  });
  const persistQueued = async () => {
    if (savingRef.current) return; savingRef.current = true;
    while (queuedSaveRef.current) {
      const snapshot = queuedSaveRef.current; queuedSaveRef.current = null; setSaveStatus("儲存中...");
      try {
        const r = await api.adminSaveSchema({ token: admin.token, projectId, schema: snapshot });
        savedHashRef.current = JSON.stringify(snapshot);
        setData((current) => ({ ...current, schema: r.data }));
        setSaveStatus(queuedSaveRef.current ? "儲存中..." : "已自動儲存");
      } catch (x) { setError(x); setSaveStatus("儲存失敗"); queuedSaveRef.current = null; }
    }
    savingRef.current = false;
  };
  useEffect(() => {
    if (savedHashRef.current === JSON.stringify(schema)) return;
    setSaveStatus("等待儲存...");
    const t = setTimeout(() => { queuedSaveRef.current = clone(schema); persistQueued(); }, 900);
    return () => clearTimeout(t);
  }, [schema]);
  useEffect(() => {
    reportSaveState("builder", savedHashRef.current !== JSON.stringify(schema));
  }, [schema, saveStatus, reportSaveState]);
  useEffect(() => {
    const onKey = (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      if (event.key.toLowerCase() === "z") { event.preventDefault(); if (event.shiftKey) redo(); else undo(); }
      else if (event.key.toLowerCase() === "y") { event.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { if (!notice) return; const t = setTimeout(() => setNotice(""), 3500); return () => clearTimeout(t); }, [notice]);
  return (
    <div className="stack">
      <div className="row spread builder-toolbar">
        <h2>問卷設計器</h2>
        <div className="row">
          <span className="muted">{saveStatus}</span>
          <button className="btn secondary" disabled={!historyState.undo} onClick={undo} title="上一步（Ctrl/⌘ + Z）">↶ 上一步</button>
          <button className="btn secondary" disabled={!historyState.redo} onClick={redo} title="下一步（Ctrl + Y／⌘ + Shift + Z）">↷ 下一步</button>
          <button className="btn secondary" onClick={addSection}>
            ＋ 區段
          </button>
        </div>
      </div>
      {notice && <div className="alert success row spread"><span>{notice}</span><button className="btn ghost" onClick={undo}>復原</button></div>}
      {schema.sections.map((s, i) => (
        <section className={`builder-section stack ${dragging?.id === s.id ? "dragging" : ""}`} key={s.id}
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); if (dragging?.type === "section") moveSection(dragging.id, s.id); else if (dragging?.type === "question") moveQuestion(dragging.id, s.id); setDragging(null); }}>
          <div className="row section-heading">
            <button className="drag-grip" draggable onDragStart={(e) => { e.stopPropagation(); setDragging({ type: "section", id: s.id }); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragging(null)} aria-label={`拖曳區段 ${i + 1}`} title="拖曳移動整個區段">⠿</button>
            <strong>區段 {i + 1}</strong>
            <input
              className="input"
              style={{ flex: 1 }}
              value={s.title}
              onChange={(e) => commit((current) => ({ ...current, sections: current.sections.map((x) => x.id === s.id ? { ...x, title: e.target.value } : x) }), `section:${s.id}:title`)}
            />
            <div className="row" style={{ gap: 5 }}>
              <button className="btn ghost" disabled={i === 0} onClick={() => moveSection(s.id, schema.sections[i - 1].id)}>↑ 上移</button>
              <button className="btn ghost" disabled={i === schema.sections.length - 1} onClick={() => moveSection(s.id, schema.sections[i + 2] ? schema.sections[i + 2].id : null)}>↓ 下移</button>
              <button className="btn ghost" onClick={() => setCollapsedSections(c => ({...c, [s.id]: !c[s.id]}))}>
                {collapsedSections[s.id] ? "展開所有題目" : "收縮所有題目"}
              </button>
            </div>
            {schema.sections.length > 1 && (
              <button className="btn danger" onClick={() => {
                const count = schemaRef.current.questions.filter((q) => q.sectionId === s.id).length;
                if (!confirm(`確定刪除「${s.title}」？${count ? `\n其中 ${count} 個項目會移到前一個可用區段，刪除後可按「上一步」復原。` : ""}`)) return;
                commit((current) => { const sections = current.sections.filter((x) => x.id !== s.id), target = sections[Math.max(0, i - 1)].id; return { ...current, sections: sections.map((x, index) => ({ ...x, order: index + 1 })), questions: current.questions.map((q) => q.sectionId === s.id ? { ...q, sectionId: target } : q) }; });
                setNotice(`已刪除「${s.title}」${count ? `，並移動 ${count} 個項目` : ""}`);
              }}>
                刪除區段
              </button>
            )}
          </div>
          <div className="section-items stack" style={{ display: collapsedSections[s.id] ? "none" : "grid" }}>
            {schema.questions.filter((q) => q.sectionId === s.id).map((q, localIndex, sectionQuestions) => (
              <div key={q.id} className={`question-drop ${dragging?.id === q.id ? "dragging" : ""}`} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); if (dragging?.type === "question") moveQuestion(dragging.id, s.id, q.id); setDragging(null); }}>
                <QuestionEditor q={q} sections={schema.sections} questions={schema.questions} questionNumber={`${i + 1}-${localIndex + 1}`} ctx={{ admin, projectId, data, setError, getSchema: () => clone(schemaRef.current) }}
                  dragHandle={<button className="drag-grip" draggable onDragStart={(e) => { setDragging({ type: "question", id: q.id }); e.dataTransfer.effectAllowed = "move"; }} onDragEnd={() => setDragging(null)} aria-label={`拖曳題目 ${q.title}`} title="拖曳排序或移到其他區段">⠿</button>}
                  onChange={(v, key = "") => commit((current) => ({ ...current, questions: current.questions.map((x) => x.id === q.id ? v : x) }), key ? `question:${q.id}:${key}` : "")}
                  onMoveTo={(sectionId, beforeId) => moveQuestion(q.id, sectionId, beforeId)}
                  onMove={(d) => { const target = sectionQuestions[localIndex + d]; if (target) moveQuestion(q.id, s.id, d < 0 ? target.id : sectionQuestions[localIndex + d + 1]?.id || null); }}
                  onCopy={() => commit((current) => { const index = current.questions.findIndex((x) => x.id === q.id), questions = [...current.questions]; questions.splice(index + 1, 0, { ...clone(q), id: "Q" + crypto.randomUUID().slice(0, 8), title: q.title + "（複製）" }); return { ...current, questions }; })}
                  onDelete={() => { commit((current) => ({ ...current, questions: current.questions.filter((x) => x.id !== q.id) })); setNotice(`已刪除「${q.title}」`); }} />
              </div>
            ))}
            {!schema.questions.some((q) => q.sectionId === s.id) && <div className="empty-section">將題目拖曳到這裡，或使用下方按鈕新增</div>}
          </div>
          {!collapsedSections[s.id] && (
            <div className="row section-actions">
              <button className="btn secondary" onClick={() => addQuestion(s.id)}>＋ 題目</button>
              <button className="btn ghost" onClick={() => addQuestion(s.id, "heading", "新標題")}>＋ 標題與說明</button>
              <button className="btn ghost" onClick={() => addQuestion(s.id, "image_note", "新圖片說明")}>＋ 圖片說明</button>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}
function QuestionEditor({
  q,
  sections,
  questions,
  questionNumber,
  onChange,
  onMoveTo,
  onMove,
  onCopy,
  onDelete,
  ctx,
  dragHandle,
}) {
  const [showLinked, setShowLinked] = useState(false);
  const [uploadState, setUploadState] = useState("");
  const uploadQuestionImage = async (file) => {
    if (!file) return "";
    setUploadState(`正在上傳「${file.name}」，請勿關閉頁面…`);
    try {
      const base64 = await new Promise((resolve, reject) => { const reader=new FileReader(); reader.onerror=reject; reader.onload=() => resolve(String(reader.result).split(",")[1]); reader.readAsDataURL(file); });
      const r = await api.adminQuestionImageUpload({token:ctx.admin.token,projectId:ctx.projectId,questionId:q.id,mimeType:file.type,base64});
      setUploadState("圖片上傳完成");
      return r.data.url;
    } catch (error) {
      setUploadState("上傳失敗，請重試");
      throw error;
    }
  };
  const optionType = [
    "single",
    "checkbox",
    "dropdown",
    "scale",
    "radio_grid",
    "checkbox_grid",
    ...ADVANCED_OPTION_TYPES.filter((type) => type !== "cascading"),
  ].includes(q.type);
  const isGrid = ["radio_grid", "checkbox_grid"].includes(q.type);
  const jumpable = ["single", "dropdown"].includes(q.type);
  return (
    <div className="question stack">
      <div className="row">
        {dragHandle}
        <strong className="question-number" aria-label={`題號 ${questionNumber}`}>{questionNumber}</strong>
        <input
          className="input"
          style={{ flex: 2 }}
          value={q.title}
          onChange={(e) => onChange({ ...q, title: e.target.value }, "title")}
        />
        {["heading", "image_note"].includes(q.type) ? (
          <div style={{ flex: 1, padding: "0 10px", color: "#666" }}>
            {q.type === "heading" ? "標題與說明" : "圖片說明"}
          </div>
        ) : (
          <select
            className="input"
            style={{ flex: 1 }}
            value={q.type}
            onChange={(e) => onChange({ ...q, type: e.target.value })}
          >
            {TYPE_GROUPS.map((group) => (
              <optgroup label={`── ${group.label} ──`} key={group.label}>
                {group.types.map((k) => (
                  <option value={k} key={k}>
                    {TYPES[k]}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        )}
      </div>
      <textarea
        className="input"
        placeholder="題目說明"
        value={q.description || ""}
        onChange={(e) => onChange({ ...q, description: e.target.value }, "description")}
      />
      {["short", "linked_short"].includes(q.type) && (
        <select
          className="input"
          style={{ width: "auto" }}
          value={q.validation?.format || ""}
          onChange={(e) =>
            onChange({
              ...q,
              validation: { ...q.validation, format: e.target.value },
            })
          }
        >
          <option value="">無格式限制</option>
          <option value="number">數字格式</option>
          <option value="email">Email 格式</option>
          <option value="phone">電話格式</option>
        </select>
      )}
      {optionType && !isGrid && (
        <div className="stack">
          {(q.options || []).map((o, i) => (
            <div className="row" key={i}>
              <input
                className="input"
                style={{ flex: 1 }}
                value={o.label || o.value}
                onChange={(e) =>
                  onChange({
                    ...q,
                    options: q.options.map((x, j) =>
                      j === i
                        ? { ...x, value: e.target.value, label: e.target.value }
                        : x,
                    ),
                  })
                }
              />
              <AdvancedOptionFields q={q} index={i} onChange={onChange} uploadImage={uploadQuestionImage} />
              {jumpable && (
                <select
                  className="input"
                  style={{ flex: 1 }}
                  value={o.nextSectionId || ""}
                  onChange={(e) =>
                    onChange({
                      ...q,
                      options: q.options.map((x, j) =>
                        j === i ? { ...x, nextSectionId: e.target.value } : x,
                      ),
                    })
                  }
                >
                  <option value="">繼續下一個區段</option>
                  {sections.map((s) => (
                    <option key={s.id} value={s.id}>
                      前往：{s.title}
                    </option>
                  ))}
                  <option value="SUBMIT">送出表單</option>
                </select>
              )}
              <button
                className="btn ghost danger"
                style={{ width: "auto" }}
                onClick={() =>
                  onChange({
                    ...q,
                    options: q.options.filter((_, j) => j !== i),
                  })
                }
              >
                ✖
              </button>
            </div>
          ))}
          <button
            className="btn secondary"
            style={{ alignSelf: "flex-start" }}
            onClick={() =>
              onChange({
                ...q,
                options: [
                  ...(q.options || []),
                  { value: "新選項", label: "新選項" },
                ],
              })
            }
          >
            ＋ 新增選項
          </button>
        </div>
      )}
      <AdvancedEditor q={q} onChange={onChange} uploadImage={uploadQuestionImage} />
      {uploadState && <div className={uploadState.includes("失敗") ? "alert error" : "alert"} role="status">{uploadState}</div>}
      {["linked_multi", "linked_short"].includes(q.type) && (
        <div className="stack">
          <button
            className="btn secondary"
            style={{ alignSelf: "flex-start" }}
            onClick={() => setShowLinked(!showLinked)}
          >
            {showLinked ? "隱藏連結型選項" : "編輯連結型選項"}
          </button>
          {showLinked && <LinkedEditor {...ctx} questionId={q.id} />}
        </div>
      )}
      {q.type === "linked_matrix" && <LinkedMatrixEditor {...ctx} q={q} onChange={onChange} />}
      {isGrid && (
        <div className="row">
          <textarea
            className="input"
            placeholder="列選項（每行一個）"
            style={{ flex: 1 }}
            value={(q.options || [])
              .map((o) => o.label || o.value || "")
              .join("\n")}
            onChange={(e) =>
              onChange({
                ...q,
                options: e.target.value
                  .split("\n")
                  .filter(Boolean)
                  .map((v) => ({ value: v, label: v })),
              })
            }
          />
          <textarea
            className="input"
            placeholder="欄選項（每行一個）"
            style={{ flex: 1 }}
            value={(q.config?.cols || []).join("\n")}
            onChange={(e) =>
              onChange({
                ...q,
                config: {
                  ...q.config,
                  cols: e.target.value.split("\n").filter(Boolean),
                },
              })
            }
          />
        </div>
      )}
      <div className="row spread">
        {!["heading", "image_note"].includes(q.type) ? (
          <label>
            <input
              type="checkbox"
              checked={q.required}
              onChange={(e) => onChange({ ...q, required: e.target.checked })}
            />{" "}
            必填
          </label>
        ) : (
          <div />
        )}
        <div className="row question-actions">
          <label className="move-position">
            <span>移動位置</span>
            <select className="input" value="" onChange={(e) => {
              const [sectionId, beforeId = ""] = e.target.value.split("|");
              if (sectionId) onMoveTo(sectionId, beforeId || null);
            }}>
              <option value="">目前：{questionNumber}</option>
              {sections.flatMap((section, sectionIndex) => {
                const items = questions.filter((item) => item.sectionId === section.id && item.id !== q.id);
                return [
                  ...items.map((item, index) => (
                    <option key={`${section.id}|${item.id}`} value={`${section.id}|${item.id}`}>
                      移到 {sectionIndex + 1}-{index + 1} 前面
                    </option>
                  )),
                  <option key={`${section.id}|end`} value={`${section.id}|`}>
                    移到區段 {sectionIndex + 1} 最後
                  </option>,
                ];
              })}
            </select>
          </label>
          <button className="btn ghost" onClick={() => onMove(-1)}>
            ↑
          </button>
          <button className="btn ghost" onClick={() => onMove(1)}>
            ↓
          </button>
          <button className="btn secondary" onClick={onCopy}>
            複製
          </button>
          <button className="btn danger" onClick={onDelete}>
            刪除
          </button>
        </div>
      </div>
    </div>
  );
}

function LinkedEditor({ admin, projectId, data, setError, questionId }) {
  const currentOptions = data.linkedOptions.filter(
    (x) => x.question_id === questionId,
  );
  const otherOptions = data.linkedOptions.filter(
    (x) => x.question_id !== questionId,
  );
  const [text, setText] = useState(
    currentOptions
      .map((x) => [x.account, x.option_value, x.option_label].join("\t"))
      .join("\n"),
  );
  const [saveStatus, setSaveStatus] = useState("");
  const initialRef = useRef(text);
  useEffect(() => {
    if (initialRef.current === text) return;
    setSaveStatus("儲存中...");
    const t = setTimeout(async () => {
      const newOptions = text
        .split(/\r?\n/)
        .filter(Boolean)
        .map((r, i) => {
          const [a, v, l] = r.split("\t");
          return {
            questionId,
            account: a,
            value: v,
            label: l || v,
            order: i + 1,
          };
        });
      const otherFormatted = otherOptions.map((x) => ({
        questionId: x.question_id,
        account: x.account,
        value: x.option_value,
        label: x.option_label,
        order: x.option_order,
        active: String(x.active) !== "false",
      }));
      const allOptions = [...otherFormatted, ...newOptions];
      try {
        const scoped=data.capabilities?.scopedLinkedOptions===true;
        const saved=await api.adminSaveLinkedOptions({token:admin.token,projectId,...(scoped?{questionId,options:newOptions}:{options:allOptions})});
        initialRef.current = text;
        setSaveStatus("已自動儲存");
        data.linkedOptions = scoped ? [...data.linkedOptions.filter(x=>x.question_id!==questionId),...saved.data] : allOptions.map((x) => ({
          question_id: x.questionId,
          account: x.account,
          option_value: x.value,
          option_label: x.label,
          option_order: x.order,
          active: x.active,
        }));
      } catch (x) {
        setError(x);
        setSaveStatus("儲存失敗");
      }
    }, 1000);
    return () => clearTimeout(t);
  }, [text, admin.token, projectId, questionId, setError]);
  return (
    <div
      className="stack"
      style={{ background: "#f9f9f9", padding: 10, borderRadius: 4 }}
    >
      <div className="row spread">
        <strong>連結型選項內容</strong>
        <span className="muted small">{saveStatus}</span>
      </div>
      <p className="muted small">每列格式：account [TAB] value [TAB] label</p>
      <textarea
        className="input"
        style={{ minHeight: 150 }}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
    </div>
  );
}

function LinkedMatrixEditor({ admin, projectId, data, setError, getSchema, q, onChange }) {
  const current = data.linkedOptions.filter((x) => x.question_id === q.id);
  const others = data.linkedOptions.filter((x) => x.question_id !== q.id);
  const [assignments, setAssignments] = useState(() => current.map((x) => [x.account, x.option_label].join("\t")).join("\n"));
  const [status, setStatus] = useState("");
  const initial = useRef(assignments);
  useEffect(() => {
    if (initial.current === assignments) return;
    setStatus("儲存中...");
    const timer = setTimeout(async () => {
      try {
        const seen = new Set();
        const records = assignments.split(/\r?\n/).map((line) => line.split("\t").map((v) => v.trim())).filter((parts) => parts.some(Boolean)).map(([account, label], index) => {
          if (!account || !label) throw new Error(`第 ${index + 1} 列必須包含使用者 ID 與項目名稱`);
          const key = `${account}\u0000${label}`;
          if (seen.has(key)) throw new Error(`第 ${index + 1} 列的使用者與項目重複`);
          seen.add(key);
          const old = current.find((x) => x.account === account && x.option_label === label) || current[index];
          return { questionId: q.id, account, value: old?.option_value || `LM_${crypto.randomUUID().slice(0, 12)}`, label, order: index + 1 };
        });
        const latestSchema = getSchema ? getSchema() : null;
        const linkedTypes = new Set(["linked_multi", "linked_short", "linked_matrix"]);
        const validLinkedQuestionIds = latestSchema
          ? new Set(latestSchema.questions.filter((question) => linkedTypes.has(question.type)).map((question) => question.id))
          : null;
        const validOthers = validLinkedQuestionIds
          ? others.filter((option) => validLinkedQuestionIds.has(option.question_id))
          : others;
        const all = [...validOthers.map((x) => ({ questionId:x.question_id, account:x.account, value:x.option_value, label:x.option_label, order:x.option_order, active:String(x.active)!=="false" })), ...records];
        // A newly-created matrix may not exist in Sheets yet. Persist the complete
        // matrix definition first so its assignments cannot race the schema autosave.
        if(latestSchema&&!data.schema?.questions?.some(question=>question.id===q.id&&question.type==="linked_matrix"))await api.adminSaveSchema({token:admin.token,projectId,schema:latestSchema});
        const scoped=data.capabilities?.scopedLinkedOptions===true;
        const saved=await api.adminSaveLinkedOptions({token:admin.token,projectId,...(scoped?{questionId:q.id,options:records}:{options:all})});
        data.linkedOptions=scoped?[...data.linkedOptions.filter(x=>x.question_id!==q.id),...saved.data]:all.map(x=>({question_id:x.questionId,account:x.account,option_value:x.value,option_label:x.label,option_order:x.order,active:x.active}));
        initial.current = assignments;
        setStatus("已自動儲存");
      } catch (error) {
        setError(error);
        setStatus(`儲存失敗：${error?.message || "請稍後重試"}`);
      }
    }, 1000);
    return () => clearTimeout(timer);
  }, [assignments]);
  const prompts = q.config?.prompts || [];
  const [expanded, setExpanded] = useState(() => new Set(prompts.slice(0, 1).map((p) => p.id)));
  const setPrompts = (next) => onChange({...q, config:{...q.config, prompts:next}});
  const updatePrompt = (id, changes) => setPrompts(prompts.map((p) => p.id === id ? {...p, ...changes} : p));
  const addPrompt = () => {
    const id = `P_${crypto.randomUUID().slice(0, 8)}`;
    setPrompts([...prompts, {id, label:`新問項 ${prompts.length+1}`, type:"short", required:true, options:[], config:{}}]);
    setExpanded((old) => new Set([...old, id]));
  };
  const movePrompt = (index, offset) => {
    const target=index+offset; if(target<0||target>=prompts.length)return;
    const next=[...prompts]; [next[index],next[target]]=[next[target],next[index]]; setPrompts(next);
  };
  const typeLabel = {short:"簡答",single:"單選",checkbox:"複選"};
  return <div className="linked-matrix-editor stack">
    <div className="row spread"><strong>連結型矩陣設定</strong><span className="muted small">{status}</span></div>
    <fieldset className="matrix-display-style">
      <legend>填答顯示樣式</legend>
      <div className="matrix-display-options">
        <label className={q.config?.displayStyle !== "matrix" ? "selected" : ""}>
          <input type="radio" name={`matrix-display-${q.id}`} value="list" checked={q.config?.displayStyle !== "matrix"} onChange={()=>onChange({...q,config:{...q.config,displayStyle:"list"}})}/>
          <span><strong>條列</strong><small>依項目分成卡片，手機填寫較方便（預設）</small></span>
        </label>
        <label className={q.config?.displayStyle === "matrix" ? "selected" : ""}>
          <input type="radio" name={`matrix-display-${q.id}`} value="matrix" checked={q.config?.displayStyle === "matrix"} onChange={()=>onChange({...q,config:{...q.config,displayStyle:"matrix"}})}/>
          <span><strong>矩陣</strong><small>項目為列、固定問項為欄，適合寬螢幕</small></span>
        </label>
      </div>
    </fieldset>
    <div className="linked-matrix-editor-grid">
      <div className="field"><label>使用者與顯示項目（Excel 兩欄）</label><p className="muted small">每列：使用者 ID [TAB] 項目名稱；使用者 ID 只用於配對，不會顯示在問卷。</p><textarea className="input" style={{minHeight:180}} placeholder={'A001\t台北據點\nA001\t桃園據點\nA002\t台中據點'} value={assignments} onChange={(e) => setAssignments(e.target.value)} /></div>
      <div className="field matrix-prompt-editor">
        <div className="row spread"><div><label>固定問項</label><p className="muted small">每個問項會依序往右顯示為矩陣欄位。</p></div><button type="button" className="btn secondary" onClick={addPrompt}>＋ 新增問項</button></div>
        {!prompts.length && <div className="matrix-prompt-empty">尚未建立固定問項，請按「新增問項」。</div>}
        {prompts.map((prompt,index) => {
          const open=expanded.has(prompt.id), type=prompt.type||"short", options=prompt.options||[];
          return <div className="matrix-prompt-card" key={prompt.id}>
            <button type="button" className="matrix-prompt-summary" onClick={()=>setExpanded((old)=>{const next=new Set(old);if(next.has(prompt.id))next.delete(prompt.id);else next.add(prompt.id);return next;})}>
              <span className="matrix-prompt-number">{index+1}</span><span>{prompt.label||"未命名問項"}</span><span className={`matrix-type-badge ${type}`}>{typeLabel[type]}</span><span>{open?"⌃":"⌄"}</span>
            </button>
            {open && <div className="matrix-prompt-body stack">
              <div className="field"><label>問項名稱</label><input className="input" value={prompt.label||""} placeholder="例如：是否具有經營價值？" onChange={(e)=>updatePrompt(prompt.id,{label:e.target.value})}/></div>
              <div className="row matrix-prompt-settings">
                <div className="field"><label>回答類型</label><select className="input" value={type} onChange={(e)=>{const nextType=e.target.value;updatePrompt(prompt.id,{type:nextType,options:nextType==="short"?[]:(options.length?options:[{value:`PO_${crypto.randomUUID().slice(0,8)}`,label:"選項 1"},{value:`PO_${crypto.randomUUID().slice(0,8)}`,label:"選項 2"}])});}}><option value="short">簡答</option><option value="single">單選</option><option value="checkbox">複選</option></select></div>
                <label className="check matrix-required"><input type="checkbox" checked={prompt.required!==false} onChange={(e)=>updatePrompt(prompt.id,{required:e.target.checked})}/> 此欄必填</label>
              </div>
              {type!=="short" && <div className="stack matrix-option-editor"><label>選項</label>{options.map((option,optionIndex)=><div className="row" key={option.value}><span className="matrix-option-number">{optionIndex+1}</span><input className="input" value={option.label||""} placeholder={`選項 ${optionIndex+1}`} onChange={(e)=>updatePrompt(prompt.id,{options:options.map((x,i)=>i===optionIndex?{...x,label:e.target.value}:x)})}/><button type="button" className="btn danger small" disabled={options.length<=1} onClick={()=>updatePrompt(prompt.id,{options:options.filter((_,i)=>i!==optionIndex)})}>刪除</button></div>)}<button type="button" className="btn secondary" onClick={()=>updatePrompt(prompt.id,{options:[...options,{value:`PO_${crypto.randomUUID().slice(0,8)}`,label:`選項 ${options.length+1}`}]})}>＋ 新增選項</button></div>}
              {type==="short" && <div className="field"><label>提示文字（選填）</label><input className="input" value={prompt.config?.placeholder||""} placeholder="例如：請輸入原因" onChange={(e)=>updatePrompt(prompt.id,{config:{...prompt.config,placeholder:e.target.value}})}/></div>}
              <div className="row spread matrix-prompt-actions"><div className="row"><button type="button" className="btn secondary small" disabled={index===0} onClick={()=>movePrompt(index,-1)}>上移</button><button type="button" className="btn secondary small" disabled={index===prompts.length-1} onClick={()=>movePrompt(index,1)}>下移</button></div><div className="row"><button type="button" className="btn secondary small" onClick={()=>{const copy={...prompt,id:`P_${crypto.randomUUID().slice(0,8)}`,label:`${prompt.label||"未命名問項"}（複製）`,options:options.map((o)=>({...o,value:`PO_${crypto.randomUUID().slice(0,8)}`}))};setPrompts([...prompts.slice(0,index+1),copy,...prompts.slice(index+1)]);setExpanded((old)=>new Set([...old,copy.id]));}}>複製</button><button type="button" className="btn danger small" onClick={()=>setPrompts(prompts.filter((p)=>p.id!==prompt.id))}>刪除問項</button></div></div>
            </div>}
          </div>;
        })}
      </div>
    </div>
  </div>;
}
function Status({ admin, projectId, data }) {
  return (
    <div className="stack">
      <div className="row spread">
        <h2>填寫狀況</h2>
        <ExportButtons
          admin={admin}
          projectId={projectId}
          buttons={[{ kind: "status", label: "下載填寫狀態 CSV" }]}
        />
      </div>
      <div className="grid">
        <Metric label="全部使用者" value={data.project.stats.total} />
        <Metric label="已暫存" value={data.project.stats.draft} />
        <Metric label="已送出" value={data.project.stats.submitted} />
        <Metric label="填寫率" value={(data.project.stats.rate || 0) + "%"} />
      </div>
    </div>
  );
}
function Metric({ label, value }) {
  return (
    <div className="card">
      <div className="metric">{value}</div>
      <div className="muted">{label}</div>
    </div>
  );
}
function PageControls({page,busy,label="筆資料",onPage}){
  return <div className="row spread"><span className="muted small">共 {page.total||0} {label} · 第 {page.page||1} / {page.totalPages||1} 頁</span><div className="row">
    <select className="input" style={{width:"auto"}} aria-label="每頁筆數" value={page.pageSize||100} disabled={busy} onChange={e=>onPage(1,Number(e.target.value))}>{[25,50,100,200].map(n=><option key={n} value={n}>{n} 筆／頁</option>)}</select>
    <button className="btn secondary small" disabled={busy||(page.page||1)<=1} onClick={()=>onPage(page.page-1,page.pageSize)}>上一頁</button>
    <button className="btn secondary small" disabled={busy||(page.page||1)>=(page.totalPages||1)} onClick={()=>onPage(page.page+1,page.pageSize)}>下一頁</button>
  </div></div>;
}
function Responses({admin,projectId,data}){
  const [result,setResult]=useState({answers:[],statuses:[],linkedOptions:[],page:1,pageSize:50,total:0,totalPages:1});
  const [error,setError]=useState(null),[editing,setEditing]=useState(null),[loading,setLoading]=useState(true),[opening,setOpening]=useState(false);
  const serial=useRef(0);
  async function load(page=result.page,pageSize=result.pageSize){
    const seq=++serial.current;setLoading(true);setError(null);
    try{
      const r=await api.adminResponses({token:admin.token,projectId,page,pageSize});
      if(seq!==serial.current)return;
      if(!Array.isArray(r.data?.answers)||!Number.isFinite(r.data.total))throw new Error("無法載入完整的回答資料，請重新整理。");
      setResult(r.data);
    }catch(x){if(seq===serial.current)setError(x);}finally{if(seq===serial.current)setLoading(false);}
  }
  useEffect(()=>{load(1,50);return()=>{serial.current++;};},[projectId]);
  async function openAccount(account){
    if(opening)return;setOpening(true);setError(null);
    try{
      const r=await api.adminResponses({token:admin.token,projectId,account});
      if(!Array.isArray(r.data?.answers))throw new Error("使用者回答回應不完整");
      const answers={};
      r.data.answers.filter(x=>String(x.account)===String(account)).forEach(x=>{try{answers[x.question_id]=JSON.parse(x.answer_value);}catch{answers[x.question_id]=x.answer_value;}});
      setEditing({account,answers,status:r.data.statuses?.find(x=>String(x.account)===String(account))||{account,status:"未填寫"},linkedOptions:r.data.linkedOptions||[]});
    }catch(x){setError(x);}finally{setOpening(false);}
  }
  if(editing)return <AdminSurveyForm admin={admin} projectId={projectId} data={{...data,linkedOptions:editing.linkedOptions}} account={editing.account} initialAnswers={editing.answers} initialStatus={editing.status} onBack={()=>{setEditing(null);load();}}/>;
  const questionById=new Map(data.schema.questions.map(q=>[q.id,q]));
  const displayRows=result.answers.map(r=>{
    const q=questionById.get(r.question_id)||{title:r.question_id,type:"未知"};
    return {帳號:r.account,問題:q.title,題型:TYPES[q.type]||q.type,回答內容:decodeAnswer(q,r.answer_value,(result.linkedOptions||[]).filter(x=>String(x.account)===String(r.account))),狀態:r.status,建立時間:fmt(r.created_at),最後更新:fmt(r.updated_at),送出時間:r.submitted_at?fmt(r.submitted_at):"",更新者:r.updated_by};
  });
  return <div className="stack"><div className="row spread"><h2>回答資料</h2><SurveyExportButton admin={admin} projectId={projectId}/></div><ErrorBox error={error}/><PageControls page={result} busy={loading||opening} label="筆回答" onPage={load}/>{loading?<div className="alert">資料載入中，請稍候…</div>:<SimpleTable rows={displayRows} renderAction={r=><button className="btn secondary small" disabled={opening} onClick={()=>openAccount(r["帳號"])}>{opening?"讀取中…":"編輯"}</button>}/>}</div>;
}
function Stats({ admin, projectId, data }) {
  const [dimensions, setDimensions] = useState([]),
    [stats, setStats] = useState({ summary: data.project.stats, groups: [] }),
    [advanced, setAdvanced] = useState({ heatmaps: [], maxdiff: [] }),
    [advancedError, setAdvancedError] = useState(null),
    [loading, setLoading] = useState(false);
  const profileKeys = Array.from(
    new Set(data.statProfileKeys || data.users?.flatMap((u) => Object.keys(u.profile || {})) || [])
  );
  const knownKeys = new Set(data.fields.map((f) => f.field_key));
  const allowed = [
    ...data.fields.filter(
      (f) =>
        f.field_key === "account" ||
        (String(f.statistical_dimension) === "true" &&
          f.field_key !== "password"),
    ),
    ...profileKeys
      .filter((k) => !knownKeys.has(k) && k !== "account" && k !== "password")
      .map((k) => ({ field_key: k, field_label: k })),
  ];
  const dimensionLabels = Object.fromEntries(
    allowed.map((field) => [field.field_key, field.field_label || field.field_key]),
  );
  async function load(next = dimensions) {
    setDimensions(next);
    setLoading(true);
    try {
      setStats(
        (
          await api.adminStats({
            token: admin.token,
            projectId,
            dimensions: next,
          })
        ).data,
      );
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    setAdvancedError(null);
    api.adminAdvancedAnalytics({ token: admin.token, projectId })
      .then((r) => setAdvanced(r.data))
      .catch((error) => setAdvancedError(error));
  }, [projectId]);
  return (
    <div className="stack">
      <div className="row spread">
        <h2>統計分析</h2>
        <ExportButtons
          admin={admin}
          projectId={projectId}
          buttons={[{ kind: "stats", label: "下載統計結果", dims: dimensions }]}
        />
      </div>
      <div className="row">
        {allowed.map((f) => (
          <label key={f.field_key}>
            <input
              type="checkbox"
              disabled={loading}
              checked={dimensions.includes(f.field_key)}
              onChange={(e) =>
                load(
                  e.target.checked
                    ? [...dimensions, f.field_key]
                    : dimensions.filter((x) => x !== f.field_key),
                )
              }
            />
            {f.field_label}
          </label>
        ))}
      </div>
      <p className="muted small">勾選欄位即可展開使用者填寫明細，並依所選欄位分組統計。</p>
      <div className="grid">
        <Metric label="總人數" value={stats.summary.total} />
        <Metric label="曾登入" value={stats.summary.loggedIn} />
        <Metric label="已送出" value={stats.summary.submitted} />
        <Metric label="填寫率" value={stats.summary.rate + "%"} />
      </div>
      {loading ? (
        <div className="alert">資料載入中，請稍候…</div>
      ) : (
        <SimpleTable
          rows={stats.groups.map((g) =>
            Object.fromEntries([
              ...dimensions.map((d, i) => [dimensionLabels[d] || d, g.values[i]]),
              ["使用者數", g.total],
              ["已送出", g.submitted],
              ["填寫率", g.rate + "%"],
            ]),
          )}
        />
      )}
      <ErrorBox error={advancedError} />
      {advanced.heatmaps.map((h) => <AnalyticsHeatmap key={h.questionId} heatmap={h} />)}
      {advanced.maxdiff.map((m) => <div className="stack" key={m.questionId}><h3>{m.title}－MaxDiff 相對效用</h3><SimpleTable rows={m.utilities.map((u) => ({選項:u.label, 最偏好次數:u.best, 最不偏好次數:u.worst, 顯示次數:u.shown, 相對效用:u.utility}))} /></div>)}
    </div>
  );
}

function AnalyticsHeatmap({ heatmap: h }) {
  const [imageFailed, setImageFailed] = useState(false);
  const match = String(h.imageUrl || "").match(/[?&]id=([\w-]+)/);
  const imageUrl = match && String(h.imageUrl).includes("drive.google.com/uc")
    ? `https://drive.google.com/thumbnail?id=${match[1]}&sz=w1600`
    : h.imageUrl;
  return <div className="stack">
    <div><h3>{h.title}－多人熱點圖</h3><p className="muted small">將所有已送出回答的點擊位置疊在同一張底圖上，用來找出大家最常注意或選擇的區域。</p></div>
    <p className="muted">{h.responses} 份已送出回答，共 {h.points.length} 個熱點</p>
    {!imageUrl || imageFailed ? (
      <div className="alert">{imageFailed ? "底圖載入失敗，請回到問卷設計重新上傳或確認圖片網址可公開讀取。" : "這題尚未設定底圖，因此無法顯示多人熱點圖。"}</div>
    ) : (
      <div className="heatmap analytics-heatmap">
        <img src={imageUrl} alt={h.title} onError={() => setImageFailed(true)} />
        {h.points.map((p,i) => <i key={i} style={{left:`${p.x*100}%`,top:`${p.y*100}%`}} />)}
      </div>
    )}
  </div>;
}
function InventoryAdmin({ admin, projectId, data }) {
  const [state, setState] = useState({ stock: [], transactions: [] });
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const labels = Object.fromEntries(
    data.schema.questions.flatMap((q) =>
      (q.options || []).map((o) => [`${q.id}|${o.value}`, `${q.title}／${o.label}`]),
    ),
  );
  const load = async () => {
    setLoading(true);
    try {
      setState((await api.adminInventory({ token: admin.token, projectId })).data);
      setError(null);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [projectId]);
  return <div className="stack">
    <div className="row spread"><div><h2>庫存管理</h2><p className="muted">已送出回答改回暫存時會自動歸還庫存。如需調整初始庫存，請至「問卷設計」修改。</p></div><button type="button" className="btn secondary" disabled={loading} onClick={load}>{loading ? "讀取中…" : "重新整理"}</button></div>
    <ErrorBox error={error} />
    {loading ? <div className="alert">資料讀取中，請稍候…</div> : !error && !state.stock.length && <div className="alert"><strong>目前尚未建立庫存題。</strong><br />庫存管理用來限制活動名額、商品數量或預約時段。請先到「問卷設計」新增「限量／庫存題」，替各選項填入初始庫存並儲存；這裡就會顯示剩餘數量與每次增減紀錄。</div>}
    {!loading && <SimpleTable rows={state.stock.map((r) => ({
      題目選項: labels[`${r.question_id}|${r.option_value}`] || `${r.question_id}／${r.option_value}`,
      初始庫存: r.initial_stock,
      剩餘庫存: r.remaining_stock,
      最後更新: fmt(r.updated_at),
    }))} />}
    <h3>最近 1,000 筆異動</h3>
    {loading ? <div className="alert">資料讀取中，請稍候…</div> : <SimpleTable rows={state.transactions.map((r) => ({時間: fmt(r.created_at), 題目選項: labels[`${r.question_id}|${r.option_value}`] || `${r.question_id}／${r.option_value}`, 帳號或操作者: r.account, 原庫存: r.before_quantity, 異動: r.quantity_delta, 新庫存: r.after_quantity, 原因: r.action}))} />}
  </div>;
}

function SurveyExportButton({ admin, projectId }) {
  const [downloading, setDownloading] = useState(false);
  const busy = useRef(false);
  async function download() {
    if (busy.current) return;
    busy.current = true;
    setDownloading(true);
    try {
      const [bundle,exporter]=await Promise.all([api.adminResponses({token:admin.token,projectId,exportBundle:true}),import("./surveyExport.js")]);
      if(!bundle.data?.project?.schema||!Array.isArray(bundle.data?.responses?.answers))throw new Error("完整匯出資料回應不完整");
      const buffer=await exporter.createSurveyWorkbook(bundle.data.project,bundle.data.responses);
      const url = URL.createObjectURL(new Blob([buffer], { type: exporter.XLSX_MIME }));
      const anchor = document.createElement("a");
      try {
        anchor.href = url;
        anchor.download = `${projectId}_問卷結果.xlsx`;
        document.body.appendChild(anchor);
        anchor.click();
      } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      window.toast("已產生問卷結果 Excel", "success");
    } catch (error) {
      window.toast(error.message || "下載失敗，請稍後重試", "error");
    } finally {
      busy.current = false;
      setDownloading(false);
    }
  }
  return <div className="survey-export">
    <button className="btn secondary small" disabled={downloading} aria-busy={downloading} onClick={download}>
      {downloading ? "產生 Excel 中…" : "↓ 下載問卷結果"}
    </button>
    <small className="muted">Excel，包含全部填答者</small>
  </div>;
}

function ExportButtons({ admin, projectId, buttons }) {
  const [downloading, setDownloading] = useState(null);
  async function download(kind, dims) {
    if (downloading) return;
    setDownloading(kind);
    try {
      const r = await api.adminExport({
        token: admin.token,
        projectId,
        kind,
        dimensions: dims,
      });
      const bstr = atob(r.data.base64);
      let n = bstr.length;
      const u8arr = new Uint8Array(n);
      while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
      }
      const blob = new Blob([u8arr], { type: r.data.mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = r.data.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      window.toast("下載成功", "success");
    } catch (x) {
      window.toast(x.message, "error");
    } finally {
      setDownloading(null);
    }
  }
  return (
    <div className="row">
      {buttons.map((b) => (
        <button
          key={b.kind}
          className="btn secondary small"
          disabled={downloading === b.kind}
          onClick={() => download(b.kind, b.dims)}
        >
          {downloading === b.kind ? "下載中…" : b.label}
        </button>
      ))}
    </div>
  );
}
function Attachments({ admin, projectId }) {
  const [rows, setRows] = useState([]),
    [loading, setLoading] = useState(true),
    [downloadingAll, setDownloadingAll] = useState(false),
    [preview, setPreview] = useState(null),
    [deleting, setDeleting] = useState(null),
    [deleteTarget, setDeleteTarget] = useState(null);
  const [pageInfo,setPageInfo]=useState({page:1,pageSize:50,total:0,totalPages:1});
  const [error,setError]=useState(null);
  const serial=useRef(0);
  async function load(page=pageInfo.page,pageSize=pageInfo.pageSize){
    const seq=++serial.current;setLoading(true);setError(null);
    try{const r=await api.adminAttachments({token:admin.token,projectId,page,pageSize});if(seq!==serial.current)return;if(!Array.isArray(r.data?.rows))throw new Error("無法載入完整的附件清單，請重新整理。");const {rows,...meta}=r.data;setRows(rows);setPageInfo(meta);}
    catch(x){if(seq===serial.current)setError(x);}finally{if(seq===serial.current)setLoading(false);}
  }

  useEffect(() => {
    load(1,50);return()=>{serial.current++;};
  }, [projectId]);

  useEffect(() => {
    return () => {
      if (preview?.url) URL.revokeObjectURL(preview.url);
    };
  }, [preview?.url]);

  async function openPreview(row) {
    setPreview({ row, loading: true, url: "", mimeType: "", error: "" });
    try {
      const response = await api.attachmentDownload({
        token: admin.token,
        projectId,
        attachmentId: row.attachment_id,
        role: "admin",
      });
      const binary = atob(response.data.base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
      const url = URL.createObjectURL(
        new Blob([bytes], { type: response.data.mimeType }),
      );
      setPreview({
        row,
        loading: false,
        url,
        mimeType: response.data.mimeType,
        fileName: response.data.fileName,
        error: "",
      });
    } catch (error) {
      setPreview({
        row,
        loading: false,
        url: "",
        mimeType: "",
        error: error.message || "無法讀取附件。",
      });
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(deleteTarget.attachment_id);
    try {
      await api.adminDeleteAttachment({
        token: admin.token,
        projectId,
        attachmentId: deleteTarget.attachment_id,
      });
      setDeleteTarget(null);
      await load();
      window.toast("附件已刪除", "success");
    } catch (error) {
      window.toast(error.message || "附件刪除失敗。", "error");
    } finally {
      setDeleting(null);
    }
  }

  async function downloadAllAttachments() {
    if (downloadingAll || !pageInfo.total) return;
    setDownloadingAll(true);
    try {
      const response = await api.adminDownloadAllAttachments({ token: admin.token, projectId });
      const bytes = Uint8Array.from(atob(response.data.base64), (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: response.data.mimeType || "application/zip" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = response.data.fileName || `${projectId}_attachments.zip`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const skipped = Number(response.data.missingCount || 0);
      window.toast(skipped ? `ZIP 已下載，${skipped} 個遺失檔案未納入` : `已打包下載 ${response.data.fileCount} 個附件`, skipped ? "warning" : "success");
    } catch (error) {
      window.toast(error.message || "附件打包下載失敗。", "error");
    } finally {
      setDownloadingAll(false);
    }
  }

  const displayRows = rows.map((r) => ({
    帳號: r.account,
    題目: r.question_id,
    類型: r.attachment_type,
    檔名: r.file_name,
    大小: Math.round(r.file_size / 1024) + " KB",
    上傳時間: fmt(r.uploaded_at),
  }));
  const canPreviewImage = /^image\/(jpeg|png|webp|gif)$/i.test(preview?.mimeType || "");
  return (
    <div className="stack">
      <div className="row spread">
        <h2>附件管理</h2>
        <div className="row">
          <ExportButtons
            admin={admin}
            projectId={projectId}
            buttons={[{ kind: "attachments", label: "下載附件清單" }]}
          />
          <button className="btn primary small" disabled={loading || downloadingAll || !pageInfo.total} onClick={downloadAllAttachments}>
            {downloadingAll ? "打包中…" : "打包下載所有附件"}
          </button>
        </div>
      </div>
      <ErrorBox error={error}/><PageControls page={pageInfo} busy={loading} label="個附件" onPage={load}/>
      {loading ? (
        <div className="alert">資料載入中，請稍候…</div>
      ) : (
        <SimpleTable
          rows={displayRows}
          renderAction={(_, index) => (
            <div className="row attachment-actions">
              <button className="btn secondary small" onClick={() => openPreview(rows[index])}>
                查看
              </button>
              <button className="btn danger small" onClick={() => setDeleteTarget(rows[index])}>
                刪除
              </button>
            </div>
          )}
        />
      )}
      {preview && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setPreview(null)}>
          <section
            className="modal-panel attachment-preview"
            role="dialog"
            aria-modal="true"
            aria-labelledby="attachment-preview-title"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="row spread">
              <h3 id="attachment-preview-title">查看附件</h3>
              <button className="btn ghost" aria-label="關閉附件預覽" onClick={() => setPreview(null)}>關閉</button>
            </div>
            <dl className="attachment-meta">
              <div><dt>帳號</dt><dd>{preview.row.account}</dd></div>
              <div><dt>題目</dt><dd>{preview.row.question_id}</dd></div>
              <div><dt>檔名</dt><dd>{preview.row.file_name}</dd></div>
              <div><dt>大小</dt><dd>{Math.round(preview.row.file_size / 1024)} KB</dd></div>
              <div><dt>上傳時間</dt><dd>{fmt(preview.row.uploaded_at)}</dd></div>
            </dl>
            <div className="attachment-preview-body">
              {preview.loading && <div className="alert">附件載入中，請稍候…</div>}
              {preview.error && <div className="alert error">{preview.error}</div>}
              {!preview.loading && preview.url && canPreviewImage && (
                <img src={preview.url} alt={preview.fileName || preview.row.file_name} />
              )}
              {!preview.loading && preview.url && !canPreviewImage && (
                <div className="alert">此檔案格式無法直接預覽，請下載原始檔查看。</div>
              )}
            </div>
            <div className="row attachment-modal-actions">
              {preview.url && (
                <a className="btn primary" href={preview.url} download={preview.fileName || preview.row.file_name}>
                  下載原始檔
                </a>
              )}
              <button className="btn secondary" onClick={() => setPreview(null)}>關閉</button>
            </div>
          </section>
        </div>
      )}
      {deleteTarget && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => !deleting && setDeleteTarget(null)}>
          <section
            className="modal-panel confirm-panel"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="attachment-delete-title"
            aria-describedby="attachment-delete-description"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h3 id="attachment-delete-title">確定刪除附件？</h3>
            <p id="attachment-delete-description">刪除後，這份附件將無法再從系統中查看。</p>
            <dl className="attachment-meta">
              <div><dt>帳號</dt><dd>{deleteTarget.account}</dd></div>
              <div><dt>題目</dt><dd>{deleteTarget.question_id}</dd></div>
              <div><dt>檔名</dt><dd>{deleteTarget.file_name}</dd></div>
            </dl>
            <div className="row attachment-modal-actions">
              <button className="btn danger" disabled={Boolean(deleting)} onClick={confirmDelete}>
                {deleting ? "刪除中…" : "確認刪除"}
              </button>
              <button className="btn secondary" disabled={Boolean(deleting)} onClick={() => setDeleteTarget(null)}>取消</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
function Share({ data }) {
  const getShareUrl = () => {
    // Preview links must stay on GitHub Pages while the production site is frozen.
    if (location.hostname === "lab-google.github.io") return `${location.origin}${import.meta.env.BASE_URL}#/survey/${data.project.project_id}/login`;
    const raw = data.project.login_url;
    if (raw && !/^https:\/\/kgilife\.github\.io\/survey-system(?:\/|$)/i.test(raw)) {
      if (raw.includes("#/survey/")) return raw;
      if (raw.includes("/survey/"))
        return raw.replace(/\/survey\//, "/#/survey/");
      return `${raw.replace(/\/$/, "")}/#/survey/${data.project.project_id}/login`;
    }
    return `${location.origin}${import.meta.env.BASE_URL}#/survey/${data.project.project_id}/login`;
  };
  const url = getShareUrl();
  return (
    <div className="stack">
      <h2>分享設定</h2>
      <div className="row">
        <input className="input" style={{ flex: 1 }} readOnly value={url} />
        <button
          className="btn primary"
          onClick={() => navigator.clipboard.writeText(url)}
        >
          複製網址
        </button>
      </div>
      <div style={{ width: 220, padding: 20, background: "#fff" }}>
        <QRCodeSVG value={url} size={180} />
      </div>
      <a className="btn secondary" href={url} target="_blank" rel="noreferrer">
        預覽登入頁
      </a>
    </div>
  );
}
function Logs({ admin, projectId }) {
  const [filters, setFilters] = useState({ startDate: "", endDate: "" });
  const [query, setQuery] = useState({ startDate: "", endDate: "" });
  const [result, setResult] = useState({ rows: [], page: 1, pageSize: 100, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [downloading, setDownloading] = useState(false);
  const requestId = useRef(0);
  const load = async (page = result.page, pageSize = result.pageSize, nextQuery = query) => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    try {
      const r = await api.adminLogs({ token: admin.token, projectId, page, pageSize, ...nextQuery });
      if (currentRequest !== requestId.current) return;
      const payload = r.data;
      if (Array.isArray(payload)) {
        setResult({ rows: payload, page: 1, pageSize: payload.length || pageSize, total: payload.length, totalPages: 1 });
      } else {
        const rows = Array.isArray(payload?.rows) ? payload.rows : [];
        setResult({
          rows,
          page: Number(payload?.page) || 1,
          pageSize: Number(payload?.pageSize) || pageSize,
          total: Number(payload?.total) || 0,
          totalPages: Math.max(1, Number(payload?.totalPages) || 1),
        });
      }
      setError(null);
    } catch (e) {
      if (currentRequest !== requestId.current) return;
      setError(e);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  };
  useEffect(() => {
    load(1, 100, { startDate: "", endDate: "" });
  }, [projectId]);
  const applyFilters = () => {
    if (filters.startDate && filters.endDate && filters.startDate > filters.endDate) {
      setError(new Error("開始日期不可晚於結束日期。"));
      return;
    }
    setQuery(filters);
    load(1, result.pageSize, filters);
  };
  const downloadCsv = async () => {
    setDownloading(true);
    try {
      const r = await api.adminExport({ token: admin.token, projectId, kind: "logs", ...query });
      const bytes = Uint8Array.from(atob(r.data.base64), (c) => c.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: r.data.mimeType }));
      const a = document.createElement("a");
      a.href = url;
      a.download = r.data.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      window.toast("操作紀錄下載成功", "success");
    } catch (e) {
      window.toast(e.message, "error");
    } finally {
      setDownloading(false);
    }
  };
  return (
    <div className="stack">
      <div className="row spread"><h2>操作紀錄</h2><button className="btn secondary" disabled={downloading} onClick={downloadCsv}>{downloading ? "下載中…" : "下載 CSV"}</button></div>
      <div className="log-toolbar">
        <div className="field"><label>開始日期</label><input className="input" type="date" value={filters.startDate} onChange={(e) => setFilters({ ...filters, startDate: e.target.value })} /></div>
        <div className="field"><label>結束日期</label><input className="input" type="date" value={filters.endDate} onChange={(e) => setFilters({ ...filters, endDate: e.target.value })} /></div>
        <button className="btn primary" onClick={applyFilters}>套用篩選</button>
        <button className="btn ghost" onClick={() => { const empty = { startDate: "", endDate: "" }; setFilters(empty); setQuery(empty); load(1, result.pageSize, empty); }}>清除</button>
      </div>
      <ErrorBox error={error} />
      <div className="row spread">
        <span className="muted small">共 {Number(result.total || 0).toLocaleString()} 筆，第 {result.page || 1} / {result.totalPages || 1} 頁</span>
        <label className="row small">每頁筆數<select className="input log-page-size" value={result.pageSize} onChange={(e) => load(1, Number(e.target.value))}><option value="25">25</option><option value="50">50</option><option value="100">100</option></select></label>
      </div>
      {loading ? <div className="alert">資料載入中，請稍候…</div> : <SimpleTable rows={Array.isArray(result.rows) ? result.rows : []} />}
      <div className="row spread log-pagination">
        <button className="btn secondary" disabled={loading || result.page <= 1} onClick={() => load(result.page - 1)}>上一頁</button>
        <button className="btn secondary" disabled={loading || result.page >= result.totalPages} onClick={() => load(result.page + 1)}>下一頁</button>
      </div>
    </div>
  );
}
function SimpleTable({ rows = [], columns, renderAction }) {
  if (!rows.length) return <div className="alert">目前沒有資料。</div>;
  const heads = columns || Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h}>{h}</th>
            ))}
            {renderAction && <th>操作</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {heads.map((h) => (
                <td key={h}>
                  {typeof r[h] === "object"
                    ? JSON.stringify(r[h])
                    : String(r[h] ?? "")}
                </td>
              ))}
              {renderAction && <td>{renderAction(r, i)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Survey({ projectId, loginOnly }) {
  const [session, setSession] = useState(() => userSession.get(projectId));
  const [initialSurvey, setInitialSurvey] = useState(null);

  useEffect(() => {
    setSession(userSession.get(projectId));
  }, [projectId, loginOnly]);

  const handleLogin = useCallback((newSession, surveyData = null) => {
    setInitialSurvey(validSurveyData(surveyData, projectId) ? surveyData : null);
    setSession(newSession);
    go(`/survey/${projectId}`);
  }, [projectId]);
  if (loginOnly || !session) {
    return (
      <>
        <SurveyLogin
          projectId={projectId}
          onLogin={handleLogin}
        />
        <ToastContainer />
      </>
    );
  }
  return (
    <>
      <SurveyForm
        projectId={projectId}
        session={session}
        initialSurvey={initialSurvey}
        onLogout={() => {
          userSession.clear(projectId);
          setInitialSurvey(null);
          setSession(null);
          go(`/survey/${projectId}/login`);
        }}
      />
      <ToastContainer />
    </>
  );
}
function validSurveyData(data, projectId) {
  return Boolean(data && String(data.project?.id) === String(projectId) &&
    Array.isArray(data.schema?.sections) && Array.isArray(data.schema?.questions) &&
    Object.prototype.hasOwnProperty.call(data, "answers") &&
    Object.prototype.hasOwnProperty.call(data, "revision") &&
    Object.prototype.hasOwnProperty.call(data, "status"));
}
function splitLoginResponse(data, projectId) {
  const { surveyData, survey, ...session } = data || {};
  const embedded = surveyData || survey;
  if (!session.token || !session.account) throw new Error("登入回應不完整");
  return { session, survey: validSurveyData(embedded, projectId) ? embedded : null };
}
function SurveyLogin({ projectId, onLogin }) {
  const [meta, setMeta] = useState(null),
    [form, setForm] = useState({ account: "", password: "" }),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  // Share this mount's initialization across React's development effect replay.
  // Never persist completed survey data or use a prior survey as a substitute for a fresh server response.
  const initialization = useRef(null);
  const finish = (data) => {
    const result = splitLoginResponse(data, projectId);
    userSession.set(projectId, result.session);
    if (onLogin) onLogin(result.session, result.survey);
    else go(`/survey/${projectId}`);
  };
  useEffect(() => {
    let active = true;
    if (!initialization.current) {
      initialization.current = (async () => {
        const guestId = resumeGuestId(window.location) || localStorage.getItem(`survey_guest_${projectId}`);
        // GAS v47 combines public metadata, guest session and survey in one call.
        const stableGuest = guestId || "guest_" + crypto.randomUUID().replaceAll("-", "").slice(0,16);
        const r = await api.respondentProject({ projectId, bootstrap: true, guestId: stableGuest });
        const { session: login, ...meta } = r.data;
        if (meta.accessMode !== "public") return { meta };
        if (login?.token) return { meta, login };
        const res = await api.respondentGuestLogin({ projectId, guestId: stableGuest, includeSurvey: true });
        return { meta, login: res.data };
      })();
    }
    initialization.current.then(({ meta, login }) => {
      if (!active) return;
      setMeta(meta);
      if (login) {
        localStorage.setItem(`survey_guest_${projectId}`, login.account);
        finish(login);
      }
    }).catch((e) => { if (active) setError(e); });
    return () => { active = false; };
  }, [projectId, onLogin]);
  async function login(e) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api.respondentLogin({
        projectId,
        account: form.account.trim(),
        password: form.password,
        includeSurvey: true,
      });
      finish(r.data);
    } catch (x) {
      setError(x);
      window.toast(x.message || "登入驗證失敗，請確認帳號與密碼。", "error");
    } finally {
      setBusy(false);
    }
  }
  if (!meta) {
    return (
      <div className="shell">
        <Header />
        <div className="narrow card stack" aria-busy={!error}>
          <span className="badge">問卷入口</span>
          <h1>{error ? "無法載入問卷" : "載入問卷中…"}</h1>
          <ErrorBox error={error} />
        </div>
      </div>
    );
  }
  if (meta?.accessMode === "public") {
    return (
      <div className="shell">
        <Header />
        <div className="card stack">
          <h2>載入問卷中…</h2>
          <ErrorBox error={error} />
        </div>
      </div>
    );
  }

  return (
    <div className="shell">
      <Header />
      <form className="narrow card stack survey-login" onSubmit={login}>
        <header className="survey-login__header">
          <span className="survey-login__status">
            <span aria-hidden="true" />
            {meta?.status || "問卷登入"}
          </span>
          <h1>{meta?.name || "載入問卷…"}</h1>
          <p>{meta?.description || "請輸入驗證資訊以開始填寫"}</p>
        </header>
        <div role="alert" aria-live="polite">
          <ErrorBox error={error} />
        </div>
        <Field label={meta?.accountLabel || "帳號"}>
          <input
            className="input"
            autoComplete="username"
            value={form.account}
            onChange={(e) => setForm({ ...form, account: e.target.value })}
          />
        </Field>
        <Field label={meta?.passwordLabel || "密碼"}>
          <input
            type="password"
            className="input"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
          />
        </Field>
        <button className="btn primary" disabled={busy}>
          {busy ? "驗證中…" : "驗證並開始"}
        </button>
      </form>
    </div>
  );
}

function SurveyForm({ projectId, session, initialSurvey, onLogout }) {
  const [data, setData] = useState(() => validSurveyData(initialSurvey, projectId) ? initialSurvey : null),
    [errorMsg, setErrorMsg] = useState("");
  useEffect(() => {
    let active = true;
    if (validSurveyData(initialSurvey, projectId)) {
      setData(initialSurvey);
      return () => { active = false; };
    }
    api
      .respondentSurvey({ token: session.token, projectId })
      .then((r) => {
        if (active) setData(r.data);
      })
      .catch((e) => {
        if (!active) return;
        setErrorMsg(e.message);
        window.toast(e.message || "載入問卷失敗", "error");
      });
    return () => {
      active = false;
    };
  }, [session.token, projectId, initialSurvey]);
  if (!data) {
    if (errorMsg)
      return (
        <div className="survey card stack">
          <h2>發生錯誤</h2>
          <div className="alert error">{errorMsg}</div>
          <button
            className="btn primary"
            onClick={() => {
              userSession.clear(projectId);
              if (onLogout) onLogout();
              else go(`/survey/${projectId}/login`);
            }}
          >
            重新登入
          </button>
        </div>
      );
    return <div className="survey card">載入中…</div>;
  }
  return (
    <SurveyUI
      projectId={projectId}
      data={data}
      initialAnswers={data.answers || {}}
      draftKey={`survey.draft.${projectId}.${session.account || "anonymous"}`}
      onLogout={() => {
        userSession.clear(projectId);
        if (onLogout) onLogout();
        else go(`/survey/${projectId}/login`);
      }}
      onSave={async (answers, submit, rev) => {
        const action = submit ? "respondentSubmit" : "respondentSave";
        return await api[action]({
          token: session.token,
          projectId,
          answers,
          revision: rev,
        });
      }}
      onReload={async () => {
        const latest=(await api.respondentSurvey({token:session.token,projectId,schemaVersion:data.schemaVersion})).data;
        if(data.schemaVersion && latest.schemaVersion && data.schemaVersion!==latest.schemaVersion)
          throw new Error("問卷題目已更新，請保留草稿並重新載入後再儲存。");
        return {...data,...latest,schema:latest.schema||data.schema};
      }}
      uploadFn={async (file, questionId, type, seq) => {
        return await api.respondentUpload({
          token: session.token,
          projectId,
          questionId,
          type,
          mimeType: file.type,
          base64: file.base64,
          sequence: seq,
        });
      }}
      downloadFn={async (attachmentId) => {
        return await api.attachmentDownload({
          token: session.token,
          projectId,
          attachmentId,
          role: "respondent",
        });
      }}
      deleteFn={async (attachmentId) => {
        return await api.respondentDeleteAttachment({
          token: session.token,
          projectId,
          attachmentId,
        });
      }}
    />
  );
}
function AdminSurveyForm({
  admin,
  projectId,
  data,
  account,
  initialAnswers,
  initialStatus,
  onBack,
}) {
  const respondentData = {
    project: {
      id: data.project.project_id,
      name: data.project.project_name,
      status: data.project.project_status,
      description: data.settings.description || "",
      completionMessage: data.settings.completion_message || "",
      showProgress: data.settings.show_progress !== false,
      writable: true,
    },
    schema:{...data.schema,questions:data.schema.questions.map(q=>!["linked_multi","linked_short","linked_matrix"].includes(q.type)?q:{...q,options:(data.linkedOptions||[]).filter(x=>String(x.account)===String(account)&&x.question_id===q.id&&String(x.active)!=="false").sort((a,b)=>a.option_order-b.option_order).map(x=>({value:x.option_value,label:x.option_label}))})},
    linkedOptions: data.linkedOptions,
    status: initialStatus,
    revision: "",
  };
  return (
    <div className="shell" style={{ background: "#f4f7fb", padding: "20px 0" }}>
      <div className="survey" style={{ marginBottom: 10 }}>
        <button className="btn secondary" onClick={onBack}>
          ← 返回列表
        </button>
      </div>
      <SurveyUI
        projectId={projectId}
        data={respondentData}
        initialAnswers={initialAnswers}
        adminAccount={account}
        onLogout={onBack}
        onSave={async (answers, submit) => {
          return await api.adminUpdateResponse({
            token: admin.token,
            projectId,
            account,
            answers,
            status: submit ? "已送出" : "已暫存",
          });
        }}
        uploadFn={async (file, questionId, type, seq) => {
          return await api.adminUpload({
            token: admin.token,
            projectId,
            account,
            questionId,
            type,
            mimeType: file.type,
            base64: file.base64,
            sequence: seq,
          });
        }}
        downloadFn={async (attachmentId) => {
          return await api.attachmentDownload({
            token: admin.token,
            projectId,
            attachmentId,
            role: "admin",
          });
        }}
        deleteFn={async (attachmentId) => {
          return await api.adminDeleteAttachment({
            token: admin.token,
            projectId,
            attachmentId,
          });
        }}
      />
    </div>
  );
}
function SurveyUI({
  projectId,
  data,
  initialAnswers,
  draftKey,
  adminAccount,
  onLogout,
  onSave,
  onReload,
  uploadFn,
  downloadFn,
  deleteFn,
}) {
  const [answers, setAnswers] = useState(() => {
      if (!draftKey) return initialAnswers || {};
      try {
        const local = JSON.parse(localStorage.getItem(draftKey) || "null");
        return local?.answers && typeof local.answers === "object" ? local.answers : (initialAnswers || {});
      } catch {
        return initialAnswers || {};
      }
    }),
    [history, setHistory] = useState([0]),
    [errors, setErrors] = useState({}),
    [errorSummary, setErrorSummary] = useState([]),
    [errorTarget, setErrorTarget] = useState(null),
    [busy, setBusy] = useState(false),
    [saveDialog, setSaveDialog] = useState(null),
    [showResumeLink, setShowResumeLink] = useState(false),
    [showThankYou, setShowThankYou] = useState(false),
    [revision, setRevision] = useState(data.revision || ""),
    [status, setStatus] = useState(data.status),
    [baseAnswers, setBaseAnswers] = useState(initialAnswers || {});
  const sections = [...data.schema.sections].sort((a, b) => a.order - b.order),
    section = history[history.length - 1],
    current = sections[section],
    questions = data.schema.questions.filter((q) => q.sectionId === current.id),
    writable = data.project.writable;
  const surveyRef = useRef(null);
  const goToError = (entry) => {
    const { questionId } = entry;
    const question = data.schema.questions.find((q) => q.id === questionId);
    const index = sections.findIndex((s) => s.id === question?.sectionId);
    if (index < 0) return;
    if (index !== section) {
      setHistory((previous) => {
        const visited = previous.lastIndexOf(index);
        return visited >= 0 ? previous.slice(0, visited + 1) : [...previous, index];
      });
    }
    setErrorTarget({ ...entry });
  };
  useEffect(() => {
    if (!errorTarget || saveDialog || showThankYou) return;
    // Run after React commits both the section change and inline errors.
    const frame = requestAnimationFrame(() => {
      focusSurveyError(surveyRef.current, errorTarget.questionId, errorTarget.cellId);
      setErrorTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [errorTarget, section, saveDialog, showThankYou]);
  const change = (id, v) => {
    setAnswers((currentAnswers) => {
      const nextAnswers = { ...currentAnswers, [id]: v };
      if (draftKey) {
        try {
          localStorage.setItem(draftKey, JSON.stringify({ answers: nextAnswers, savedAt: new Date().toISOString() }));
        } catch (_) {}
      }
      return nextAnswers;
    });
    const question = data.schema.questions.find((q) => q.id === id);
    const remaining = Array.isArray(errors[id]) ? matrixErrors(question, v) : [];
    setErrors({ ...errors, [id]: remaining.length ? remaining : undefined });
    setErrorSummary((previous) => {
      let replaced = false;
      return previous.flatMap((entry) => {
        if (entry.questionId !== id) return [entry];
        if (replaced) return [];
        replaced = true;
        return remaining;
      });
    });
  };
  const getNextSection = () => {
    let jump = "";
    data.schema.questions
      .filter(
        (q) =>
          q.sectionId === current.id &&
          (q.type === "single" || q.type === "dropdown"),
      )
      .forEach((q) => {
        const val = answers[q.id],
          opt = (q.options || []).find((o) => String(o.value) === String(val));
        if (opt && opt.nextSectionId && !jump) jump = opt.nextSectionId;
      });
    if (jump === "SUBMIT") return sections.length;
    if (jump) {
      const nextIndex = sections.findIndex((s) => s.id === jump);
      if (nextIndex > section) return nextIndex;
    }
    return section + 1;
  };
  const nextIndex = getNextSection(),
    isSubmit = nextIndex >= sections.length;

  const validateCurrentPage = () => {
    const errs = {};
    const msgs = [];
    questions.forEach((q) => {
      if (q.type === "heading" || q.type === "image_note") return;
      const val = answers[q.id];
      if (q.type === "linked_matrix") {
        const missing = matrixErrors(q, val);
        if (missing.length) {
          errs[q.id] = missing;
          msgs.push(...missing);
        }
        return;
      }
      let isBlank = val === undefined || val === null || val === "";
      if (Array.isArray(val)) isBlank = val.length === 0;
      else if (q.type === "terms") isBlank = !val || val.accepted !== true;
      else if (typeof val === "object" && val !== null) isBlank = Object.keys(val).length === 0;
      
      if (q.required && isBlank) {
        errs[q.id] = "此為必填題";
        msgs.push({ questionId: q.id, message: `「${q.title}」為必填題` });
        return;
      }
      
      if (!isBlank && q.validation?.format) {
        const str = String(val);
        if (q.validation.format === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(str)) {
          errs[q.id] = "格式錯誤（請輸入有效的 Email）";
          msgs.push({ questionId: q.id, message: `「${q.title}」Email 格式錯誤` });
        }
        if (q.validation.format === "phone" && !/^[0-9\-+() ]+$/.test(str)) {
          errs[q.id] = "格式錯誤（請輸入有效的電話號碼）";
          msgs.push({ questionId: q.id, message: `「${q.title}」電話格式錯誤` });
        }
        if (q.validation.format === "number" && isNaN(Number(str))) {
          errs[q.id] = "格式錯誤（請輸入數字）";
          msgs.push({ questionId: q.id, message: `「${q.title}」必須為數字` });
        }
      }
    });

    if (Object.keys(errs).length > 0) {
      setErrors(errs);
      setErrorSummary(msgs);
      goToError(msgs[0]);
      window.toast(validationNotice(msgs), "error");
      return false;
    }
    setErrors({});
    setErrorSummary([]);
    return true;
  };

  async function persist(submit) {
    setBusy(true);
    setSaveDialog({ action: submit ? "submit" : "save", complete: false });
    setErrorSummary([]);
    try {
      let savedAnswers = answers;
      let r;
      try {
        r = await onSave(savedAnswers, submit, revision);
      } catch (e) {
        if (e.code !== "CONFLICT" || !onReload) throw e;
        const latest = await onReload();
        const { merged, conflicts } = mergeSurveyAnswers(baseAnswers, savedAnswers, latest.answers || {});
        savedAnswers = merged;
        if (conflicts.length) {
          const titles = conflicts.map((id) => data.schema.questions.find((q) => q.id === id)?.title || id);
          const overwrite = window.confirm(`以下題目也在其他裝置被修改：\n${titles.join("、")}\n\n按「確定」以本裝置內容覆蓋；按「取消」保留畫面內容且不儲存。`);
          if (!overwrite) {
            setErrorSummary(["偵測到同一題的多裝置修改，本次尚未儲存。"]);
            setSaveDialog(null);
            return;
          }
        }
        r = await onSave(savedAnswers, submit, latest.revision || "");
        setAnswers(savedAnswers);
      }
      setRevision(r.data?.revision || "");
      setStatus(r.data?.status || status);
      setBaseAnswers(savedAnswers);
      if (draftKey) localStorage.removeItem(draftKey);
      if (submit) {
        setSaveDialog({ action: "submit", complete: true });
        setShowThankYou(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
        return;
      }
      if (data.project.accessMode === "public") {
        setShowResumeLink(true);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      setSaveDialog({ action: "save", complete: true });
      window.toast(r.message || "已暫存，您可以稍後再回來繼續填寫", "success");
      setErrors({});
    } catch (e) {
      setSaveDialog(null);
      if (Array.isArray(e.details) && e.details.length > 0) {
        const map = {};
        const msgs = serverErrors(e.details, data.schema, answers);
        msgs.forEach((entry) => {
          if (entry.cellId) {
            (map[entry.questionId] ||= []).push(entry);
          } else map[entry.questionId] = entry.message;
        });
        setErrors(map);
        goToError(msgs[0]);
        setErrorSummary(msgs);
        window.toast(validationNotice(msgs), "error");
      } else {
        window.toast(e.message || "發生錯誤，請檢查是否有未填寫的必填題。", "error");
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="survey stack" ref={surveyRef}>
      {saveDialog && (
        <div className="save-progress-backdrop" role="presentation">
          <div
            className="save-progress-dialog"
            role="dialog"
            aria-modal="true"
            aria-live="assertive"
            aria-labelledby="save-progress-title"
          >
            {saveDialog.complete ? (
              <div className="save-progress-icon complete" aria-hidden="true">✓</div>
            ) : (
              <div className="save-progress-spinner" aria-hidden="true" />
            )}
            <h2 id="save-progress-title">
              {saveDialog.complete
                ? (saveDialog.action === "submit" ? "已送出" : "已儲存")
                : (saveDialog.action === "submit" ? "送出中" : "儲存中")}
            </h2>
            <p>
              {saveDialog.complete
                ? (saveDialog.action === "submit" ? "問卷已成功送出。" : "問卷進度已成功儲存。")
                : "請稍候，完成前請勿關閉或離開此頁。"}
            </p>
            {saveDialog.complete && (
              <button className="btn primary" autoFocus onClick={() => setSaveDialog(null)}>
                知道了
              </button>
            )}
          </div>
        </div>
      )}
      <section className="survey-head">
        <div className="row spread">
          <div className="row">
            <span className="badge">{status.status || "未填寫"}</span>
            {adminAccount && (
              <span
                className="badge"
                style={{ background: "#fff0ee", color: "#b42318" }}
              >
                管理員代填：{adminAccount}
              </span>
            )}
          </div>
          <button
            className="btn ghost"
            style={{ color: "white" }}
            onClick={onLogout}
          >
            {adminAccount ? "關閉" : "登出"}
          </button>
        </div>
        <h1>{data.project.name}</h1>
        <p>{data.project.description}</p>
        {data.project.showProgress && (
          <div className="progress">
            <div
              style={{ width: `${(history.length / sections.length) * 100}%` }}
            />
          </div>
        )}
      </section>
      {!writable && !showThankYou && (
        <div className="alert error">
          本問卷已截止，目前僅能查看先前填寫內容。
        </div>
      )}
      {showResumeLink && !showThankYou && (
        <div className="alert info">
          <strong>資料已暫存！</strong>
          <p>若您稍後想在其他裝置（如從手機換到電腦）接續填寫，請務必複製下方專屬接續網址。未登入狀態下，跨裝置必須使用此網址才能還原進度：</p>
          <div className="row" style={{ marginTop: "10px" }}>
            <input
              type="text"
              readOnly
              className="input"
              style={{ flex: 1 }}
              value={resumeUrl(window.location, projectId, localStorage.getItem(`survey_guest_${projectId}`))}
              onClick={(e) => e.target.select()}
            />
            <button
              className="btn outline"
              onClick={() => {
                navigator.clipboard.writeText(resumeUrl(window.location, projectId, localStorage.getItem(`survey_guest_${projectId}`)));
                window.toast("網址已複製到剪貼簿", "success");
              }}
            >
              複製網址
            </button>
          </div>
        </div>
      )}
      {errorSummary.length > 0 && !showThankYou && (
        <div className="alert error error-banner" role="alert">
          <strong>請修正以下錯誤（點選題目可前往）：</strong>
          <ul>
            {errorSummary.map((entry, idx) => (
              <li key={idx}>
                {entry.questionId ? (
                  <button type="button" className="error-question-link" onClick={() => goToError(entry)}>
                    {entry.message}
                  </button>
                ) : (entry.message || entry)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {showThankYou ? (
        <section className="card stack thank-you-screen fade-in">
          <div className="thank-you-icon">✓</div>
          <h2>感謝您的填寫！</h2>
          <p>{data.project.completionMessage || "您的問卷已經成功送出，我們會盡快處理您的回覆。"}</p>
          {adminAccount && (
            <button className="btn secondary" onClick={onLogout} style={{ alignSelf: "center", marginTop: 20 }}>
              返回管理介面
            </button>
          )}
        </section>
      ) : (
        <section className="card stack">
        <div>
          <span className="small muted">
            第 {section + 1}／{sections.length} 區
          </span>
          <h2>{current.title}</h2>
          <p className="muted">{current.description}</p>
        </div>
        {questions.map((q) => (
          <Question
            key={q.id}
            q={q}
            value={answers[q.id]}
            onChange={(v) => change(q.id, v)}
            error={errors[q.id]}
            disabled={!writable}
            uploadFn={uploadFn}
            downloadFn={downloadFn}
            deleteFn={deleteFn}
            projectId={projectId}
          />
        ))}
        <div className="section-nav">
          <div className="row">
            <button
              className="btn secondary"
              disabled={history.length <= 1}
              onClick={() => setHistory(history.slice(0, -1))}
            >
              上一頁
            </button>
            <button
              className="btn secondary"
              disabled={busy || !writable}
              onClick={() => persist(false)}
            >
              {busy ? "儲存中…" : "暫存"}
            </button>
          </div>
          {!isSubmit ? (
            <button
              className="btn primary"
              onClick={() => {
                if (validateCurrentPage()) setHistory([...history, nextIndex]);
              }}
            >
              下一頁
            </button>
          ) : (
            <button
              className="btn primary"
              disabled={busy || !writable}
              onClick={() => {
                if (validateCurrentPage()) persist(true);
              }}
            >
              {busy ? "送出中…" : (adminAccount ? "送出並覆蓋" : "送出問卷")}
            </button>
          )}
        </div>
      </section>
    )}
  </div>
);
}
function Question({
  q,
  value,
  onChange,
  error,
  disabled,
  uploadFn,
  downloadFn,
  deleteFn,
  projectId,
}) {
  if (q.type === "heading" || q.type === "image_note")
    return (
      <div className="stack">
        <h3>{q.title}</h3>
        <p className="muted">{q.description}</p>
        {q.type === "image_note" && q.config?.imageUrl && (
          <img className="question-note-image" src={imageUrl(q.config.imageUrl)} alt={q.title || "圖片說明"} />
        )}
      </div>
    );
  const common = {
    className: "input",
    disabled,
    value: value ?? "",
    onChange: (e) => onChange(e.target.value),
  };
  let input;
  if (q.type === "paragraph") input = <textarea {...common} />;
  else if (q.type === "linked_short") {
    const vals = typeof value === "object" && value !== null ? value : {};
    input = (
      <div className="stack">
        {(q.options || []).map((o) => (
          <Field key={o.value} label={o.label}>
            <input
              className="input"
              disabled={disabled}
              value={vals[o.value] ?? ""}
              onChange={(e) => onChange({ ...vals, [o.value]: e.target.value })}
            />
          </Field>
        ))}
      </div>
    );
  } else if (q.type === "linked_matrix") {
    const vals = value && typeof value === "object" ? value : {}, prompts = q.config?.prompts || [];
    const missingIds = new Set(Array.isArray(error) ? error.map((entry) => entry.cellId) : []);
    const cellProps = (o, p) => {
      const id = matrixCellId(q.id, o.value, p.id);
      return { "data-error-cell": id, tabIndex: -1,
        "aria-label": `${o.label}－${p.label}`,
        "aria-invalid": missingIds.has(id) || undefined,
        className: missingIds.has(id) ? "matrix-cell-error" : undefined };
    };
    const cellError = (o, p) => missingIds.has(matrixCellId(q.id, o.value, p.id))
      ? <div className="required small">此子題尚未填寫</div> : null;
    const setCell=(itemId,promptId,cellValue)=>onChange({...vals,[itemId]:{...vals[itemId],[promptId]:cellValue}});
    const cellInput=(o,p)=>{const type=p.type||"short",cell=vals[o.value]?.[p.id];return type==="single"?<div className="matrix-cell-options">{(p.options||[]).map((option)=><label className="check" key={option.value}><input type="radio" name={`${q.id}_${o.value}_${p.id}`} disabled={disabled} checked={cell===option.value} onChange={()=>setCell(o.value,p.id,option.value)}/><span>{option.label}</span></label>)}</div>:type==="checkbox"?<div className="matrix-cell-options">{(p.options||[]).map((option)=>{const selected=Array.isArray(cell)&&cell.includes(option.value);return <label className="check" key={option.value}><input type="checkbox" disabled={disabled} checked={selected} onChange={(e)=>setCell(o.value,p.id,e.target.checked?[...(Array.isArray(cell)?cell:[]),option.value]:(Array.isArray(cell)?cell:[]).filter((v)=>v!==option.value))}/><span>{option.label}</span></label>})}</div>:<input className="input" aria-label={`${o.label}－${p.label}`} placeholder={p.config?.placeholder||""} disabled={disabled} value={typeof cell==="string"?cell:""} onChange={(e)=>setCell(o.value,p.id,e.target.value)}/>};
    const empty=!(q.options||[]).length&&<p className="muted">此帳號目前沒有需要填寫的項目。</p>;
    input = q.config?.displayStyle === "matrix"
      ? <div className="table-wrap linked-matrix-wrap"><table className="grid-table linked-matrix-table"><thead><tr><th>項目</th>{prompts.map((p)=><th key={p.id}>{p.label}{q.required&&p.required!==false&&<span className="required-mark"> *</span>}</th>)}</tr></thead><tbody>{(q.options||[]).map((o)=><tr key={o.value}><th scope="row">{o.label}</th>{prompts.map((p)=><td key={p.id} {...cellProps(o,p)}>{cellError(o,p)}{cellInput(o,p)}</td>)}</tr>)}</tbody></table>{empty}</div>
      : <div className="linked-matrix-list">{(q.options||[]).map((o,index)=><section className="linked-matrix-item" key={o.value} aria-labelledby={`${q.id}-${o.value}-title`}><header><span className="linked-matrix-item-number">{index+1}</span><h4 id={`${q.id}-${o.value}-title`}>{o.label}</h4></header><div className="linked-matrix-item-fields">{prompts.map((p,promptIndex)=><fieldset key={p.id} {...cellProps(o,p)} className={`linked-matrix-list-field ${cellProps(o,p).className || ""}`}><legend><span className="linked-matrix-question-number">Q{promptIndex+1}.</span> {p.label}{q.required&&p.required!==false&&<span className="required-mark"> *</span>}</legend>{cellError(o,p)}{cellInput(o,p)}</fieldset>)}</div></section>)}{empty}</div>;
  } else if (
    ["short", "email", "phone", "number", "date", "time"].includes(q.type)
  ) {
    const typeMap = {
      email: "email",
      number: "number",
      date: "date",
      time: "time",
    };
    const inputType =
      typeMap[q.type] || typeMap[q.validation?.format] || "text";
    input = <input type={inputType} {...common} />;
  } else if (q.type === "dropdown")
    input = (
      <select {...common}>
        <option value="">請選擇</option>
        {q.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  else if (q.type === "single")
    input = (
      <div className="stack">
        {q.options.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              disabled={disabled}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />{" "}
            {o.label}
          </label>
        ))}
      </div>
    );
  else if (["checkbox", "linked_multi"].includes(q.type)) {
    const vals = Array.isArray(value) ? value : [];
    input = (
      <div className="stack">
        {q.options.map((o) => (
          <label key={o.value}>
            <input
              type="checkbox"
              disabled={disabled}
              checked={vals.includes(o.value)}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? [...vals, o.value]
                    : vals.filter((x) => x !== o.value),
                )
              }
            />{" "}
            {o.label}
          </label>
        ))}
      </div>
    );
  } else if (q.type === "scale") {
    const min = q.config?.min || 1;
    let max = q.config?.max || 5;
    const opts = q.options || [];
    if (opts.length > 0) {
      max = Math.max(min, min + opts.length - 1);
    }
    input = (
      <div className="stack">
        <input
          type="range"
          min={min}
          max={max}
          disabled={disabled}
          value={value || min}
          onChange={(e) => onChange(e.target.value)}
        />
        {opts.length > 0 && (
          <div className="row spread" style={{ fontSize: '0.85em', color: '#666', marginTop: 5 }}>
            {opts.map((o, i) => (
              <span key={i} style={{ textAlign: 'center', flex: 1 }}>{o.label || o.value}</span>
            ))}
          </div>
        )}
      </div>
    );
  } else if (["radio_grid", "checkbox_grid"].includes(q.type)) {
    const cols = q.config?.cols || [],
      isRadio = q.type === "radio_grid",
      vals = typeof value === "object" && value !== null ? value : {};
    input = (
      <div className="table-wrap">
        <table className="grid-table">
          <thead>
            <tr>
              <th></th>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {q.options.map((r) => (
              <tr key={r.value}>
                <td>{r.label}</td>
                {cols.map((c) => (
                  <td key={c} style={{ textAlign: "center" }}>
                    <input
                      type={isRadio ? "radio" : "checkbox"}
                      name={q.id + "_" + r.value}
                      disabled={disabled}
                      checked={
                        isRadio
                          ? vals[r.value] === c
                          : (vals[r.value] || []).includes(c)
                      }
                      onChange={(e) => {
                        if (isRadio) onChange({ ...vals, [r.value]: c });
                        else {
                          const rv = vals[r.value] || [];
                          onChange({
                            ...vals,
                            [r.value]: e.target.checked
                              ? [...rv, c]
                              : rv.filter((x) => x !== c),
                          });
                        }
                      }}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  } else if (q.type === "signature")
    input = (
      <Signature
        disabled={disabled}
        value={value}
        onChange={onChange}
        uploadFn={uploadFn}
        downloadFn={downloadFn}
        questionId={q.id}
      />
    );
  else if (q.type === "multi_image")
    input = (
      <Images
        disabled={disabled}
        value={value}
        onChange={onChange}
        uploadFn={uploadFn}
        downloadFn={downloadFn}
        deleteFn={deleteFn}
        questionId={q.id}
        max={q.config?.maxFiles || 5}
      />
    );
  else if (TYPES[q.type])
    input = (
      <AdvancedQuestion
        q={q}
        value={value}
        onChange={onChange}
        disabled={disabled}
      />
    );
  else input = <input {...common} />;
  return (
    <div
      id={"q-" + q.id}
      data-question-id={q.id}
      tabIndex={-1}
      role="group"
      aria-labelledby={"q-title-" + q.id}
      aria-describedby={error && !Array.isArray(error) ? "q-error-" + q.id : undefined}
      className={"question stack " + (error && !Array.isArray(error) ? "q-error" : "")}
    >
      <div>
        <strong id={"q-title-" + q.id}>
          {q.title} {q.required && <span className="required">*</span>}
        </strong>
        {q.description && <div className="muted small">{q.description}</div>}
      </div>
      {error && !Array.isArray(error) && <div id={"q-error-" + q.id} className="required small">{error}</div>}
      {input}
    </div>
  );
}
function Signature({
  disabled,
  value,
  onChange,
  uploadFn,
  downloadFn,
  questionId,
}) {
  const ref = useRef(),
    drawing = useRef(false),
    historyRef = useRef([]),
    [preview, setPreview] = useState(""),
    [uploading, setUploading] = useState(false),
    [loadingPreview, setLoadingPreview] = useState(Boolean(value && value.attachmentId));

  useEffect(() => {
    if (value && value.attachmentId) {
      setLoadingPreview(true);
      downloadFn(value.attachmentId)
        .then((r) => {
          setPreview(`data:${r.data.mimeType};base64,${r.data.base64}`);
          setLoadingPreview(false);
        })
        .catch((e) => {
          console.error(e);
          setLoadingPreview(false);
        });
    } else {
      setPreview("");
      setLoadingPreview(false);
    }
  }, [value, downloadFn]);

  useEffect(() => {
    if (preview || loadingPreview) return;
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d"),
      ratio = devicePixelRatio || 1;
    c.width = c.clientWidth * ratio;
    c.height = c.clientHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
  }, [preview, loadingPreview]);
  const point = (e) => {
    const r = ref.current.getBoundingClientRect(),
      p = e.touches?.[0] || e;
    return { x: p.clientX - r.left, y: p.clientY - r.top };
  };
  const start = (e) => {
    if (disabled || preview) return;
    drawing.current = true;
    const ctx = ref.current.getContext("2d"),
      p = point(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    historyRef.current.push(
      ctx.getImageData(0, 0, ref.current.width, ref.current.height),
    );
  };
  const move = (e) => {
    if (!drawing.current) return;
    e.preventDefault();
    const p = point(e),
      ctx = ref.current.getContext("2d");
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };
  async function upload() {
    setUploading(true);
    try {
      const base64 = ref.current.toDataURL("image/png").split(",")[1], r = await uploadFn({ type: "image/png", base64 }, questionId, "signature");
      onChange(r.data);
      window.toast("簽名上傳成功！請記得點擊「暫存」或「送出」來儲存整份問卷。", "success");
    } catch (error) { window.toast(error.message, "error"); }
    finally { setUploading(false); }
  }
  return (
    <div className="stack">
      {loadingPreview ? (
        <div style={{ padding: 40, textAlign: "center", background: "#f9f9f9", borderRadius: 4, border: "1px dashed #ddd", color: "#666" }}>
          讀取先前的簽名中，請稍候…
        </div>
      ) : preview ? (
        <div style={{ position: "relative" }}>
          <img
            src={preview}
            style={{ width: "100%", border: "1px solid #ddd" }}
          />
          <button
            className="btn secondary"
            style={{ position: "absolute", top: 10, right: 10 }}
            disabled={disabled}
            onClick={() => {
              onChange("");
              setPreview("");
            }}
          >
            重簽
          </button>
        </div>
      ) : (
        <canvas
          ref={ref}
          className="signature"
          onPointerDown={start}
          onPointerMove={move}
          onPointerUp={() => (drawing.current = false)}
        />
      )}
      {!preview && !loadingPreview && (
        <div className="row">
          <button
            className="btn secondary"
            disabled={disabled}
            onClick={() =>
              ref.current
                .getContext("2d")
                .clearRect(0, 0, ref.current.width, ref.current.height)
            }
          >
            清除
          </button>
          <button
            className="btn secondary"
            disabled={disabled || !historyRef.current.length}
            onClick={() =>
              ref.current
                .getContext("2d")
                .putImageData(historyRef.current.pop(), 0, 0)
            }
          >
            復原
          </button>
          <button className="btn primary" disabled={disabled || uploading} onClick={upload}>
            {uploading ? "簽名上傳中，請稍候…" : "確認簽名"}
          </button>
        </div>
      )}
    </div>
  );
}
function Images({
  disabled,
  value,
  onChange,
  uploadFn,
  downloadFn,
  deleteFn,
  questionId,
  max,
}) {
  const vals = Array.isArray(value) ? value : [], [uploading, setUploading] = useState("");
  async function pick(e) {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    if (files.length + vals.length > max)
      return window.toast(`最多 ${max} 個檔案`, "error");
    for (const file of files) {
      if (
        !["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"].includes(
          file.type,
        )
      )
        return window.toast("僅支援 JPG、PNG、WEBP、HEIC、HEIF 格式", "error");
      if (file.size > 5 * 1024 * 1024) return window.toast(`${file.name} 超過 5 MB`, "error");
    }
    let currentFiles = [...vals];
    const uploaded = [];
    try { for (let index=0; index<files.length; index++) { const file=files[index];
      setUploading(`正在上傳 ${index + 1} / ${files.length}：${file.name}`);
      const base64 = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result).split(",")[1]);
          r.onerror = reject;
          r.readAsDataURL(file);
        }),
        res = await uploadFn(
          { type: file.type, base64 },
          questionId,
          "file",
          currentFiles.length + 1,
        );
      uploaded.push(res.data);
    }
    onChange([...vals, ...uploaded]);
    } catch(error) { window.toast(error.message, "error"); } finally { setUploading(""); e.target.value=""; }
  }
  return (
    <div className="stack">
      <label className="dropzone">
        {uploading || `選擇檔案（單檔 5 MB，最多 ${max} 個）`}
        <input
          hidden
          type="file"
          multiple
          disabled={disabled || Boolean(uploading)}
          onChange={pick}
        />
      </label>
      {vals.map((f) => (
        <ImageItem
          key={f.attachmentId}
          f={f}
          disabled={disabled}
          downloadFn={downloadFn}
          onDelete={async () => {
            await deleteFn(f.attachmentId);
            onChange(vals.filter((x) => x.attachmentId !== f.attachmentId));
          }}
        />
      ))}
    </div>
  );
}
function ImageItem({ f, disabled, downloadFn, onDelete }) {
  const [src, setSrc] = useState(""),
    [mime, setMime] = useState("");
  useEffect(() => {
    downloadFn(f.attachmentId)
      .then((r) => {
        setMime(r.data.mimeType);
        if (r.data.mimeType.startsWith("image/"))
          setSrc(`data:${r.data.mimeType};base64,${r.data.base64}`);
      })
      .catch(console.error);
  }, [f.attachmentId, downloadFn]);
  return (
    <div className="row spread card" style={{ padding: 10 }}>
      <div className="row">
        {src ? (
          <img
            src={src}
            style={{
              width: 60,
              height: 60,
              objectFit: "cover",
              borderRadius: 4,
            }}
          />
        ) : (
          <div
            style={{
              width: 60,
              height: 60,
              background: "#eee",
              borderRadius: 4,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 12,
              color: "#999",
            }}
          >
            {mime ? "檔案" : "讀取中"}
          </div>
        )}
        <span style={{ marginLeft: 10 }}>{f.fileName}</span>
      </div>
      <button className="btn danger" disabled={disabled} onClick={onDelete}>
        刪除
      </button>
    </div>
  );
}
