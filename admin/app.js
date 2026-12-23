// =====================================================================
// ☀️ 솔라브릿지 관리자 웹 — 정적 SPA (외부 라이브러리 없음)
//
// 인증 : Supabase Auth REST (/auth/v1/token) + profiles.role === 'admin' 확인
// 처리 : 모든 조회·조치는 admin-actions Edge Function 호출 (관리자 JWT Bearer)
// 배포 : dist/ 폴더를 GitHub Pages(soisdos-wq.github.io/soon/admin/) 등에 그대로 업로드
// =====================================================================

const cfg = window.SOLARBRIDGE_ADMIN_CONFIG || {};
const STORAGE_KEY = "solarbridge_admin_session_v1";

const TABS = [
  { id: "docs", label: "서류 검토", icon: "📄", title: "서류 검토", desc: "매도자가 첨부한 비공개 서류를 승인하거나 반려합니다. 반려된 서류는 매수자에게 열람되지 않습니다." },
  { id: "reports", label: "신고 처리", icon: "🚩", title: "신고 처리", desc: "허위·중복 매물 신고를 확인하고 매물 숨김·반려 등 조치를 적용하거나 기각합니다." },
  { id: "members", label: "회원·포인트", icon: "👥", title: "회원 · 포인트 관리", desc: "회원을 조회하고 포인트를 수동으로 지급·차감합니다. 모든 변동은 point_ledger 에 기록됩니다." },
  { id: "listings", label: "매물 관리", icon: "🏠", title: "매물 관리", desc: "매물 상태(노출·검토·반려·판매완료·숨김)를 변경합니다." },
];

const LISTING_STATUS = {
  pending: { label: "검토중", cls: "badge-amber" },
  active: { label: "노출중", cls: "badge-green" },
  rejected: { label: "반려", cls: "badge-red" },
  sold: { label: "판매완료", cls: "badge-blue" },
  hidden: { label: "숨김", cls: "badge-gray" },
};
const DOC_STATUS = {
  pending: { label: "검토 대기", cls: "badge-amber" },
  approved: { label: "승인", cls: "badge-green" },
  rejected: { label: "반려", cls: "badge-red" },
};
const REPORT_STATUS = {
  pending: { label: "대기", cls: "badge-amber" },
  resolved: { label: "처리완료", cls: "badge-green" },
  dismissed: { label: "기각", cls: "badge-gray" },
};
const REPORT_REASON = { fake: "허위 매물", duplicate: "중복 매물", contact: "부적절한 연락", other: "기타" };
const LEDGER_REASON = { purchase: "포인트 충전", phone_unlock: "연락처 열람", admin_adjust: "관리자 조정", refund: "환불", signup_bonus: "가입 보너스" };

const state = {
  session: null,
  recoveryToken: null,
  tab: "docs",
  overview: { pendingDocs: 0, pendingReports: 0, members: 0, activeListings: 0, totalListings: 0 },
  data: { docs: [], reports: [], members: [], listings: [] },
  filter: { docStatus: "pending", reportStatus: "pending", memberQuery: "", listingStatus: "", listingQuery: "" },
  loaded: { docs: false, reports: false, members: false, listings: false },
};

const $ = (id) => document.getElementById(id);
const els = {};

class ApiError extends Error {
  constructor(status, message, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// ---------------------------------------------------------------------
// 공통 유틸
// ---------------------------------------------------------------------
function esc(v) {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
function fmtNum(n) { return Number(n || 0).toLocaleString("ko-KR"); }
function fmtWon(won) {
  const n = Number(won || 0);
  if (n >= 100000000) {
    const eok = Math.floor(n / 100000000);
    const man = Math.floor((n % 100000000) / 10000);
    return `${eok}억${man ? ` ${fmtNum(man)}만` : ""}원`;
  }
  return n >= 10000 ? `${fmtNum(Math.floor(n / 10000))}만원` : `${fmtNum(n)}원`;
}
function fmtDate(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16).replace("T", " ");
  const p = (v) => String(v).padStart(2, "0");
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function badge(text, cls) { return `<span class="badge ${cls || ""}">${esc(text)}</span>`; }
function listingStatusBadge(status) {
  const s = LISTING_STATUS[status] || { label: status || "-", cls: "badge-gray" };
  return badge(s.label, s.cls);
}
function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => els.toast.classList.add("hidden"), 2600);
}
function configOk() {
  return !!cfg.SUPABASE_ANON_KEY && (!!cfg.SUPABASE_URL || cfg.SAME_ORIGIN === true);
}
function apiBase() {
  return (cfg.SUPABASE_URL || window.location.origin).replace(/\/+$/, "");
}

// ---------------------------------------------------------------------
// API (Supabase Auth · PostgREST · Edge Function)
// ---------------------------------------------------------------------
async function rawFetch(path, { method = "GET", body, headers = {} } = {}) {
  const res = await fetch(apiBase() + path, {
    method,
    headers: { apikey: cfg.SUPABASE_ANON_KEY, "Content-Type": "application/json", ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { raw: text }; }
  }
  return { res, data };
}
function pickError(data, status) {
  if (data && typeof data === "object") {
    return data.message || data.error_description || data.msg || data.error || data.hint || `요청에 실패했습니다 (${status})`;
  }
  return `요청에 실패했습니다 (${status})`;
}
async function api(path, { method = "GET", body, auth = true } = {}) {
  const headers = {};
  if (auth && state.session?.access_token) headers.Authorization = `Bearer ${state.session.access_token}`;
  const { res, data } = await rawFetch(path, { method, body, headers });
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, "세션이 만료되었습니다. 다시 로그인해 주세요.", data);
    throw new ApiError(res.status, pickError(data, res.status), data);
  }
  return data;
}
async function adminAction(action, payload = {}) {
  const data = await api("/functions/v1/admin-actions", { method: "POST", body: { action, ...payload } });
  if (!data || data.ok !== true) {
    throw new ApiError(400, (data && data.message) || "요청을 처리하지 못했습니다.", data);
  }
  return data.data;
}
async function fetchAdminProfile(accessToken, userId) {
  const { res, data } = await rawFetch(
    `/rest/v1/profiles?select=id,role,display_name,email&id=eq.${encodeURIComponent(userId)}&limit=1`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!res.ok) throw new ApiError(res.status, pickError(data, res.status), data);
  return Array.isArray(data) ? data[0] : data;
}

// ---------------------------------------------------------------------
// 세션
// ---------------------------------------------------------------------
function saveSession(session) {
  state.session = session;
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(session)); } catch { /* ignore */ }
}
function clearSession() {
  state.session = null;
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}
function readSession() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    return s && s.access_token && s.user ? s : null;
  } catch { return null; }
}

async function login(email, password) {
  const { res, data } = await rawFetch("/auth/v1/token?grant_type=password", {
    method: "POST", body: { email, password },
  });
  if (!res.ok) {
    const msg = pickError(data, res.status);
    throw new ApiError(res.status, /invalid/i.test(msg) ? "이메일 또는 비밀번호가 올바르지 않습니다." : msg, data);
  }
  if (!data || !data.access_token || !data.user) throw new ApiError(500, "로그인 응답이 올바르지 않습니다.");
  const profile = await fetchAdminProfile(data.access_token, data.user.id);
  if (!profile || profile.role !== "admin") {
    try { await rawFetch("/auth/v1/logout", { method: "POST", headers: { Authorization: `Bearer ${data.access_token}` } }); } catch { /* ignore */ }
    throw new ApiError(403, "관리자 권한(role = 'admin')이 있는 계정만 로그인할 수 있습니다.");
  }
  saveSession({
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    expires_at: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000,
    user: {
      id: data.user.id,
      email: profile.email || data.user.email || email,
      name: profile.display_name || data.user.email || email,
    },
  });
  return state.session;
}

async function restoreSession(saved) {
  let accessToken = saved.access_token;
  if (Date.now() >= (saved.expires_at || 0)) {
    if (!saved.refresh_token) throw new ApiError(401, "세션이 만료되었습니다.");
    const { res, data } = await rawFetch("/auth/v1/token?grant_type=refresh_token", {
      method: "POST", body: { refresh_token: saved.refresh_token },
    });
    if (!res.ok || !data?.access_token) throw new ApiError(401, "세션을 갱신하지 못했습니다.");
    accessToken = data.access_token;
    saved = {
      ...saved,
      access_token: data.access_token,
      refresh_token: data.refresh_token || saved.refresh_token,
      expires_at: Date.now() + (Number(data.expires_in || 3600) - 60) * 1000,
    };
  }
  const profile = await fetchAdminProfile(accessToken, saved.user.id);
  if (!profile || profile.role !== "admin") throw new ApiError(403, "관리자 권한이 없습니다.");
  saved.user = { ...saved.user, name: profile.display_name || saved.user.name, email: profile.email || saved.user.email };
  saveSession(saved);
  return saved;
}

async function logout() {
  const token = state.session?.access_token;
  clearSession();
  if (token) {
    try { await rawFetch("/auth/v1/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } }); } catch { /* ignore */ }
  }
  showLogin();
}

// ---------------------------------------------------------------------
// 화면 전환
// ---------------------------------------------------------------------
function showLogin() {
  els.appView.classList.add("hidden");
  els.setPasswordView.classList.add("hidden");
  els.loginView.classList.remove("hidden");
  els.loginError.classList.add("hidden");
  els.loginPassword.value = "";
  try {
    const notice = sessionStorage.getItem("solarbridge_admin_login_notice");
    if (notice) {
      sessionStorage.removeItem("solarbridge_admin_login_notice");
      showLoginNotice(notice, "success");
    }
    const prefill = sessionStorage.getItem("solarbridge_admin_prefill_email");
    if (prefill) {
      sessionStorage.removeItem("solarbridge_admin_prefill_email");
      if (!els.loginEmail.value) els.loginEmail.value = prefill;
    }
  } catch { /* ignore */ }
  setTimeout(() => els.loginEmail.focus(), 30);
}

// ---------------------------------------------------------------------
// 비밀번호 재설정 (재설정 메일 링크의 #access_token=…&type=recovery 처리 · 메일 요청)
// ---------------------------------------------------------------------
function readHashParams() {
  const raw = window.location.hash.replace(/^#/, "");
  return new URLSearchParams(raw);
}
function clearUrlHash() {
  if (!window.location.hash) return;
  try { window.history.replaceState(null, "", window.location.pathname + window.location.search); }
  catch { window.location.hash = ""; }
}
function showLoginNotice(message, kind) {
  els.loginNotice.textContent = message;
  els.loginNotice.classList.remove("form-error", "form-success", "hidden");
  els.loginNotice.classList.add(kind === "error" ? "form-error" : "form-success");
}
function showSetPasswordView() {
  els.loginView.classList.add("hidden");
  els.setPasswordView.classList.remove("hidden");
  setTimeout(() => els.newPassword.focus(), 30);
}
async function submitNewPassword(password) {
  const { res, data } = await rawFetch("/auth/v1/user", {
    method: "PUT",
    body: { password },
    headers: { Authorization: `Bearer ${state.recoveryToken}` },
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      throw new ApiError(res.status, "재설정 링크가 만료되었거나 이미 사용되었습니다. 로그인 화면에서 재설정 메일을 다시 요청해 주세요.", data);
    }
    throw new ApiError(res.status, pickError(data, res.status), data);
  }
  return data;
}
async function requestResetEmail(email) {
  const redirectTo = window.location.origin + window.location.pathname;
  const { res, data } = await rawFetch("/auth/v1/recover", {
    method: "POST",
    body: { email, redirect_to: redirectTo },
  });
  if (!res.ok) throw new ApiError(res.status, pickError(data, res.status), data);
  return true;
}
function showApp() {
  els.loginView.classList.add("hidden");
  els.appView.classList.remove("hidden");
  els.meLabel.textContent = `${state.session.user.name} · ${state.session.user.email}`;
  renderTabs();
  renderOverview();
  switchTab(state.tab, true);
  loadOverview();
}

function renderTabs() {
  els.tabs.innerHTML = TABS.map((t) => {
    const count = t.id === "docs" ? state.overview.pendingDocs : t.id === "reports" ? state.overview.pendingReports : 0;
    const sel = state.tab === t.id;
    return `<button class="tab" role="tab" data-tab="${t.id}" aria-selected="${sel}">
      <span aria-hidden="true">${t.icon}</span>${esc(t.label)}${count > 0 ? `<span class="badge-count">${count}</span>` : ""}
    </button>`;
  }).join("");
  els.tabs.querySelectorAll("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });
}

function renderOverview() {
  const o = state.overview;
  const cards = [
    { key: "pendingDocs", label: "서류 검토 대기", value: o.pendingDocs, unit: "건", sub: "", cls: o.pendingDocs > 0 ? "alert clickable" : "clickable", tab: "docs" },
    { key: "pendingReports", label: "신고 처리 대기", value: o.pendingReports, unit: "건", sub: "", cls: o.pendingReports > 0 ? "alert clickable" : "clickable", tab: "reports" },
    { key: "members", label: "전체 회원", value: o.members, unit: "명", sub: "", cls: "clickable", tab: "members" },
    { key: "activeListings", label: "노출 중 매물", value: o.activeListings, unit: "건", sub: `전체 ${fmtNum(o.totalListings)}건`, cls: "highlight clickable", tab: "listings" },
  ];
  els.overview.innerHTML = cards.map((c) => `
    <div class="stat ${c.cls}" data-goto="${c.tab}" role="button" tabindex="0">
      <div class="k">${esc(c.label)}</div>
      <div class="v">${fmtNum(c.value)}<small>${esc(c.unit)}</small></div>
      ${c.sub ? `<div class="s">${esc(c.sub)}</div>` : ""}
    </div>`).join("");
  els.overview.querySelectorAll("[data-goto]").forEach((el) => {
    el.addEventListener("click", () => switchTab(el.dataset.goto));
  });
}

async function loadOverview() {
  try {
    state.overview = await adminAction("overview");
    renderOverview();
    renderTabs();
  } catch (e) {
    handleError(e);
  }
}

function switchTab(tabId, force = false) {
  if (!TABS.some((t) => t.id === tabId)) return;
  const changed = state.tab !== tabId;
  state.tab = tabId;
  renderTabs();
  if (changed || force) loadTab(tabId);
}

function loadTab(tabId) {
  const t = TABS.find((x) => x.id === tabId);
  els.panelTitle.textContent = t.title;
  els.panelDesc.textContent = t.desc;
  if (tabId === "docs") return loadDocs();
  if (tabId === "reports") return loadReports();
  if (tabId === "members") return loadMembers();
  if (tabId === "listings") return loadListings();
}

function setLoading() {
  els.panelToolbar.innerHTML = "";
  els.panelContent.innerHTML = `<div class="loading">불러오는 중…</div>`;
}
function showPanelError(e) {
  els.panelContent.innerHTML = `<div class="empty"><strong>불러오지 못했습니다</strong>${esc(e.message || "잠시 후 다시 시도해 주세요.")}</div>`;
}

function handleError(e) {
  if (e instanceof ApiError && e.status === 401) {
    clearSession();
    toast(e.message || "세션이 만료되었습니다");
    showLogin();
    return;
  }
  toast(e.message || "처리 중 오류가 발생했습니다");
}

// ---------------------------------------------------------------------
// 1) 서류 검토
// ---------------------------------------------------------------------
async function loadDocs() {
  setLoading();
  try {
    const status = state.filter.docStatus;
    const data = await adminAction("documents.list", status ? { status } : {});
    state.data.docs = data.documents || [];
    state.loaded.docs = true;
    renderDocs();
  } catch (e) { showPanelError(e); handleError(e); }
}

function renderDocs() {
  const chips = [["pending", "검토 대기"], ["approved", "승인"], ["rejected", "반려"], ["", "전체"]];
  els.panelToolbar.innerHTML = `
    <div class="chip-group" role="group" aria-label="검토 상태 필터">
      ${chips.map(([v, label]) => `<button class="chip" data-doc-status="${v}" aria-pressed="${state.filter.docStatus === v}">${label}</button>`).join("")}
    </div>
    <span class="spacer"></span>
    <span class="result-count">${fmtNum(state.data.docs.length)}건</span>`;
  els.panelToolbar.querySelectorAll("[data-doc-status]").forEach((chip) => {
    chip.addEventListener("click", () => { state.filter.docStatus = chip.dataset.docStatus; loadDocs(); });
  });

  if (!state.data.docs.length) {
    els.panelContent.innerHTML = `<div class="empty"><strong>표시할 서류가 없습니다</strong>${state.filter.docStatus === "pending" ? "검토 대기 중인 서류가 없습니다." : "다른 상태를 선택해 보세요."}</div>`;
    return;
  }

  const rows = state.data.docs.map((d) => {
    const st = DOC_STATUS[d.review_status] || { label: d.review_status, cls: "badge-gray" };
    const l = d.listing || {};
    const seller = d.seller || {};
    return `<tr data-doc-id="${esc(d.id)}">
      <td class="cell-main" data-label="매물"><div class="cell">
        <div class="cell-title">${esc(l.title || "매물 정보 없음")}</div>
        <div class="cell-sub">${esc([l.region, l.city].filter(Boolean).join(" "))}${l.capacity_kw ? ` · ${fmtNum(l.capacity_kw)}kW` : ""} · ${listingStatusBadge(l.status)}</div>
      </div></td>
      <td data-label="매도자"><div class="cell">
        <div class="cell-strong">${esc(seller.display_name || l.seller_name || "-")}</div>
        <div class="cell-sub">${esc(seller.email || "")}</div>
      </div></td>
      <td data-label="서류"><div class="cell">
        <div class="cell-strong">${esc(d.doc_type || "첨부 서류")}</div>
        <div class="cell-sub">${esc(d.file_name || "-")}</div>
      </div></td>
      <td data-label="검토 상태"><div class="cell">${badge(st.label, st.cls)}${d.review_note ? `<div class="cell-sub">${esc(d.review_note)}</div>` : ""}</div></td>
      <td data-label="등록일"><div class="cell cell-muted">${esc(fmtDate(d.created_at))}</div></td>
      <td class="cell-actions" data-label="작업"><div class="cell actions">
        <button class="btn btn-soft btn-small" data-doc-action="preview" ${d.previewUrl ? "" : "disabled"}>미리보기</button>
        ${d.review_status !== "approved" ? `<button class="btn btn-ok btn-small" data-doc-action="approve">승인</button>` : ""}
        ${d.review_status !== "rejected" ? `<button class="btn btn-danger btn-small" data-doc-action="reject">반려</button>` : ""}
      </div></td>
    </tr>`;
  }).join("");

  els.panelContent.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>매물</th><th>매도자</th><th>서류</th><th>검토 상태</th><th>등록일</th><th>작업</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;

  els.panelContent.querySelectorAll("[data-doc-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const docId = btn.closest("tr").dataset.docId;
      const doc = state.data.docs.find((x) => x.id === docId);
      if (!doc) return;
      const act = btn.dataset.docAction;
      if (act === "preview") { if (doc.previewUrl) window.open(doc.previewUrl, "_blank", "noopener"); return; }
      const decision = act === "approve" ? "approved" : "rejected";
      const l = doc.listing || {};
      openModal({
        title: decision === "approved" ? "서류 승인" : "서류 반려",
        body: `
          <div class="summary-box">
            <strong>${esc(l.title || "매물")}</strong><br/>
            ${esc(doc.doc_type || "첨부 서류")} · ${esc(doc.file_name || "-")}
          </div>
          <div class="field">
            <label for="doc-review-note">검토 메모 ${decision === "approved" ? "(선택)" : "(선택 — 매도자에게 표시됩니다)"}</label>
            <textarea id="doc-review-note" placeholder="${decision === "approved" ? "예: 원본 확인 완료" : "예: 사업자등록증 사본이 흐려 식별이 어렵습니다. 다시 첨부해 주세요."}"></textarea>
          </div>`,
        confirmLabel: decision === "approved" ? "승인" : "반려",
        confirmClass: decision === "approved" ? "btn-ok" : "btn-danger",
        onConfirm: async () => {
          await adminAction("documents.review", {
            documentId: doc.id, decision, note: document.getElementById("doc-review-note").value.trim() || undefined,
          });
          toast(decision === "approved" ? "서류를 승인했습니다" : "서류를 반려했습니다");
          await loadOverview();
          await loadDocs();
        },
      });
    });
  });
}

// ---------------------------------------------------------------------
// 2) 신고 처리
// ---------------------------------------------------------------------
async function loadReports() {
  setLoading();
  try {
    const status = state.filter.reportStatus;
    const data = await adminAction("reports.list", status ? { status } : {});
    state.data.reports = data.reports || [];
    state.loaded.reports = true;
    renderReports();
  } catch (e) { showPanelError(e); handleError(e); }
}

function renderReports() {
  const chips = [["pending", "대기"], ["resolved", "처리완료"], ["dismissed", "기각"], ["", "전체"]];
  els.panelToolbar.innerHTML = `
    <div class="chip-group" role="group" aria-label="신고 상태 필터">
      ${chips.map(([v, label]) => `<button class="chip" data-report-status="${v}" aria-pressed="${state.filter.reportStatus === v}">${label}</button>`).join("")}
    </div>
    <span class="spacer"></span>
    <span class="result-count">${fmtNum(state.data.reports.length)}건</span>`;
  els.panelToolbar.querySelectorAll("[data-report-status]").forEach((chip) => {
    chip.addEventListener("click", () => { state.filter.reportStatus = chip.dataset.reportStatus; loadReports(); });
  });

  if (!state.data.reports.length) {
    els.panelContent.innerHTML = `<div class="empty"><strong>표시할 신고가 없습니다</strong>${state.filter.reportStatus === "pending" ? "처리 대기 중인 신고가 없습니다." : "다른 상태를 선택해 보세요."}</div>`;
    return;
  }

  const rows = state.data.reports.map((r) => {
    const st = REPORT_STATUS[r.status] || { label: r.status, cls: "badge-gray" };
    const l = r.listing || {};
    const reporter = r.reporter || {};
    return `<tr data-report-id="${esc(r.id)}">
      <td class="cell-main" data-label="매물"><div class="cell">
        <div class="cell-title">${esc(l.title || "매물 정보 없음")}</div>
        <div class="cell-sub">${esc([l.region, l.city].filter(Boolean).join(" "))} · ${l.capacity_kw ? `${fmtNum(l.capacity_kw)}kW · ` : ""}${listingStatusBadge(l.status)} · 신고 누적 ${fmtNum(l.report_count || 0)}건</div>
      </div></td>
      <td data-label="신고자"><div class="cell">
        <div class="cell-strong">${esc(reporter.display_name || "-")}</div>
        <div class="cell-sub">${esc(reporter.email || "")}</div>
      </div></td>
      <td data-label="사유"><div class="cell">${badge(REPORT_REASON[r.reason] || r.reason, "badge-amber")}</div></td>
      <td data-label="내용"><div class="cell">${esc(r.detail || "-")}</div></td>
      <td data-label="접수일"><div class="cell cell-muted">${esc(fmtDate(r.created_at))}</div></td>
      <td data-label="상태"><div class="cell">${badge(st.label, st.cls)}${r.resolution_note ? `<div class="cell-sub">${esc(r.resolution_note)}</div>` : ""}</div></td>
      <td class="cell-actions" data-label="작업"><div class="cell actions">
        ${r.status === "pending" ? `
          <button class="btn btn-primary btn-small" data-report-action="resolve">처리</button>
          <button class="btn btn-soft btn-small" data-report-action="dismiss">기각</button>` : `<span class="cell-muted">처리됨</span>`}
      </div></td>
    </tr>`;
  }).join("");

  els.panelContent.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>매물</th><th>신고자</th><th>사유</th><th>내용</th><th>접수일</th><th>상태</th><th>작업</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;

  els.panelContent.querySelectorAll("[data-report-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const reportId = btn.closest("tr").dataset.reportId;
      const report = state.data.reports.find((x) => x.id === reportId);
      if (!report) return;
      const l = report.listing || {};
      if (btn.dataset.reportAction === "resolve") {
        openModal({
          title: "신고 처리",
          body: `
            <div class="summary-box">
              <strong>${esc(l.title || "매물")}</strong><br/>
              ${esc(REPORT_REASON[report.reason] || report.reason)} · ${esc(report.detail || "내용 없음")}
            </div>
            <div class="field">
              <label for="report-listing-status">매물 조치</label>
              <select id="report-listing-status">
                <option value="">매물 상태 변경 없음</option>
                <option value="hidden">숨김 (비공개 처리)</option>
                <option value="rejected">반려</option>
                <option value="sold">판매완료</option>
                <option value="active">노출 (정상)</option>
              </select>
            </div>
            <div class="field">
              <label for="report-note">처리 메모 (선택)</label>
              <textarea id="report-note" placeholder="예: 허위 매물로 확인되어 숨김 처리했습니다."></textarea>
            </div>`,
          confirmLabel: "신고 처리",
          confirmClass: "btn-primary",
          onConfirm: async () => {
            const listingStatus = document.getElementById("report-listing-status").value || undefined;
            await adminAction("reports.resolve", {
              reportId: report.id, decision: "resolved",
              note: document.getElementById("report-note").value.trim() || undefined,
              listingStatus,
            });
            toast("신고를 처리했습니다");
            await loadOverview();
            await loadReports();
          },
        });
      } else {
        openModal({
          title: "신고 기각",
          body: `
            <div class="summary-box"><strong>${esc(l.title || "매물")}</strong><br/>${esc(REPORT_REASON[report.reason] || report.reason)} · ${esc(report.detail || "내용 없음")}</div>
            <div class="field"><label for="report-note">기각 사유 (선택)</label><textarea id="report-note" placeholder="예: 문제가 확인되지 않았습니다."></textarea></div>`,
          confirmLabel: "기각",
          confirmClass: "btn-danger",
          onConfirm: async () => {
            await adminAction("reports.resolve", {
              reportId: report.id, decision: "dismissed",
              note: document.getElementById("report-note").value.trim() || undefined,
            });
            toast("신고를 기각했습니다");
            await loadOverview();
            await loadReports();
          },
        });
      }
    });
  });
}

// ---------------------------------------------------------------------
// 3) 회원 · 포인트 관리
// ---------------------------------------------------------------------
async function loadMembers() {
  setLoading();
  try {
    const q = state.filter.memberQuery.trim();
    const data = await adminAction("members.list", q ? { query: q, limit: 100 } : { limit: 100 });
    state.data.members = data.members || [];
    state.loaded.members = true;
    renderMembers();
  } catch (e) { showPanelError(e); handleError(e); }
}

function renderMembers() {
  els.panelToolbar.innerHTML = `
    <input id="member-search" type="search" placeholder="이름 · 이메일 검색" value="${esc(state.filter.memberQuery)}" aria-label="회원 검색" />
    <button class="btn btn-primary btn-small" id="member-search-btn" type="button">검색</button>
    <span class="spacer"></span>
    <span class="result-count">${fmtNum(state.data.members.length)}명</span>`;
  const doSearch = () => { state.filter.memberQuery = $("member-search").value; loadMembers(); };
  $("member-search-btn").addEventListener("click", doSearch);
  $("member-search").addEventListener("keydown", (ev) => { if (ev.key === "Enter") doSearch(); });

  if (!state.data.members.length) {
    els.panelContent.innerHTML = `<div class="empty"><strong>회원이 없습니다</strong>${state.filter.memberQuery ? "다른 검색어로 찾아보세요." : ""}</div>`;
    return;
  }

  const rows = state.data.members.map((m) => {
    const provider = (m.provider || "").toLowerCase();
    const providerBadge = provider === "kakao" ? badge("카카오", "badge-amber") : badge("Google", "badge-blue");
    const roleBadge = m.role === "admin" ? badge("관리자", "badge-red") : badge("일반", "badge-gray");
    return `<tr data-member-id="${esc(m.id)}">
      <td class="cell-main" data-label="회원"><div class="cell">
        <div class="cell-title">${esc(m.display_name || "이름 없음")}</div>
        <div class="cell-sub">${esc(m.email || "-")}</div>
      </div></td>
      <td data-label="로그인"><div class="cell">${providerBadge} ${roleBadge}</div></td>
      <td data-label="보유 포인트"><div class="cell cell-num">${fmtNum(m.points_balance)} P</div></td>
      <td data-label="무료 열람"><div class="cell cell-muted">${fmtNum(m.free_phone_views_used)} / 3회 사용</div></td>
      <td data-label="가입일"><div class="cell cell-muted">${esc(fmtDate(m.created_at))}</div></td>
      <td class="cell-actions" data-label="작업"><div class="cell actions">
        <button class="btn btn-primary btn-small" data-member-action="points">포인트 조정</button>
        <button class="btn btn-soft btn-small" data-member-action="ledger">원장 보기</button>
      </div></td>
    </tr>`;
  }).join("");

  els.panelContent.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>회원</th><th>로그인</th><th>보유 포인트</th><th>무료 열람</th><th>가입일</th><th>작업</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;

  els.panelContent.querySelectorAll("[data-member-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const memberId = btn.closest("tr").dataset.memberId;
      const m = state.data.members.find((x) => x.id === memberId);
      if (!m) return;
      if (btn.dataset.memberAction === "points") openAdjustPointsModal(m);
      else openLedgerModal(m);
    });
  });
}

function openAdjustPointsModal(m) {
  openModal({
    title: "포인트 수동 조정",
    body: `
      <div class="summary-box">
        <strong>${esc(m.display_name || "회원")}</strong> · ${esc(m.email || "")}<br/>
        현재 보유 포인트: <strong>${fmtNum(m.points_balance)} P</strong>
      </div>
      <div class="field">
        <label for="adjust-delta">변동 포인트 (지급은 양수, 차감은 음수)</label>
        <input id="adjust-delta" type="number" inputmode="numeric" step="1" placeholder="예: 500 또는 -300" />
        <div class="quick-amounts">
          ${[100, 300, 500, 1000].map((v) => `<button type="button" class="chip" data-quick="${v}">+${v}</button>`).join("")}
          <button type="button" class="chip" data-quick="-100">-100</button>
          <button type="button" class="chip" data-quick="-300">-300</button>
        </div>
      </div>
      <div class="field">
        <label for="adjust-memo">메모 (원장에 기록됩니다)</label>
        <input id="adjust-memo" type="text" maxlength="200" placeholder="예: 서비스 장애 보상 지급" />
      </div>
      <p class="hint">차감은 보유 포인트를 넘을 수 없습니다. 모든 변동은 point_ledger 에 관리자 계정과 함께 기록됩니다.</p>`,
    confirmLabel: "조정 반영",
    confirmClass: "btn-primary",
    onConfirm: async () => {
      const delta = Number(document.getElementById("adjust-delta").value);
      if (!Number.isInteger(delta) || delta === 0) throw new Error("변동 포인트를 0이 아닌 정수로 입력해 주세요.");
      const memo = document.getElementById("adjust-memo").value.trim();
      const res = await adminAction("members.adjustPoints", { userId: m.id, delta, memo: memo || undefined });
      toast(`${m.display_name || "회원"} 포인트 ${delta > 0 ? "+" : ""}${fmtNum(delta)}P 반영 (보유 ${fmtNum(res.balance)}P)`);
      await loadMembers();
    },
  });
  document.querySelectorAll("#modal-body [data-quick]").forEach((chip) => {
    chip.addEventListener("click", () => { document.getElementById("adjust-delta").value = chip.dataset.quick; });
  });
}

async function openLedgerModal(m) {
  openModal({
    title: `${m.display_name || "회원"} 포인트 원장`,
    body: `<div class="loading">원장을 불러오는 중…</div>`,
    confirmLabel: null,
  });
  try {
    const data = await adminAction("members.ledger", { userId: m.id, limit: 100 });
    const ledger = data.ledger || [];
    const body = ledger.length
      ? `<div class="summary-box"><strong>${esc(m.display_name || "회원")}</strong> · ${esc(m.email || "")} · 현재 <strong>${fmtNum(m.points_balance)} P</strong><br/>최근 ${fmtNum(ledger.length)}건</div>
         <table class="mini-table"><thead><tr><th>일시</th><th>변동</th><th>잔액</th><th>사유</th></tr></thead><tbody>
         ${ledger.map((e) => `<tr>
            <td class="cell-muted">${esc(fmtDate(e.created_at))}</td>
            <td class="num ${e.delta >= 0 ? "plus" : "minus"}">${e.delta > 0 ? "+" : ""}${fmtNum(e.delta)}P</td>
            <td class="num">${fmtNum(e.balance_after)}P</td>
            <td>${esc(LEDGER_REASON[e.reason] || e.reason)}${e.memo ? `<div class="cell-sub">${esc(e.memo)}</div>` : ""}</td>
         </tr>`).join("")}
         </tbody></table>`
      : `<div class="empty"><strong>원장 기록이 없습니다</strong>아직 포인트 변동 내역이 없습니다.</div>`;
    els.modalBody.innerHTML = body;
  } catch (e) {
    els.modalBody.innerHTML = `<div class="empty"><strong>원장을 불러오지 못했습니다</strong>${esc(e.message || "")}</div>`;
  }
}

// ---------------------------------------------------------------------
// 4) 매물 관리
// ---------------------------------------------------------------------
async function loadListings() {
  setLoading();
  try {
    const payload = { limit: 300 };
    if (state.filter.listingStatus) payload.status = state.filter.listingStatus;
    if (state.filter.listingQuery.trim()) payload.query = state.filter.listingQuery.trim();
    const data = await adminAction("listings.list", payload);
    state.data.listings = data.listings || [];
    state.loaded.listings = true;
    renderListings();
  } catch (e) { showPanelError(e); handleError(e); }
}

function renderListings() {
  els.panelToolbar.innerHTML = `
    <select id="listing-status-filter" aria-label="매물 상태 필터">
      <option value="">전체 상태</option>
      ${Object.entries(LISTING_STATUS).map(([k, v]) => `<option value="${k}" ${state.filter.listingStatus === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}
    </select>
    <input id="listing-search" type="search" placeholder="매물명 · 지역 검색" value="${esc(state.filter.listingQuery)}" aria-label="매물 검색" />
    <button class="btn btn-primary btn-small" id="listing-search-btn" type="button">검색</button>
    <span class="spacer"></span>
    <span class="result-count">${fmtNum(state.data.listings.length)}건</span>`;
  $("listing-status-filter").addEventListener("change", (ev) => { state.filter.listingStatus = ev.target.value; loadListings(); });
  const doSearch = () => { state.filter.listingQuery = $("listing-search").value; loadListings(); };
  $("listing-search-btn").addEventListener("click", doSearch);
  $("listing-search").addEventListener("keydown", (ev) => { if (ev.key === "Enter") doSearch(); });

  if (!state.data.listings.length) {
    els.panelContent.innerHTML = `<div class="empty"><strong>표시할 매물이 없습니다</strong>필터나 검색어를 바꿔 보세요.</div>`;
    return;
  }

  const rows = state.data.listings.map((l) => {
    const seller = l.seller || {};
    return `<tr data-listing-id="${esc(l.id)}">
      <td class="cell-main" data-label="매물"><div class="cell">
        <div class="cell-title">${esc(l.title || "제목 없음")}</div>
        <div class="cell-sub">${esc([l.region, l.city].filter(Boolean).join(" "))} · ${fmtNum(l.capacity_kw)}kW${l.legacy_id ? ` · ${esc(l.legacy_id)}` : ""}</div>
      </div></td>
      <td data-label="매도자"><div class="cell">
        <div class="cell-strong">${esc(seller.display_name || l.seller_name || "-")}</div>
        <div class="cell-sub">${esc(seller.email || "")}</div>
      </div></td>
      <td data-label="매매가"><div class="cell cell-num">${esc(fmtWon(l.price))}</div></td>
      <td data-label="상태"><div class="cell">${listingStatusBadge(l.status)}${l.status_reason ? `<div class="cell-sub">${esc(l.status_reason)}</div>` : ""}</div></td>
      <td data-label="신고"><div class="cell ${Number(l.report_count) > 0 ? "cell-strong" : "cell-muted"}">${fmtNum(l.report_count || 0)}건</div></td>
      <td data-label="최근 수정"><div class="cell cell-muted">${esc(fmtDate(l.updated_at || l.created_at))}</div></td>
      <td class="cell-actions" data-label="작업"><div class="cell actions">
        ${l.status !== "hidden" ? `<button class="btn btn-soft btn-small" data-listing-action="hide">숨김</button>` : ""}
        ${l.status === "hidden" || l.status === "rejected" ? `<button class="btn btn-ok btn-small" data-listing-action="activate">노출</button>` : ""}
        <button class="btn btn-primary btn-small" data-listing-action="change">상태 변경</button>
      </div></td>
    </tr>`;
  }).join("");

  els.panelContent.innerHTML = `<div class="table-wrap"><table class="table">
    <thead><tr><th>매물</th><th>매도자</th><th>매매가</th><th>상태</th><th>신고</th><th>최근 수정</th><th>작업</th></tr></thead>
    <tbody>${rows}</tbody></table></div>`;

  els.panelContent.querySelectorAll("[data-listing-action]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const listingId = btn.closest("tr").dataset.listingId;
      const l = state.data.listings.find((x) => x.id === listingId);
      if (!l) return;
      const act = btn.dataset.listingAction;
      if (act === "hide" || act === "activate") {
        const status = act === "hide" ? "hidden" : "active";
        openModal({
          title: act === "hide" ? "매물 숨김" : "매물 노출",
          body: `<div class="summary-box"><strong>${esc(l.title || "매물")}</strong><br/>현재 상태: ${listingStatusBadge(l.status)}</div>
            <p>${act === "hide" ? "숨김 처리하면 매수자 목록·지도에서 즉시 사라집니다." : "매물을 다시 노출 상태로 되돌립니다."}</p>
            <div class="field"><label for="listing-reason">사유 (선택)</label><input id="listing-reason" type="text" maxlength="200" placeholder="${act === "hide" ? "예: 허위 매물 신고 확인" : "예: 재검토 후 노출"}" /></div>`,
          confirmLabel: act === "hide" ? "숨김 처리" : "노출 처리",
          confirmClass: act === "hide" ? "btn-danger" : "btn-ok",
          onConfirm: async () => {
            await adminAction("listings.setStatus", { listingId: l.id, status, reason: document.getElementById("listing-reason").value.trim() || undefined });
            toast(act === "hide" ? "매물을 숨김 처리했습니다" : "매물을 노출 처리했습니다");
            await loadOverview();
            await loadListings();
          },
        });
        return;
      }
      openModal({
        title: "매물 상태 변경",
        body: `<div class="summary-box"><strong>${esc(l.title || "매물")}</strong><br/>현재 상태: ${listingStatusBadge(l.status)}</div>
          <div class="field"><label for="listing-new-status">변경할 상태</label>
            <select id="listing-new-status">
              ${Object.entries(LISTING_STATUS).map(([k, v]) => `<option value="${k}" ${l.status === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label for="listing-reason">사유 (선택)</label><input id="listing-reason" type="text" maxlength="200" placeholder="예: 판매 완료" /></div>`,
        confirmLabel: "상태 변경",
        confirmClass: "btn-primary",
        onConfirm: async () => {
          const status = document.getElementById("listing-new-status").value;
          await adminAction("listings.setStatus", { listingId: l.id, status, reason: document.getElementById("listing-reason").value.trim() || undefined });
          toast(`매물 상태를 '${(LISTING_STATUS[status] || {}).label || status}'(으)로 변경했습니다`);
          await loadOverview();
          await loadListings();
        },
      });
    });
  });
}

// ---------------------------------------------------------------------
// 모달
// ---------------------------------------------------------------------
let modalOnConfirm = null;

function openModal({ title, body, confirmLabel = null, confirmClass = "btn-primary", cancelLabel = "취소", onConfirm = null }) {
  els.modalTitle.textContent = title;
  els.modalBody.innerHTML = body;
  els.modalError.classList.add("hidden");
  els.modalActions.innerHTML = "";
  modalOnConfirm = onConfirm;

  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.className = "btn btn-soft";
  cancel.textContent = onConfirm ? cancelLabel : (cancelLabel === "취소" ? "닫기" : cancelLabel);
  cancel.addEventListener("click", closeModal);
  els.modalActions.appendChild(cancel);

  if (onConfirm && confirmLabel) {
    const confirm = document.createElement("button");
    confirm.type = "button";
    confirm.id = "modal-confirm";
    confirm.className = `btn ${confirmClass}`;
    confirm.textContent = confirmLabel;
    confirm.addEventListener("click", async () => {
      if (!modalOnConfirm) return;
      els.modalError.classList.add("hidden");
      confirm.disabled = true;
      try {
        await modalOnConfirm();
        closeModal();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) { closeModal(); handleError(e); return; }
        els.modalError.textContent = e.message || "처리 중 오류가 발생했습니다";
        els.modalError.classList.remove("hidden");
      } finally {
        confirm.disabled = false;
      }
    });
    els.modalActions.appendChild(confirm);
  }
  els.modal.classList.remove("hidden");
}

function closeModal() {
  els.modal.classList.add("hidden");
  modalOnConfirm = null;
}

// ---------------------------------------------------------------------
// 부트스트랩
// ---------------------------------------------------------------------
function bindGlobal() {
  els.loginView = $("login-view");
  els.appView = $("app-view");
  els.loginForm = $("login-form");
  els.loginEmail = $("login-email");
  els.loginPassword = $("login-password");
  els.loginError = $("login-error");
  els.loginNotice = $("login-notice");
  els.loginSubmit = $("login-submit");
  els.forgotBtn = $("forgot-btn");
  els.resetForm = $("reset-request-form");
  els.resetEmail = $("reset-email");
  els.resetRequestError = $("reset-request-error");
  els.resetRequestDone = $("reset-request-done");
  els.resetSubmit = $("reset-request-submit");
  els.setPasswordView = $("set-password-view");
  els.setPasswordForm = $("set-password-form");
  els.newPassword = $("new-password");
  els.newPasswordConfirm = $("new-password-confirm");
  els.setPasswordError = $("set-password-error");
  els.setPasswordSubmit = $("set-password-submit");
  els.setPasswordDone = $("set-password-done");
  els.setPasswordDoneLink = $("set-password-done-link");
  els.configMissing = $("config-missing");
  els.meLabel = $("me-label");
  els.logoutBtn = $("logout-btn");
  els.overview = $("overview");
  els.tabs = $("tabs");
  els.panelTitle = $("panel-title");
  els.panelDesc = $("panel-desc");
  els.panelToolbar = $("panel-toolbar");
  els.panelContent = $("panel-content");
  els.refreshBtn = $("refresh-btn");
  els.modal = $("modal");
  els.modalTitle = $("modal-title");
  els.modalBody = $("modal-body");
  els.modalError = $("modal-error");
  els.modalActions = $("modal-actions");
  els.modalClose = $("modal-close");
  els.toast = $("toast");

  els.loginForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    els.loginError.classList.add("hidden");
    const email = els.loginEmail.value.trim();
    const password = els.loginPassword.value;
    if (!email || !password) {
      els.loginError.textContent = "이메일과 비밀번호를 입력해 주세요.";
      els.loginError.classList.remove("hidden");
      return;
    }
    els.loginSubmit.disabled = true;
    els.loginSubmit.textContent = "로그인 중…";
    try {
      await login(email, password);
      showApp();
    } catch (e) {
      els.loginError.textContent = e.message || "로그인에 실패했습니다.";
      els.loginError.classList.remove("hidden");
    } finally {
      els.loginSubmit.disabled = false;
      els.loginSubmit.textContent = "관리자로 로그인";
    }
  });

  els.logoutBtn.addEventListener("click", logout);

  els.forgotBtn.addEventListener("click", () => {
    els.resetForm.classList.toggle("hidden");
    if (!els.resetForm.classList.contains("hidden")) {
      els.resetRequestError.classList.add("hidden");
      els.resetRequestDone.classList.add("hidden");
      if (!els.resetEmail.value) els.resetEmail.value = els.loginEmail.value.trim();
      setTimeout(() => els.resetEmail.focus(), 30);
    }
  });

  els.resetForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    els.resetRequestError.classList.add("hidden");
    els.resetRequestDone.classList.add("hidden");
    const email = els.resetEmail.value.trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      els.resetRequestError.textContent = "가입한 관리자 이메일을 입력해 주세요.";
      els.resetRequestError.classList.remove("hidden");
      return;
    }
    els.resetSubmit.disabled = true;
    els.resetSubmit.textContent = "메일 보내는 중…";
    try {
      await requestResetEmail(email);
      els.resetRequestDone.textContent = "비밀번호 재설정 메일을 보냈습니다. 메일함(스팸함 포함)에서 링크를 눌러 새 비밀번호를 설정하세요.";
      els.resetRequestDone.classList.remove("hidden");
    } catch (e) {
      els.resetRequestError.textContent = e.message || "재설정 메일을 보내지 못했습니다.";
      els.resetRequestError.classList.remove("hidden");
    } finally {
      els.resetSubmit.disabled = false;
      els.resetSubmit.textContent = "재설정 메일 받기";
    }
  });

  els.setPasswordForm.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    els.setPasswordError.classList.add("hidden");
    const pw = els.newPassword.value;
    const pw2 = els.newPasswordConfirm.value;
    if (pw.length < 8) {
      els.setPasswordError.textContent = "비밀번호는 8자 이상이어야 합니다.";
      els.setPasswordError.classList.remove("hidden");
      return;
    }
    if (pw !== pw2) {
      els.setPasswordError.textContent = "두 비밀번호가 서로 다릅니다. 다시 입력해 주세요.";
      els.setPasswordError.classList.remove("hidden");
      return;
    }
    els.setPasswordSubmit.disabled = true;
    els.setPasswordSubmit.textContent = "설정 중…";
    try {
      const data = await submitNewPassword(pw);
      state.recoveryToken = null;
      clearUrlHash();
      els.setPasswordForm.classList.add("hidden");
      els.newPassword.value = "";
      els.newPasswordConfirm.value = "";
      els.setPasswordDone.textContent = "비밀번호가 설정되었습니다. 아래 버튼을 눌러 관리자 로그인 화면에서 새 비밀번호로 로그인하세요.";
      els.setPasswordDone.classList.remove("hidden");
      els.setPasswordDoneLink.classList.remove("hidden");
      try {
        sessionStorage.setItem("solarbridge_admin_login_notice", "비밀번호가 설정되었습니다. 새 비밀번호로 로그인해 주세요.");
        if (data && data.email) sessionStorage.setItem("solarbridge_admin_prefill_email", data.email);
      } catch { /* ignore */ }
    } catch (e) {
      els.setPasswordError.textContent = e.message || "비밀번호를 설정하지 못했습니다.";
      els.setPasswordError.classList.remove("hidden");
    } finally {
      els.setPasswordSubmit.disabled = false;
      els.setPasswordSubmit.textContent = "비밀번호 설정";
    }
  });

  els.modalClose.addEventListener("click", closeModal);
  els.modal.addEventListener("click", (ev) => { if (ev.target === els.modal) closeModal(); });
  document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && !els.modal.classList.contains("hidden")) closeModal(); });
  els.refreshBtn.addEventListener("click", async () => {
    await loadOverview();
    await loadTab(state.tab);
  });
}

async function boot() {
  bindGlobal();
  if (!configOk()) {
    els.configMissing.classList.remove("hidden");
    els.loginSubmit.disabled = true;
    return;
  }
  const hash = readHashParams();
  if (hash.get("type") === "recovery" && hash.get("access_token")) {
    state.recoveryToken = hash.get("access_token");
    clearUrlHash();
    showSetPasswordView();
    return;
  }
  if (hash.get("error") || hash.get("error_code")) {
    clearUrlHash();
    showLogin();
    showLoginNotice("재설정 메일 링크가 만료되었거나 이미 사용되었습니다. 아래에서 재설정 메일을 다시 요청해 주세요.", "error");
    return;
  }
  const saved = readSession();
  if (saved) {
    try {
      await restoreSession(saved);
      showApp();
      return;
    } catch {
      clearSession();
    }
  }
  showLogin();
}

boot();
