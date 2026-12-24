/*
 * 모두의 채팅 (Modu Chat) — 관리자 웹 콘솔 (admin-console/js/app.js)
 *
 *  - 순수 정적 HTML/JS/CSS (외부 CDN·빌드 없음, GitHub Pages 그대로 배포 가능)
 *  - 이중 모드: DEMO/MOCK(기본, 오프라인) ↔ LIVE(Supabase Auth 이메일+비밀번호 로그인 →
 *    admin_users 활성 관리자 확인 후 진입)
 *  - 운영 기능: 대시보드 KPI · 회원/인증 관리(8종 액션) · 신고 관리(+판단 자료: 대화 맥락,
 *    당사자 요약, 피신고자 누적 신고·제재 이력, 열람 감사 로그) · 포인트 내역 · 감사 로그(CSV)
 *  - service_role JWT 가드: config.js(resolve/saveSettings) + supabase-admin-client.js(createClient) +
 *    로그인/설정 화면에서 즉시 거부.
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var REASON_LABEL = (global.ModuAdminMock && global.ModuAdminMock.REASON_LABEL) || {};
  var TX_LABEL = (global.ModuAdminMock && global.ModuAdminMock.TX_TYPE_LABEL) || {};
  var VERIFY_LABEL = (global.ModuAdminMock && global.ModuAdminMock.VERIFY_LABEL) || {};
  var REPORT_STATUS_LABEL = { open: '대기', reviewing: '검토 중', resolved: '조치 완료', dismissed: '기각' };
  var SANCTION_LABEL = { warning: '경고', suspend: '정지', ban: '영구 정지', restore: '해제' };
  var ROLE_LABEL = { owner: '소유자(owner)', admin: '관리자(admin)', moderator: '운영자(moderator)' };
  var GENDER_LABEL = { male: '남성', female: '여성' };
  var ACTION_LABEL = {
    admin_set_verification: '인증 상태 변경',
    admin_mark_phone_verified: '휴대폰 인증 처리',
    admin_suspend_user: '회원 정지',
    admin_reinstate_user: '회원 정지 해제',
    admin_resolve_report: '신고 처리',
    admin_adjust_points: '포인트 조정',
    view_report_context: '신고 대화 원문 열람',
    view_user_chat_precheck: '사전 채팅 조회(열람)'
  };

  var state = {
    config: null,
    client: null,
    api: null,
    mode: 'demo',
    admin: null,
    view: 'dashboard',
    loading: false,
    loginError: '',
    settingsMessage: '',
    toast: '',
    modal: null,
    data: { kpi: null, members: null, reports: null, points: null, audit: null, admins: null, recentAudit: null, pendingPreview: null },
    detail: null,
    detailRooms: null,
    reportDetail: null,
    precheck: null,
    filters: {
      members: { search: '', status: '', gender: '', region: '', verified: '' },
      reports: { status: '' },
      points: { search: '', tx_type: '' },
      audit: { admin_id: '', action: '', target_table: '', target_id: '', from: '', to: '' }
    },
    lastCsv: '',
    lastCsvCount: 0,
    lastAuditItems: []
  };

  var toastTimer = null;

  /* ---------------- helpers ---------------- */
  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function fmtDate(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var t = new Date(d.getTime() + 9 * 3600000);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate()) + ' ' + pad2(t.getUTCHours()) + ':' + pad2(t.getUTCMinutes());
  }
  function fmtDateOnly(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso);
    var t = new Date(d.getTime() + 9 * 3600000);
    return t.getUTCFullYear() + '-' + pad2(t.getUTCMonth() + 1) + '-' + pad2(t.getUTCDate());
  }
  function num(n) { return Number(n || 0).toLocaleString('ko-KR'); }
  function $(sel) { return doc.querySelector(sel); }
  function val(id) { var el = doc.getElementById(id); return el ? String(el.value == null ? '' : el.value) : ''; }

  function showToast(msg) {
    state.toast = msg;
    var root = doc.getElementById('toast-root');
    if (root) root.textContent = msg;
    if (toastTimer) { try { clearTimeout(toastTimer); } catch (e) {} }
    toastTimer = setTimeout(function () { state.toast = ''; var r = doc.getElementById('toast-root'); if (r) r.textContent = ''; }, 4000);
    if (toastTimer && toastTimer.unref) toastTimer.unref();
  }

  /* ---------------- data adapters ---------------- */
  function createMockApi() {
    return global.ModuAdminMock.createApi();
  }

  function normalize(res) {
    if (!res) return { data: null, error: { code: 'EMPTY_RESPONSE', message: '응답이 없습니다.' } };
    if (res.error) return { data: null, error: res.error };
    return { data: res.data, error: null };
  }

  function createLiveApi(client, cfg) {
    function rpc(name, args) { return client.rpc(name, args).then(normalize); }
    function edge(action, payload) {
      return client.functions.invoke('admin-verify-user', { body: Object.assign({ action: action }, payload || {}) })
        .then(function (r) {
          if (r.error) return { data: null, error: r.error };
          var body = r.data || {};
          return { data: body.result !== undefined ? body.result : body, error: null };
        });
    }
    function writeAction(edgeAction, edgePayload, rpcName, rpcArgs) {
      if (cfg.USE_EDGE_FUNCTIONS) return edge(edgeAction, edgePayload);
      return rpc(rpcName, rpcArgs);
    }
    return {
      getDashboardKpi: function () { return rpc('admin_get_dashboard_kpi', {}); },
      listPending: function () { return rpc('admin_list_members', { p_verified: 'awaiting', p_limit: 100, p_offset: 0 }); },
      listMembers: function (f) {
        f = f || {};
        return rpc('admin_list_members', {
          p_search: f.search || null, p_status: f.status || null, p_gender: f.gender || null,
          p_region: f.region || null, p_verified: f.verified || null,
          p_limit: f.limit || 50, p_offset: f.offset || 0
        });
      },
      getMember: function (id) { return rpc('admin_get_member', { p_user_id: id }); },
      listReports: function (status, limit, offset) {
        return rpc('admin_list_reports', { p_status: status || null, p_limit: limit || 50, p_offset: offset || 0 });
      },
      getReportContext: function (reportId, before, after) {
        return rpc('admin_get_report_context', { p_report_id: reportId, p_before: before || 15, p_after: after || 15 });
      },
      listPointTransactions: function (f) {
        f = f || {};
        return rpc('admin_list_point_transactions', {
          p_user_id: f.user_id || null, p_search: f.search || null, p_tx_type: f.tx_type || null,
          p_from: f.from || null, p_to: f.to || null, p_limit: f.limit || 50, p_offset: f.offset || 0
        });
      },
      listAuditLog: function (f) {
        f = f || {};
        return rpc('admin_list_audit_log', {
          p_admin_id: f.admin_id || null, p_action: f.action || null, p_target_table: f.target_table || null,
          p_target_id: f.target_id || null, p_from: f.from || null, p_to: f.to || null,
          p_limit: f.limit || 50, p_offset: f.offset || 0
        });
      },
      listAdmins: function () { return rpc('admin_list_admins', {}); },
      listUserRooms: function (userId) { return rpc('admin_list_user_rooms', { p_user_id: userId }); },
      getRoomMessages: function (roomId, reason, targetUserId, limit) {
        return rpc('admin_get_room_messages', {
          p_room_id: roomId, p_reason: reason, p_limit: limit || 50,
          p_target_user_id: targetUserId || null
        });
      },
      setVerification: function (userId, status, method, note) {
        return writeAction('set_verification', { userId: userId, status: status, method: method, note: note },
          'admin_set_verification', { p_user_id: userId, p_status: status, p_method: method || 'admin', p_note: note || null });
      },
      /* verify_phone 은 휴대폰 원문 → HMAC 해시 계산(PHONE_HASH_PEPPER) 때문에 항상 Edge Function 경유 */
      verifyPhone: function (userId) { return edge('verify_phone', { userId: userId }); },
      suspend: function (userId, days, reason) {
        return writeAction('suspend', { userId: userId, days: Number(days) || 0, reason: reason },
          'admin_suspend_user', { p_user_id: userId, p_suspend_days: Number(days) || 0, p_reason: reason });
      },
      reinstate: function (userId, reason) {
        return writeAction('reinstate', { userId: userId, reason: reason || null },
          'admin_reinstate_user', { p_user_id: userId, p_reason: reason || null });
      },
      resolveReport: function (reportId, closeStatus, note, sanction, suspendDays) {
        return writeAction('resolve_report', {
          reportId: reportId, closeStatus: closeStatus, note: note || null,
          sanction: sanction || null, suspendDays: suspendDays == null ? null : Number(suspendDays)
        }, 'admin_resolve_report', {
          p_report_id: reportId, p_close_status: closeStatus, p_note: note || null,
          p_sanction: sanction || null, p_suspend_days: suspendDays == null ? null : Number(suspendDays)
        });
      },
      adjustPoints: function (userId, delta, memo) {
        return writeAction('adjust_points', { userId: userId, delta: Number(delta), memo: memo },
          'admin_adjust_points', { p_user_id: userId, p_delta: Number(delta), p_memo: memo });
      }
    };
  }

  /* ---------------- boot ---------------- */
  function resolveConfig() {
    state.config = global.AdminConfig.resolve();
    state.mode = state.config.mode;
    return state.config;
  }

  function bootDemo() {
    state.client = null;
    state.api = createMockApi();
    state.admin = { user_id: 'demo-admin', email: 'demo@local.invalid', display_name: 'DEMO 관리자', role: 'owner' };
    state.loginError = '';
    state.view = 'dashboard';
    state.modal = null;
    state.detail = null;
    state.reportDetail = null;
    state.ai = null;
    enterConsole();
  }

  function bootLive() {
    var cfg = state.config;
    var keyCheck = global.AdminConfig.checkAnonKey(cfg.SUPABASE_ANON_KEY);
    if (!keyCheck.ok) {
      /* service_role 등 위험 키는 클라이언트 생성 전에 차단 */
      state.loginError = global.AdminConfig.REASON_MESSAGE[keyCheck.reason] || 'Anon Key 가 올바르지 않습니다.';
      state.mode = 'demo';
      state.client = null;
      state.api = createMockApi();
      state.admin = { user_id: 'demo-admin', email: 'demo@local.invalid', display_name: 'DEMO 관리자', role: 'owner' };
      enterConsole();
      return;
    }
    try {
      state.client = global.ModuAdminSupabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
    } catch (e) {
      state.loginError = (e && e.code === 'service_role_key_forbidden')
        ? global.AdminConfig.REASON_MESSAGE.service_role_key_forbidden
        : ('클라이언트 생성 실패: ' + (e && e.message ? e.message : e));
      state.client = null;
      state.api = createMockApi();
      render();
      return;
    }
    state.api = createLiveApi(state.client, cfg);
    state.admin = null;
    state.loginError = '';
    state.loading = true;
    render();
    state.client.auth.getSession().then(function (r) {
      state.loading = false;
      if (r && r.data && r.data.session) return verifyAdminSession();
      render();
      return null;
    }).catch(function (e) {
      state.loading = false;
      state.loginError = '세션 확인 실패: ' + (e && e.message ? e.message : e);
      render();
    });
  }

  function verifyAdminSession() {
    if (!state.client) return Promise.resolve();
    return state.client.auth.getUser().then(function (r) {
      var user = r && r.data ? r.data.user : null;
      if (!user) {
        state.admin = null;
        state.loginError = '로그인이 필요합니다.';
        render();
        return null;
      }
      return state.client.from('admin_users').select('role, display_name, is_active').eq('user_id', user.id).maybeSingle()
        .then(function (q) {
          if (q.error) {
            state.loginError = '관리자 정보를 확인하지 못했습니다: ' + q.error.message;
            render();
            return null;
          }
          if (!q.data || q.data.is_active !== true) {
            return state.client.auth.signOut().then(function () {
              state.admin = null;
              state.loginError = '이 계정은 관리자 권한이 없습니다. (admin_users 미등록 또는 비활성) 접근이 차단되었습니다.';
              render();
            });
          }
          state.admin = {
            user_id: user.id,
            email: user.email || '',
            display_name: q.data.display_name || user.email || '관리자',
            role: q.data.role
          };
          state.loginError = '';
          enterConsole();
          return null;
        });
    }).catch(function (e) {
      state.loginError = '로그인 확인 실패: ' + (e && e.message ? e.message : e);
      render();
    });
  }

  function enterConsole() {
    state.view = 'dashboard';
    state.modal = null;
    loadView();
  }

  function init() {
    resolveConfig();
    if (state.config.isLive) bootLive();
    else bootDemo();
  }

  /* ---------------- loading ---------------- */
  function loadView() {
    if (!state.api) return Promise.resolve();
    state.loading = true;
    render();
    var p;
    if (state.view === 'dashboard') {
      p = Promise.all([
        state.api.getDashboardKpi(),
        state.api.listAuditLog({ limit: 5, offset: 0 }),
        state.api.listMembers({ verified: 'awaiting', limit: 5, offset: 0 })
      ]).then(function (rs) {
        if (rs[0].error) return failLoad(rs[0].error);
        state.data.kpi = rs[0].data;
        state.data.recentAudit = rs[1].error ? { items: [] } : rs[1].data;
        state.data.pendingPreview = rs[2].error ? { items: [] } : rs[2].data;
      });
    } else if (state.view === 'members') {
      p = Promise.all([
        state.api.listMembers(Object.assign({ limit: 50, offset: 0 }, state.filters.members)),
        state.api.listAdmins()
      ]).then(function (rs) {
        if (rs[0].error) return failLoad(rs[0].error);
        state.data.members = rs[0].data;
        state.data.admins = rs[1].error ? { items: [] } : rs[1].data;
      });
    } else if (state.view === 'reports') {
      p = state.api.listReports(state.filters.reports.status, 50, 0).then(function (r) {
        if (r.error) return failLoad(r.error);
        state.data.reports = r.data;
      });
    } else if (state.view === 'points') {
      p = state.api.listPointTransactions(Object.assign({ limit: 50, offset: 0 }, state.filters.points)).then(function (r) {
        if (r.error) return failLoad(r.error);
        state.data.points = r.data;
      });
    } else if (state.view === 'audit') {
      p = Promise.all([
        state.api.listAuditLog(Object.assign({ limit: 50, offset: 0 }, auditRange())),
        state.api.listAdmins()
      ]).then(function (rs) {
        if (rs[0].error) return failLoad(rs[0].error);
        state.data.audit = rs[0].data;
        state.lastAuditItems = (rs[0].data && rs[0].data.items) || [];
        state.data.admins = rs[1].error ? { items: [] } : rs[1].data;
      });
    } else {
      p = Promise.resolve();
    }
    return p.catch(function (e) {
      state.loading = false;
      showToast('조회 실패: ' + (e && e.message ? e.message : e));
      render();
    }).then(function () {
      state.loading = false;
      render();
    });
  }

  function failLoad(err) {
    state.loading = false;
    state.loadError = (err && err.message) || '조회 중 오류가 발생했습니다.';
    showToast('조회 실패: ' + state.loadError);
    render();
  }

  /* ---------------- actions ---------------- */
  function memberFilterFromDom() {
    return {
      search: val('member-search').trim(), status: val('member-status'), gender: val('member-gender'),
      region: val('member-region'), verified: val('member-verified')
    };
  }
  function auditRange() {
    var f = state.filters.audit;
    var out = { admin_id: f.admin_id || '', action: f.action || '', target_table: f.target_table || '', target_id: f.target_id || '', from: '', to: '' };
    if (f.from) { var d1 = new Date(f.from + 'T00:00:00+09:00'); if (!isNaN(d1.getTime())) out.from = d1.toISOString(); }
    if (f.to) { var d2 = new Date(f.to + 'T23:59:59.999+09:00'); if (!isNaN(d2.getTime())) out.to = d2.toISOString(); }
    return out;
  }
  function auditFilterFromDom() {
    return {
      admin_id: val('audit-admin'), action: val('audit-action'), target_table: val('audit-target-table'),
      target_id: val('audit-target-id').trim(), from: val('audit-from'), to: val('audit-to')
    };
  }

  function handleAction(action, el, ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    switch (action) {
      case 'nav':
        state.view = el.getAttribute('data-view') || 'dashboard';
        state.modal = null;
        state.loadError = '';
        loadView(); break;
      case 'refresh':
        loadView(); break;
      case 'open-settings':
        state.settingsMessage = '';
        state.modal = { type: 'settings', error: '' };
        renderModal(); break;
      case 'close-modal':
        state.modal = null;
        renderModal(); break;
      case 'save-settings': {
        var url = val('cfg-url'); var key = val('cfg-key');
        var res = global.AdminConfig.saveSettings(url, key, { APP_ENV: 'prod', USE_EDGE_FUNCTIONS: (function () { var el2 = doc.getElementById('cfg-edge'); return !!(el2 && el2.checked); })() });
        if (!res.ok) {
          state.modal = { type: 'settings', error: res.message, code: res.code };
          renderModal();
          return;
        }
        state.settingsMessage = res.message;
        resolveConfig();
        state.modal = null;
        if (state.config.isLive) bootLive(); else bootDemo();
        break;
      }
      case 'reset-config':
        global.AdminConfig.clearSaved();
        state.settingsMessage = '저장된 설정을 지우고 DEMO/MOCK 모드로 전환했습니다.';
        resolveConfig();
        state.modal = null;
        bootDemo();
        break;
      case 'logout':
        if (!state.client) { bootDemo(); break; }
        state.loading = true; render();
        state.client.auth.signOut().then(function () {
          state.loading = false; state.admin = null; state.loginError = '';
          render();
        });
        break;
      case 'login': doLogin(); break;
      case 'member-search':
        state.filters.members = memberFilterFromDom();
        loadView(); break;
      case 'member-reset':
        state.filters.members = { search: '', status: '', gender: '', region: '', verified: '' };
        loadView(); break;
      case 'member-detail':
        openMemberDetail(el.getAttribute('data-id')); break;
      case 'precheck-room':
        state.modal = { type: 'precheck-form', memberId: el.getAttribute('data-user-id'), roomId: el.getAttribute('data-room-id'), peerNickname: el.getAttribute('data-peer') || '', error: '' };
        renderModal(); break;
      case 'submit-precheck':
        submitPrecheck(); break;
      case 'member-op':
        state.modal = { type: 'member-op', op: el.getAttribute('data-op'), memberId: el.getAttribute('data-id'), error: '' };
        renderModal(); break;
      case 'submit-member-op':
        submitMemberOp(); break;
      case 'report-search':
        state.filters.reports.status = val('report-status');
        loadView(); break;
      case 'report-detail':
        openReportDetail(el.getAttribute('data-id')); break;
      case 'submit-resolve':
        submitResolve(); break;
      case 'audit-json': {
        var id = el.getAttribute('data-id');
        var item = null;
        for (var i = 0; i < state.lastAuditItems.length; i++) if (String(state.lastAuditItems[i].id) === String(id)) item = state.lastAuditItems[i];
        state.modal = { type: 'audit-json', item: item };
        renderModal(); break;
      }
      case 'audit-search':
        state.filters.audit = auditFilterFromDom();
        loadView(); break;
      case 'audit-reset':
        state.filters.audit = { admin_id: '', action: '', target_table: '', target_id: '', from: '', to: '' };
        loadView(); break;
      case 'audit-csv':
        doAuditCsv(); break;
      case 'point-search':
        state.filters.points = { search: val('point-search').trim(), tx_type: val('point-type') };
        loadView(); break;
      case 'point-reset':
        state.filters.points = { search: '', tx_type: '' };
        loadView(); break;
      default:
        break;
    }
  }

  function doLogin() {
    if (!state.client) return;
    var cfg = state.config;
    var keyCheck = global.AdminConfig.checkAnonKey(cfg.SUPABASE_ANON_KEY);
    if (!keyCheck.ok) {
      state.loginError = global.AdminConfig.REASON_MESSAGE[keyCheck.reason] || 'Anon Key 가 올바르지 않습니다.';
      render();
      return;
    }
    var email = val('login-email').trim();
    var pw = val('login-password');
    if (!email || !pw) { state.loginError = '이메일과 비밀번호를 입력해 주세요.'; render(); return; }
    state.loading = true; state.loginError = ''; render();
    state.client.auth.signInWithPassword(email, pw).then(function (r) {
      if (r.error) {
        state.loading = false;
        var code = String(r.error.code || '');
        var msg = r.error.message || '';
        if (/invalid login credentials|invalid_grant/i.test(code + ' ' + msg)) state.loginError = '이메일 또는 비밀번호가 올바르지 않습니다.';
        else state.loginError = '로그인 실패: ' + msg;
        render();
        return null;
      }
      return verifyAdminSession();
    }).catch(function (e) {
      state.loading = false;
      state.loginError = '로그인 실패: ' + (e && e.message ? e.message : e);
      render();
    });
  }

  function openMemberDetail(id) {
    state.modal = { type: 'member-detail', memberId: id, loading: true, error: '' };
    state.detail = null;
    state.detailRooms = null;
    renderModal();
    return Promise.all([state.api.getMember(id), state.api.listUserRooms(id)]).then(function (rs) {
      if (rs[0].error) {
        state.modal = { type: 'member-detail', memberId: id, loading: false, error: rs[0].error.message };
        renderModal();
        return;
      }
      state.detail = rs[0].data;
      state.detailRooms = rs[1].error ? { total: 0, items: [], error: rs[1].error.message } : rs[1].data;
      state.modal = { type: 'member-detail', memberId: id, loading: false, error: '' };
      renderModal();
    }).catch(function (e) {
      state.modal = { type: 'member-detail', memberId: id, loading: false, error: String(e && e.message ? e.message : e) };
      renderModal();
    });
  }

  /* 회원 상세 → 사전 채팅 조회: 사유 필수(공백 제외 5자 이상), UI 에서 먼저 차단 */
  function submitPrecheck() {
    var m = state.modal;
    if (!m || m.type !== 'precheck-form') return;
    var reason = val('precheck-reason').trim();
    if (reason.length < 5) {
      state.modal.error = '조회 사유는 공백 제외 5자 이상 입력해야 합니다. (사유가 감사 로그에 기록됩니다)';
      renderModal();
      return;
    }
    state.modal.error = '';
    state.api.getRoomMessages(m.roomId, reason, m.memberId, 50).then(function (r) {
      if (r.error) {
        state.modal.error = r.error.message || r.error.code || '채팅 기록 조회에 실패했습니다.';
        renderModal();
        return;
      }
      state.precheck = r.data;
      state.modal = { type: 'precheck-result', memberId: m.memberId, roomId: m.roomId, peerNickname: m.peerNickname, error: '' };
      renderModal();
      showToast('채팅 기록 ' + ((r.data && r.data.messages) ? r.data.messages.length : 0) + '건을 조회했습니다. 감사 로그(view_user_chat_precheck)에 기록되었습니다.');
    }).catch(function (e) {
      state.modal.error = String(e && e.message ? e.message : e);
      renderModal();
    });
  }

  function submitMemberOp() {
    var m = state.modal;
    if (!m || m.type !== 'member-op') return;
    var op = m.op; var id = m.memberId;
    var p;
    if (op === 'verification') {
      var status = val('act-status');
      var method = val('act-method');
      var note = val('act-note').trim();
      if (status === 'rejected' && !note) { state.modal.error = '반려 시 사유(note)를 입력해 주세요.'; renderModal(); return; }
      p = state.api.setVerification(id, status, method, note || null);
    } else if (op === 'verify-phone') {
      p = state.api.verifyPhone(id);
    } else if (op === 'suspend') {
      var days = val('act-days');
      var reason = val('act-reason').trim();
      if (!reason) { state.modal.error = '제재 사유를 입력해 주세요.'; renderModal(); return; }
      p = state.api.suspend(id, days === '' ? 0 : Number(days), reason);
    } else if (op === 'reinstate') {
      p = state.api.reinstate(id, val('act-reason').trim() || null);
    } else if (op === 'points') {
      var delta = Number(val('act-delta'));
      var memo = val('act-memo').trim();
      if (!delta || isNaN(delta)) { state.modal.error = '0이 아닌 포인트 증감값을 입력해 주세요.'; renderModal(); return; }
      if (!memo) { state.modal.error = '조정 사유를 입력해 주세요.'; renderModal(); return; }
      p = state.api.adjustPoints(id, Math.trunc(delta), memo);
    } else {
      return;
    }
    p.then(function (r) {
      if (r.error) {
        state.modal.error = r.error.message || r.error.code || '처리 중 오류가 발생했습니다.';
        renderModal();
        return;
      }
      state.modal = null;
      renderModal();
      var labels = { verification: '인증 상태를 변경했습니다.', 'verify-phone': '휴대폰 인증 처리를 완료했습니다.', suspend: '회원을 정지했습니다.', reinstate: '회원 정지를 해제했습니다.', points: '포인트를 조정했습니다.' };
      showToast(labels[op] || '처리 완료');
      loadView();
    }).catch(function (e) {
      state.modal.error = String(e && e.message ? e.message : e);
      renderModal();
    });
  }

  function openReportDetail(id) {
    state.modal = { type: 'report-detail', reportId: id, loading: true, error: '' };
    state.reportDetail = null;
    renderModal();
    return state.api.getReportContext(id, 15, 15).then(function (r) {
      if (r.error) {
        state.modal = { type: 'report-detail', reportId: id, loading: false, error: r.error.message };
        renderModal();
        return;
      }
      state.reportDetail = r.data;
      state.modal = { type: 'report-detail', reportId: id, loading: false, error: '' };
      renderModal();
    }).catch(function (e) {
      state.modal = { type: 'report-detail', reportId: id, loading: false, error: String(e && e.message ? e.message : e) };
      renderModal();
    });
  }

  function submitResolve() {
    var m = state.modal;
    if (!m || m.type !== 'report-detail') return;
    var closeStatus = val('resolve-status');
    var note = val('resolve-note').trim();
    var sanction = val('resolve-sanction');
    var daysRaw = val('resolve-days');
    var days = daysRaw === '' ? null : Number(daysRaw);
    if (sanction === 'suspend' && (!days || days <= 0)) { state.modal.error = '정지 기간(일)을 1 이상 입력해 주세요.'; renderModal(); return; }
    if (!sanction) sanction = null;
    state.api.resolveReport(m.reportId, closeStatus, note || null, sanction, days).then(function (r) {
      if (r.error) {
        state.modal.error = r.error.message || '신고 처리 중 오류가 발생했습니다.';
        renderModal();
        return;
      }
      state.modal = null;
      renderModal();
      showToast('신고를 처리했습니다. (' + (REPORT_STATUS_LABEL[closeStatus] || closeStatus) + (sanction ? ' · ' + (SANCTION_LABEL[sanction] || sanction) : '') + ')');
      loadView();
    }).catch(function (e) {
      state.modal.error = String(e && e.message ? e.message : e);
      renderModal();
    });
  }

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function doAuditCsv() {
    var f = Object.assign({ limit: 200, offset: 0 }, auditRange());
    return state.api.listAuditLog(f).then(function (r) {
      if (r.error) { showToast('CSV export 실패: ' + (r.error.message || r.error.code)); return state.lastCsv; }
      var items = (r.data && r.data.items) || [];
      var header = ['id', 'created_at', 'admin_id', 'admin_name', 'admin_role', 'action', 'target_table', 'target_id', 'meta_json'];
      var lines = [header.join(',')];
      items.forEach(function (a) {
        lines.push([
          csvCell(a.id), csvCell(a.created_at), csvCell(a.admin_id), csvCell(a.admin_name), csvCell(a.admin_role),
          csvCell(a.action), csvCell(a.target_table), csvCell(a.target_id), csvCell(JSON.stringify(a.meta == null ? {} : a.meta))
        ].join(','));
      });
      var csv = lines.join('\r\n');
      state.lastCsv = csv;
      state.lastCsvCount = items.length;
      var name = 'modu-chat-audit-log-' + new Date().toISOString().slice(0, 10) + '.csv';
      try {
        var blob = new global.Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
        if (global.URL && typeof global.URL.createObjectURL === 'function') {
          var url = global.URL.createObjectURL(blob);
          var a2 = doc.createElement('a');
          a2.href = url; a2.download = name;
          doc.body.appendChild(a2); a2.click(); a2.remove();
          setTimeout(function () { try { global.URL.revokeObjectURL(url); } catch (e) {} }, 1000);
        }
      } catch (e) { /* jsdom 등 다운로드 미지원 환경 — state.lastCsv 로 확인 */ }
      showToast('감사 로그 ' + items.length + '건을 CSV 로 내보냈습니다.');
      render();
      return csv;
    }).catch(function (e) {
      showToast('CSV export 실패: ' + (e && e.message ? e.message : e));
      return '';
    });
  }

  /* ---------------- rendering ---------------- */
  function modeBadgeHtml() {
    if (state.mode === 'live') return '<span id="mode-badge" class="badge badge-live">LIVE</span>';
    return '<span id="mode-badge" class="badge badge-demo">DEMO/MOCK</span>';
  }

  function render() {
    var app = doc.getElementById('app');
    if (!app) return;
    if (state.mode === 'live' && !state.admin) {
      app.innerHTML = renderLogin();
      renderToast();
      return;
    }
    if (!state.admin) {
      app.innerHTML = '<div class="boot" id="boot-screen">관리자 콘솔을 불러오는 중…</div>';
      return;
    }
    app.innerHTML = renderShell();
    renderToast();
  }

  function renderToast() {
    var root = doc.getElementById('toast-root');
    if (root) root.textContent = state.toast || '';
  }

  function renderLogin() {
    var cfg = state.config;
    return '' +
      '<div class="login-wrap">' +
      '  <div class="login-card">' +
      '    <div class="login-top"><h1>모두의 채팅 — 관리자 콘솔</h1>' + modeBadgeHtml() + '</div>' +
      '    <p class="login-desc">Supabase Auth 관리자 계정(이메일 + 비밀번호)으로 로그인하면 <code>admin_users</code> 활성 관리자 여부를 확인한 뒤 대시보드로 이동합니다.</p>' +
      '    <p class="hint">연결: <span id="login-target">' + esc(cfg.SUPABASE_URL || '') + '</span></p>' +
      (state.loginError ? '<div id="login-error" class="alert alert-error" role="alert">' + esc(state.loginError) + '</div>' : '<div id="login-error" class="alert alert-error" role="alert" hidden></div>') +
      '    <label for="login-email">관리자 이메일</label>' +
      '    <input id="login-email" type="email" autocomplete="username" placeholder="admin@example.com">' +
      '    <label for="login-password">비밀번호</label>' +
      '    <input id="login-password" type="password" autocomplete="current-password" placeholder="비밀번호">' +
      '    <div class="login-actions">' +
      '      <button type="button" class="btn btn-primary" id="login-submit" data-action="login"' + (state.loading ? ' disabled' : '') + '>' + (state.loading ? '확인 중…' : '로그인') + '</button>' +
      '      <button type="button" class="btn" data-action="open-settings">⚙ 설정</button>' +
      '    </div>' +
      '    <p class="hint small">관리자 계정이 아닌 일반 회원 계정으로 로그인하면 즉시 로그아웃되고 접근이 차단됩니다. service_role 키는 입력하지 마세요(즉시 거부).</p>' +
      '  </div>' +
      '</div>' + renderModalRoot();
  }

  function navBtn(view, label, badge) {
    var on = state.view === view ? ' on' : '';
    return '<button type="button" id="nav-' + view + '" class="nav-btn' + on + '" data-action="nav" data-view="' + view + '">' + label + (badge != null ? ' <span class="nav-count">' + esc(badge) + '</span>' : '') + '</button>';
  }

  function renderShell() {
    var kpi = state.data.kpi;
    var adminLabel = state.admin ? esc(state.admin.display_name || state.admin.email || '관리자') : '';
    var roleLabel = state.admin ? (ROLE_LABEL[state.admin.role] || state.admin.role) : '';
    var demoNote = state.mode === 'demo'
      ? '<span class="mode-note" id="mode-note">' + esc(state.config.reason === 'service_role_key_forbidden' ? 'service_role 키가 감지되어 차단됨 — DEMO/MOCK' : '오프라인 데모 데이터 · 설정에서 Supabase 연결') + '</span>'
      : '<span class="mode-note" id="mode-note">' + esc(state.config.SUPABASE_URL) + '</span>';
    return '' +
      '<header class="topbar">' +
      '  <div class="brand"><span class="brand-mark">🛡️</span><div><strong>모두의 채팅</strong><span>관리자 콘솔</span></div></div>' +
      '  <div class="topbar-mid">' + modeBadgeHtml() + demoNote + '</div>' +
      '  <div class="topbar-right">' +
      '    <span class="admin-who" id="admin-who">' + adminLabel + ' <em>' + esc(roleLabel) + '</em></span>' +
      '    <button type="button" class="btn btn-sm" id="btn-refresh" data-action="refresh">↻ 새로고침</button>' +
      '    <button type="button" class="btn btn-sm" id="btn-settings" data-action="open-settings">⚙ 설정</button>' +
      (state.mode === 'live' ? '    <button type="button" class="btn btn-sm" id="btn-logout" data-action="logout">로그아웃</button>' : '') +
      '  </div>' +
      '</header>' +
      '<div class="layout">' +
      '  <nav class="sidebar" aria-label="콘솔 메뉴">' +
      navBtn('dashboard', '📊 대시보드') +
      navBtn('members', '👥 회원·인증') +
      navBtn('reports', '🚨 신고 관리', kpi ? kpi.unresolved_reports : null) +
      navBtn('points', '💎 포인트 내역') +
      navBtn('audit', '📜 감사 로그') +
      '    <div class="sidebar-foot"><div class="hint small">8종 운영 액션:<br>인증 승인/반려 · 휴대폰 인증 · 정지 · 복구 · 포인트 조정 · 신고 조치/기각</div></div>' +
      '  </nav>' +
      '  <main id="view-root" class="main">' + renderView() + '</main>' +
      '</div>' +
      renderModalRoot();
  }

  function renderView() {
    if (state.loading) return '<div class="loading" id="loading">불러오는 중…</div>';
    if (state.view === 'dashboard') return renderDashboard();
    if (state.view === 'members') return renderMembers();
    if (state.view === 'reports') return renderReports();
    if (state.view === 'points') return renderPoints();
    if (state.view === 'audit') return renderAudit();
    return '';
  }

  function renderDashboard() {
    var k = state.data.kpi || {};
    var pending = (state.data.pendingPreview && state.data.pendingPreview.items) || [];
    var recent = (state.data.recentAudit && state.data.recentAudit.items) || [];
    var cards = [
      ['kpi-total-members', '전체 회원', num(k.total_members) + '명', '활성 ' + num(k.active_members) + '명 · 삭제요청 ' + num(k.deletion_requested) + '명'],
      ['kpi-pending', '승인 대기', num(k.pending_verification) + '명', 'pending + unverified'],
      ['kpi-verified', '인증 완료', num(k.verified_members) + '명', 'verification_status = verified'],
      ['kpi-suspended', '정지 회원', num(k.suspended_members) + '명', 'is_suspended = true'],
      ['kpi-open-reports', '미처리 신고', num(k.unresolved_reports) + '건', 'open + reviewing'],
      ['kpi-total-points', '총 유통 포인트', num(k.total_points) + 'P', '회원 잔액 합계']
    ];
    var html = '<section class="view-head"><h2>대시보드</h2><p class="sub">운영 현황 요약' + (k.generated_at ? ' · 기준 ' + esc(fmtDate(k.generated_at)) : '') + '</p></section>';
    html += '<div class="kpi-grid">';
    cards.forEach(function (c) {
      html += '<div class="kpi-card" id="' + c[0] + '"><div class="kpi-label">' + c[1] + '</div><div class="kpi-value">' + esc(c[2]) + '</div><div class="kpi-sub">' + esc(c[3]) + '</div></div>';
    });
    html += '</div>';
    html += '<div class="two-col">';
    html += '<section class="panel"><div class="panel-head"><h3>승인 대기 회원 (최근 5명)</h3><button type="button" class="btn btn-sm" data-action="nav" data-view="members">회원 관리 →</button></div>';
    if (!pending.length) html += '<p class="empty">승인 대기 회원이 없습니다.</p>';
    else {
      html += '<table class="table"><thead><tr><th>닉네임</th><th>성별</th><th>지역</th><th>인증</th><th>가입일</th><th></th></tr></thead><tbody>';
      pending.forEach(function (m) {
        html += '<tr data-member-id="' + esc(m.id) + '"><td>' + esc(m.nickname) + '</td><td>' + esc(GENDER_LABEL[m.gender] || m.gender) + '</td><td>' + esc((m.region || '') + ' ' + (m.area || '')) + '</td><td>' + badgeVerify(m.verification_status) + '</td><td>' + esc(fmtDateOnly(m.created_at)) + '</td><td><button type="button" class="btn btn-xs" data-action="member-detail" data-id="' + esc(m.id) + '">상세</button></td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</section>';
    html += '<section class="panel"><div class="panel-head"><h3>최근 감사 로그</h3><button type="button" class="btn btn-sm" data-action="nav" data-view="audit">감사 로그 →</button></div>';
    if (!recent.length) html += '<p class="empty">감사 로그가 없습니다.</p>';
    else {
      html += '<table class="table"><thead><tr><th>시각</th><th>관리자</th><th>액션</th><th>대상</th></tr></thead><tbody>';
      recent.forEach(function (a) {
        html += '<tr data-audit-id="' + esc(a.id) + '"><td>' + esc(fmtDate(a.created_at)) + '</td><td>' + esc(a.admin_name || '-') + '</td><td>' + esc(ACTION_LABEL[a.action] || a.action) + '</td><td class="mono">' + esc(String(a.target_table || '') + ':' + String(a.target_id || '')) + '</td></tr>';
      });
      html += '</tbody></table>';
    }
    html += '</section></div>';
    return html;
  }

  function badgeVerify(status) {
    return '<span class="tag tag-' + esc(status || 'none') + '">' + esc(VERIFY_LABEL[status] || status || '-') + '</span>';
  }
  function badgeReport(status) {
    return '<span class="tag tag-r-' + esc(status) + '">' + esc(REPORT_STATUS_LABEL[status] || status) + '</span>';
  }
  function selectHtml(id, options, selected, placeholder) {
    var html = '<select id="' + id + '">';
    options.forEach(function (o) {
      html += '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(selected == null ? '' : selected) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    });
    if (placeholder) html += '';
    return html + '</select>';
  }

  var REGION_OPTIONS = [['', '전체 지역'], ['서울', '서울'], ['경기', '경기'], ['인천', '인천'], ['부산', '부산'], ['대구', '대구'], ['광주', '광주'], ['대전', '대전'], ['울산', '울산'], ['세종', '세종'], ['강원', '강원'], ['충북', '충북'], ['충남', '충남'], ['전북', '전북'], ['전남', '전남'], ['경북', '경북'], ['경남', '경남'], ['제주', '제주']];

  function renderMembers() {
    var f = state.filters.members;
    var d = state.data.members || { total: 0, items: [] };
    var items = d.items || [];
    var html = '<section class="view-head"><h2>회원·인증 관리</h2><p class="sub">검색/필터 후 상세 모달에서 인증·휴대폰·정지·복구·포인트 조정을 수행합니다.</p></section>';
    html += '<div class="filter-bar">' +
      '<input id="member-search" type="search" placeholder="닉네임·지역·직업·회원 UUID" value="' + esc(f.search) + '">' +
      selectHtml('member-status', [['', '전체 상태'], ['active', '정상'], ['suspended', '정지'], ['deletion_requested', '삭제 요청']], f.status) +
      selectHtml('member-gender', [['', '전체 성별'], ['female', '여성'], ['male', '남성']], f.gender) +
      selectHtml('member-region', REGION_OPTIONS, f.region) +
      selectHtml('member-verified', [['', '전체 인증'], ['awaiting', '승인 대기(pending+unverified)'], ['pending', 'pending'], ['unverified', '미인증(unverified)'], ['verified', '인증 완료'], ['rejected', '인증 반려']], f.verified) +
      '<button type="button" class="btn btn-primary" id="member-search-btn" data-action="member-search">조회</button>' +
      '<button type="button" class="btn" id="member-reset-btn" data-action="member-reset">초기화</button>' +
      '</div>';
    html += '<p class="result-count" id="member-count">총 ' + num(d.total) + '명 · 표시 ' + items.length + '명</p>';
    html += '<table class="table" id="member-table"><thead><tr><th>닉네임</th><th>성별/나이</th><th>지역</th><th>인증</th><th>휴대폰</th><th class="num">포인트</th><th>계정 상태</th><th>가입일</th><th></th></tr></thead><tbody>';
    if (!items.length) html += '<tr><td colspan="9" class="empty">조건에 맞는 회원이 없습니다.</td></tr>';
    items.forEach(function (m) {
      var acct = m.deletion_requested_at ? '<span class="tag tag-deletion">삭제 요청</span>' : (m.is_suspended ? '<span class="tag tag-suspended">정지</span>' : '<span class="tag tag-active">정상</span>');
      html += '<tr data-member-id="' + esc(m.id) + '">' +
        '<td><strong>' + esc(m.nickname) + '</strong><div class="mono small">' + esc(m.id) + '</div></td>' +
        '<td>' + esc(GENDER_LABEL[m.gender] || m.gender) + ' · ' + esc(m.age) + '세</td>' +
        '<td>' + esc((m.region || '') + ' ' + (m.area || '')) + '</td>' +
        '<td>' + badgeVerify(m.verification_status) + '</td>' +
        '<td>' + (m.phone_verified ? '✔ 인증' : '미인증') + '</td>' +
        '<td class="num">' + esc(num(m.points_balance)) + 'P</td>' +
        '<td>' + acct + '</td>' +
        '<td>' + esc(fmtDateOnly(m.created_at)) + '</td>' +
        '<td><button type="button" class="btn btn-xs" data-action="member-detail" data-id="' + esc(m.id) + '">상세</button></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    return html;
  }

  function renderReports() {
    var f = state.filters.reports;
    var d = state.data.reports || { total: 0, items: [] };
    var items = d.items || [];
    var html = '<section class="view-head"><h2>신고 관리</h2><p class="sub">신고 상세에서 대화 맥락·당사자 요약·피신고자 누적 신고/제재 이력을 확인하고 조치 또는 기각합니다.</p></section>';
    html += '<div class="filter-bar">' +
      selectHtml('report-status', [['', '전체 상태'], ['open', '대기(open)'], ['reviewing', '검토 중(reviewing)'], ['resolved', '조치 완료(resolved)'], ['dismissed', '기각(dismissed)']], f.status) +
      '<button type="button" class="btn btn-primary" id="report-search-btn" data-action="report-search">조회</button>' +
      '</div>';
    html += '<p class="result-count" id="report-count">총 ' + num(d.total) + '건 · 표시 ' + items.length + '건</p>';
    html += '<table class="table" id="report-table"><thead><tr><th>접수</th><th>사유</th><th>신고자 → 피신고자</th><th>요약</th><th>상태</th><th></th></tr></thead><tbody>';
    if (!items.length) html += '<tr><td colspan="6" class="empty">조건에 맞는 신고가 없습니다.</td></tr>';
    items.forEach(function (r) {
      html += '<tr data-report-id="' + esc(r.id) + '">' +
        '<td>' + esc(fmtDate(r.created_at)) + '</td>' +
        '<td>' + esc(REASON_LABEL[r.reason] || r.reason) + '</td>' +
        '<td>' + esc(r.reporter_nickname || '-') + ' → <strong>' + esc(r.target_nickname || '-') + '</strong></td>' +
        '<td class="clip">' + esc(r.detail || r.message_body || '-') + '</td>' +
        '<td>' + badgeReport(r.status) + '</td>' +
        '<td><button type="button" class="btn btn-xs btn-primary" data-action="report-detail" data-id="' + esc(r.id) + '">상세·판단 자료</button></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    return html;
  }

  function renderPoints() {
    var f = state.filters.points;
    var d = state.data.points || { total: 0, items: [] };
    var items = d.items || [];
    var typeOptions = [['', '전체 유형']];
    Object.keys(TX_LABEL).forEach(function (k) { typeOptions.push([k, TX_LABEL[k] + ' (' + k + ')']); });
    var html = '<section class="view-head"><h2>포인트 내역</h2><p class="sub">point_ledger 원장을 회원(닉네임/UUID/메모)과 유형으로 조회합니다.</p></section>';
    html += '<div class="filter-bar">' +
      '<input id="point-search" type="search" placeholder="회원 닉네임·UUID·메모·참조 ID" value="' + esc(f.search) + '">' +
      selectHtml('point-type', typeOptions, f.tx_type) +
      '<button type="button" class="btn btn-primary" id="point-search-btn" data-action="point-search">조회</button>' +
      '<button type="button" class="btn" id="point-reset-btn" data-action="point-reset">초기화</button>' +
      '</div>';
    html += '<p class="result-count" id="point-count">총 ' + num(d.total) + '건 · 표시 ' + items.length + '건</p>';
    html += '<table class="table" id="point-table"><thead><tr><th>일시</th><th>회원</th><th>유형</th><th class="num">변동</th><th class="num">잔액</th><th>메모</th><th>처리자</th></tr></thead><tbody>';
    if (!items.length) html += '<tr><td colspan="7" class="empty">조건에 맞는 포인트 내역이 없습니다.</td></tr>';
    items.forEach(function (p) {
      var delta = Number(p.delta) || 0;
      html += '<tr data-point-id="' + esc(p.id) + '" data-tx-type="' + esc(p.tx_type) + '">' +
        '<td>' + esc(fmtDate(p.created_at)) + '</td>' +
        '<td>' + esc(p.nickname || '-') + '<div class="mono small">' + esc(p.user_id) + '</div></td>' +
        '<td>' + esc(TX_LABEL[p.tx_type] || p.tx_type) + '</td>' +
        '<td class="num ' + (delta >= 0 ? 'pos' : 'neg') + '">' + (delta >= 0 ? '+' : '') + esc(num(delta)) + 'P</td>' +
        '<td class="num">' + esc(num(p.balance_after)) + 'P</td>' +
        '<td class="clip">' + esc(p.memo || '-') + '</td>' +
        '<td>' + esc(p.admin_name || '-') + '</td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    return html;
  }

  function renderAudit() {
    var f = state.filters.audit;
    var d = state.data.audit || { total: 0, items: [] };
    var items = d.items || [];
    var admins = (state.data.admins && state.data.admins.items) || [];
    var adminOptions = [['', '전체 관리자']];
    admins.forEach(function (a) { adminOptions.push([a.user_id, (a.display_name || a.user_id) + ' (' + a.role + ')']); });
    var actionOptions = [['', '전체 액션']];
    Object.keys(ACTION_LABEL).forEach(function (k) { actionOptions.push([k, ACTION_LABEL[k] + ' (' + k + ')']); });
    var html = '<section class="view-head"><h2>감사 로그</h2><p class="sub">관리자·액션·대상·기간으로 조회하고 JSON 상세를 확인하거나 CSV 로 내보냅니다. <strong>view_report_context</strong> 는 관리자가 신고 대화 원문을 열람할 때마다 자동 기록됩니다.</p></section>';
    html += '<div class="filter-bar">' +
      selectHtml('audit-admin', adminOptions, f.admin_id) +
      selectHtml('audit-action', actionOptions, f.action) +
      selectHtml('audit-target-table', [['', '전체 대상'], ['profiles', 'profiles'], ['reports', 'reports']], f.target_table) +
      '<input id="audit-target-id" type="search" placeholder="대상 ID (UUID)" value="' + esc(f.target_id) + '">' +
      '<label class="inline-label">기간 <input id="audit-from" type="date" value="' + esc(f.from) + '"> ~ <input id="audit-to" type="date" value="' + esc(f.to) + '"></label>' +
      '<button type="button" class="btn btn-primary" id="audit-search-btn" data-action="audit-search">조회</button>' +
      '<button type="button" class="btn" id="audit-reset-btn" data-action="audit-reset">초기화</button>' +
      '<button type="button" class="btn" id="audit-csv-btn" data-action="audit-csv">⬇ CSV 내보내기</button>' +
      '</div>';
    html += '<p class="result-count" id="audit-count">총 ' + num(d.total) + '건 · 표시 ' + items.length + '건' + (state.lastCsvCount ? ' · CSV ' + state.lastCsvCount + '건' : '') + '</p>';
    html += '<table class="table" id="audit-table"><thead><tr><th>ID</th><th>일시</th><th>관리자</th><th>역할</th><th>액션</th><th>대상</th><th>요약</th><th></th></tr></thead><tbody>';
    if (!items.length) html += '<tr><td colspan="8" class="empty">조건에 맞는 감사 로그가 없습니다.</td></tr>';
    items.forEach(function (a) {
      var meta = a.meta || {};
      var summary = meta.note || meta.reason || meta.memo || (meta.close_status ? '상태=' + meta.close_status : '') || (meta.message_count != null ? '메시지 ' + meta.message_count + '건 열람' : '') || '-';
      html += '<tr data-audit-id="' + esc(a.id) + '" data-audit-action="' + esc(a.action) + '">' +
        '<td class="mono">' + esc(a.id) + '</td>' +
        '<td>' + esc(fmtDate(a.created_at)) + '</td>' +
        '<td>' + esc(a.admin_name || a.admin_id || '-') + '</td>' +
        '<td>' + esc(a.admin_role || '-') + '</td>' +
        '<td>' + esc(ACTION_LABEL[a.action] ? ACTION_LABEL[a.action] + ' ' : '') + '<span class="mono small">' + esc(a.action) + '</span></td>' +
        '<td class="mono small">' + esc(String(a.target_table || '') + ':' + String(a.target_id || '')) + '</td>' +
        '<td class="clip">' + esc(summary) + '</td>' +
        '<td><button type="button" class="btn btn-xs" data-action="audit-json" data-id="' + esc(a.id) + '">JSON</button></td>' +
        '</tr>';
    });
    html += '</tbody></table>';
    return html;
  }

  /* ---------------- modal ---------------- */
  function renderModalRoot() {
    var root = doc.getElementById('modal-root');
    if (!root) return '<div id="modal-root"></div>';
    return '<div id="modal-root">' + modalInner() + '</div>';
  }

  function modalInner() {
    var m = state.modal;
    if (!m) return '';
    if (m.type === 'settings') return renderSettingsModal(m);
    if (m.type === 'member-detail') return renderMemberDetailModal(m);
    if (m.type === 'member-op') return renderMemberOpModal(m);
    if (m.type === 'report-detail') return renderReportDetailModal(m);
    if (m.type === 'precheck-form') return renderPrecheckFormModal(m);
    if (m.type === 'precheck-result') return renderPrecheckResultModal(m);
    if (m.type === 'audit-json') return renderAuditJsonModal(m);
    return '';
  }

  function modalFrame(title, body, extraClass) {
    return '<div class="modal-backdrop" id="modal-backdrop"><div class="modal ' + (extraClass || '') + '" id="modal" role="dialog" aria-modal="true"><div class="modal-head"><h3 id="modal-title">' + esc(title) + '</h3><button type="button" class="btn btn-xs" data-action="close-modal" id="modal-close">✕ 닫기</button></div><div class="modal-body">' + body + '</div></div></div>';
  }

  function renderSettingsModal(m) {
    var saved = global.AdminConfig.loadSaved() || {};
    var url = saved.SUPABASE_URL || (state.config && state.config.SUPABASE_URL) || '';
    var key = saved.SUPABASE_ANON_KEY || '';
    var body = '' +
      '<p class="hint">Supabase 프로젝트 URL 과 <strong>anon public</strong> 키를 입력하면 LIVE 모드로 전환됩니다. 값은 이 브라우저의 <code>localStorage</code>(<code>modu_admin_console_config_v1</code>)에만 저장됩니다.</p>' +
      '<div class="alert alert-warn">⛔ <strong>service_role</strong> 키(비밀 키)는 절대 입력하지 마세요. JWT payload 의 role 이 <code>service_role</code> 이면 저장 즉시 거부합니다.</div>' +
      '<div id="settings-error" class="alert alert-error" role="alert"' + (m.error ? '' : ' hidden') + '>' + esc(m.error || '') + '</div>' +
      '<label for="cfg-url">Supabase URL</label>' +
      '<input id="cfg-url" type="url" placeholder="https://<project-ref>.supabase.co" value="' + esc(url) + '">' +
      '<p class="hint small">박순서님 실서버 프로젝트 참조: <code>ezlbstggstrdrsielmyj</code> → <code>https://ezlbstggstrdrsielmyj.supabase.co</code></p>' +
      '<label for="cfg-key">Supabase Anon Key (anon public)</label>' +
      '<textarea id="cfg-key" rows="3" spellcheck="false" placeholder="anon public 키 붙여넣기 (service_role 금지)">' + esc(key) + '</textarea>' +
      '<label class="checkline"><input id="cfg-edge" type="checkbox"' + (state.config && state.config.USE_EDGE_FUNCTIONS ? ' checked' : '') + '> 8종 쓰기 액션을 admin-verify-user Edge Function 경유로 호출 (기본: RPC 직접 호출, verify_phone 은 항상 Edge)</label>' +
      '<div class="modal-actions">' +
      '  <button type="button" class="btn btn-primary" id="cfg-save" data-action="save-settings">저장하고 연결</button>' +
      '  <button type="button" class="btn" id="cfg-reset" data-action="reset-config">저장값 지우기 (DEMO 복귀)</button>' +
      '</div>';
    return modalFrame('연결 설정 (DEMO/MOCK ↔ LIVE)', body, 'modal-sm');
  }

  function renderMemberDetailModal(m) {
    if (m.loading) return modalFrame('회원 상세', '<div class="loading">회원 정보를 불러오는 중…</div>', 'modal-md');
    if (m.error) return modalFrame('회원 상세', '<div class="alert alert-error" id="modal-error">' + esc(m.error) + '</div>', 'modal-md');
    var d = state.detail;
    if (!d) return modalFrame('회원 상세', '<div class="alert alert-error">데이터가 없습니다.</div>', 'modal-md');
    var mem = d.member || {};
    var rows = [
      ['회원 UUID', '<span class="mono">' + esc(mem.id) + '</span>'],
      ['닉네임', '<strong>' + esc(mem.nickname) + '</strong>'],
      ['성별 / 나이', esc(GENDER_LABEL[mem.gender] || mem.gender) + ' · ' + esc(mem.age) + '세 (' + esc(mem.birth_date || '-') + ')'],
      ['지역', esc((mem.region || '') + ' ' + (mem.area || ''))],
      ['직업', esc(mem.job || '-')],
      ['인증 상태', badgeVerify(mem.verification_status) + ' <span class="hint small">method=' + esc(mem.verification_method || '-') + ' · verified_at=' + esc(fmtDate(mem.verified_at)) + '</span>'],
      ['휴대폰 인증', mem.phone_verified ? '✔ 인증 완료' : '미인증'],
      ['포인트', '<strong>' + esc(num(mem.points_balance)) + 'P</strong>'],
      ['계정 상태', mem.deletion_requested_at ? '<span class="tag tag-deletion">삭제 요청 ' + esc(fmtDate(mem.deletion_requested_at)) + '</span>' : (mem.is_suspended ? '<span class="tag tag-suspended">정지' + (mem.suspended_until ? ' ~ ' + esc(fmtDate(mem.suspended_until)) : ' (영구)') + '</span>' : '<span class="tag tag-active">정상</span>')],
      ['정지 사유', esc(mem.suspended_reason || '-')],
      ['가입일 / 최근 접속', esc(fmtDate(mem.created_at)) + ' / ' + esc(fmtDate(mem.last_seen_at))],
      ['누적 신고(피신고)', esc(d.report_stats ? d.report_stats.total + '건 (대기 ' + d.report_stats.open + '건)' : '-')]
    ];
    var body = '<div class="detail-grid">';
    rows.forEach(function (r) { body += '<div class="detail-row"><div class="detail-k">' + r[0] + '</div><div class="detail-v">' + r[1] + '</div></div>'; });
    body += '</div>';
    body += '<div class="action-row" id="member-actions">' +
      '<button type="button" class="btn btn-primary" data-action="member-op" data-op="verification" data-id="' + esc(mem.id) + '">인증 승인/반려</button>' +
      '<button type="button" class="btn" data-action="member-op" data-op="verify-phone" data-id="' + esc(mem.id) + '">휴대폰 인증 처리</button>' +
      '<button type="button" class="btn btn-danger" data-action="member-op" data-op="suspend" data-id="' + esc(mem.id) + '">정지</button>' +
      '<button type="button" class="btn" data-action="member-op" data-op="reinstate" data-id="' + esc(mem.id) + '">정지 해제(복구)</button>' +
      '<button type="button" class="btn" data-action="member-op" data-op="points" data-id="' + esc(mem.id) + '">포인트 조정</button>' +
      '</div>';
    body += '<div class="two-col">';
    body += '<section><h4>제재 이력 (' + (d.sanctions ? d.sanctions.length : 0) + ')</h4>' + sanctionsTable(d.sanctions) + '</section>';
    body += '<section><h4>최근 포인트 (' + (d.recent_points ? d.recent_points.length : 0) + ')</h4>' + recentPointsTable(d.recent_points) + '</section>';
    body += '</div>';
    body += renderPrecheckSection(mem);
    return modalFrame('회원 상세 — ' + (mem.nickname || ''), body, 'modal-lg');
  }

  /* 회원 상세의 사전 채팅 조회 섹션 (참여 채팅방 목록 + 최소 열람 안내) */
  function renderPrecheckSection(mem) {
    var roomsData = state.detailRooms || { total: 0, items: [] };
    var rooms = roomsData.items || [];
    var h = '<section class="precheck-section" id="precheck-section">';
    h += '<h4>사전 채팅 조회 <span class="hint small">(신고 접수 전 부정 이용·안전 위협 의심 시 최소 열람)</span></h4>';
    h += '<div class="audit-badge privacy-badge" id="precheck-badge">🔒 개인정보·최소 열람 안내 — 채팅 원문은 <strong>신고 접수 전 부정 이용·안전 위협 의심 등 최소 열람 사유</strong>가 있을 때만 조회할 수 있으며, 조회 사유·대상·건수·시각은 감사 로그(<code>view_user_chat_precheck</code>)에 자동 기록됩니다. 무단 열람은 금지됩니다.</div>';
    h += '<p class="hint small">참여 채팅방 목록은 원문을 포함하지 않습니다. 원문 조회 시 사유 입력(공백 제외 5자 이상)이 필요합니다.</p>';
    if (roomsData.error) h += '<div class="alert alert-error">채팅방 목록 조회 실패: ' + esc(roomsData.error) + '</div>';
    else if (!rooms.length) h += '<p class="empty" id="user-rooms-empty">참여 중인 채팅방이 없습니다.</p>';
    else {
      h += '<table class="table table-sm" id="user-rooms"><thead><tr><th>상대방</th><th>방 상태</th><th>최근 메시지</th><th class="num">메시지 수</th><th></th></tr></thead><tbody>';
      rooms.forEach(function (rm) {
        h += '<tr data-room-id="' + esc(rm.room_id) + '">' +
          '<td><strong>' + esc(rm.peer_nickname || '-') + '</strong> <span class="hint">' + esc(GENDER_LABEL[rm.peer_gender] || rm.peer_gender || '') + '</span></td>' +
          '<td>' + esc(rm.status === 'active' ? '활성' : '보관(archived)') + '</td>' +
          '<td>' + esc(fmtDate(rm.last_message_at)) + '</td>' +
          '<td class="num">' + esc(num(rm.message_count)) + (rm.deleted_message_count ? ' <span class="hint small">(삭제 ' + esc(rm.deleted_message_count) + ')</span>' : '') + '</td>' +
          '<td><button type="button" class="btn btn-xs btn-danger" data-action="precheck-room" data-user-id="' + esc(mem.id) + '" data-room-id="' + esc(rm.room_id) + '" data-peer="' + esc(rm.peer_nickname || '') + '">채팅 조회</button></td>' +
          '</tr>';
      });
      h += '</tbody></table>';
    }
    h += '</section>';
    return h;
  }

  function renderPrecheckFormModal(m) {
    var body = '<div class="audit-badge privacy-badge" id="precheck-form-badge">🔒 개인정보·최소 열람 안내 — 신고 접수 전 부정 이용·안전 위협 의심 등 <strong>최소 열람 사유</strong>를 입력해야 하며, 조회 시 사유·대상·건수·시각이 감사 로그(<code>view_user_chat_precheck</code>)에 자동 기록됩니다.</div>';
    body += '<p class="hint">채팅방 <span class="mono">' + esc(m.roomId) + '</span>' + (m.peerNickname ? ' · 상대 <strong>' + esc(m.peerNickname) + '</strong>' : '') + '</p>';
    body += '<div id="modal-error" class="alert alert-error" role="alert"' + (m.error ? '' : ' hidden') + '>' + esc(m.error || '') + '</div>';
    body += '<label for="precheck-reason">조회 사유 (필수 · 공백 제외 5자 이상)</label>';
    body += '<textarea id="precheck-reason" rows="3" placeholder="예: 신고 접수 전 부정 이용·안전 위협 의심 — 다수 회원에게 위협적 메시지를 보낸다는 제보 확인"></textarea>';
    body += '<p class="hint small">최소 열람 원칙: 필요한 채팅방·최근 메시지만 확인하고, 목적 달성 후에는 용도를 외부에 공유하지 마세요.</p>';
    body += '<div class="modal-actions"><button type="button" class="btn btn-primary" id="precheck-submit" data-action="submit-precheck">사유 기록하고 조회</button><button type="button" class="btn" data-action="member-detail" data-id="' + esc(m.memberId) + '">취소</button></div>';
    return modalFrame('사전 채팅 조회 — 조회 사유 입력', body, 'modal-md');
  }

  function renderPrecheckResultModal(m) {
    var d = state.precheck;
    if (!d) return modalFrame('사전 채팅 조회 결과', '<div class="alert alert-error">데이터가 없습니다.</div>', 'modal-lg');
    var msgs = d.messages || [];
    var parties = d.participants || [];
    var body = '<div class="audit-badge" id="precheck-audit-badge">🔒 열람 감사 로그 기록됨 (<code>view_user_chat_precheck</code>' + (d.audit_logged ? ' · 기록 완료' : '') + ') · 사유: <strong>' + esc(d.reason || '') + '</strong></div>';
    body += '<div class="report-meta" id="precheck-meta">' +
      '<div><span class="hint">채팅방</span> <span class="mono small">' + esc((d.room && d.room.id) || m.roomId) + '</span></div>' +
      '<div><span class="hint">상태</span> ' + esc((d.room && d.room.status) || '-') + '</div>' +
      '<div><span class="hint">참여자</span> ' + esc(parties.map(function (p) { return p.nickname + '(' + (GENDER_LABEL[p.gender] || p.gender) + ')'; }).join(' ↔ ') || '-') + '</div>' +
      '<div><span class="hint">표시</span> ' + msgs.length + ' / 전체 ' + esc(d.total_messages != null ? d.total_messages : msgs.length) + '건</div>' +
      '</div>';
    body += '<div class="context-list" id="precheck-messages">';
    if (!msgs.length) body += '<p class="empty">메시지가 없습니다.</p>';
    msgs.forEach(function (msg) {
      var cls = 'ctx-msg' + (msg.deleted ? ' is-deleted' : '');
      body += '<div class="' + cls + '" data-message-id="' + esc(msg.id) + '">' +
        '<div class="ctx-meta"><strong>' + esc(msg.sender_nickname || '알 수 없음') + '</strong>' +
        '<span class="hint">' + esc(GENDER_LABEL[msg.sender_gender] || '') + '</span>' +
        '<span class="hint">' + esc(fmtDate(msg.created_at)) + '</span>' +
        (msg.deleted ? ' <span class="tag tag-deleted">삭제됨</span>' : '') +
        '</div>' +
        '<div class="ctx-body">' + esc(msgText(msg)) + '</div>' +
        '</div>';
    });
    body += '</div>';
    body += '<div class="modal-actions"><button type="button" class="btn" data-action="member-detail" data-id="' + esc(m.memberId) + '">← 회원 상세로</button><button type="button" class="btn" data-action="close-modal">닫기</button></div>';
    return modalFrame('사전 채팅 조회 결과', body, 'modal-lg');
  }

  function sanctionsTable(list) {
    list = list || [];
    if (!list.length) return '<p class="empty">제재 이력이 없습니다.</p>';
    var h = '<table class="table table-sm"><thead><tr><th>시각</th><th>유형</th><th>사유</th><th>종료</th></tr></thead><tbody>';
    list.forEach(function (s) {
      var ended = s.ended != null ? s.ended : (s.ends_at ? Date.parse(s.ends_at) <= Date.parse(new Date().toISOString()) : false);
      var endTxt = s.sanction_type === 'restore' ? '해제' : (s.ends_at ? (ended ? '종료됨 ' : '~ ') + fmtDate(s.ends_at) : '기간 없음/영구');
      h += '<tr data-sanction-id="' + esc(s.id) + '"><td>' + esc(fmtDate(s.created_at)) + '</td><td>' + esc(SANCTION_LABEL[s.sanction_type] || s.sanction_type) + '</td><td class="clip">' + esc(s.reason || '-') + '</td><td>' + esc(endTxt) + '</td></tr>';
    });
    return h + '</tbody></table>';
  }

  function recentPointsTable(list) {
    list = list || [];
    if (!list.length) return '<p class="empty">포인트 내역이 없습니다.</p>';
    var h = '<table class="table table-sm"><thead><tr><th>일시</th><th>유형</th><th class="num">변동</th><th class="num">잔액</th></tr></thead><tbody>';
    list.forEach(function (p) {
      var delta = Number(p.delta) || 0;
      h += '<tr><td>' + esc(fmtDate(p.created_at)) + '</td><td>' + esc(TX_LABEL[p.tx_type] || p.tx_type) + '</td><td class="num ' + (delta >= 0 ? 'pos' : 'neg') + '">' + (delta >= 0 ? '+' : '') + esc(num(delta)) + 'P</td><td class="num">' + esc(num(p.balance_after)) + 'P</td></tr>';
    });
    return h + '</tbody></table>';
  }

  function renderMemberOpModal(m) {
    var op = m.op;
    var titles = { verification: '인증 승인 / 반려', 'verify-phone': '휴대폰 인증 처리', suspend: '회원 정지', reinstate: '정지 해제(복구)', points: '포인트 조정' };
    var body = '<div id="modal-error" class="alert alert-error"' + (m.error ? '' : ' hidden') + '>' + esc(m.error || '') + '</div>';
    if (op === 'verification') {
      body += '<label for="act-status">변경할 인증 상태</label>' +
        selectHtml('act-status', [['verified', '인증 완료 (승인)'], ['rejected', '인증 반려'], ['unverified', '미인증'], ['pending', '승인 대기']], 'verified') +
        '<label for="act-method">인증 방식</label>' +
        selectHtml('act-method', [['admin', 'admin (관리자 수동 확인)'], ['phone_otp', 'phone_otp'], ['social', 'social']], 'admin') +
        '<label for="act-note">메모 / 반려 사유</label><textarea id="act-note" rows="2" placeholder="예: 신분증 확인 완료 / 사진이 흐려 확인 불가"></textarea>';
    } else if (op === 'verify-phone') {
      body += '<p>Supabase Auth 에 저장된 휴대폰 번호로 HMAC-SHA256 해시를 만들어 <code>phone_verified=true</code> 로 표시하고 가입 보너스 지급을 시도합니다. (LIVE 에서는 <code>admin-verify-user</code> Edge Function 경유, 휴대폰 원문은 저장/로그되지 않음)</p>';
    } else if (op === 'suspend') {
      body += '<label for="act-days">정지 기간(일) — 0 이면 영구 정지(ban)</label><input id="act-days" type="number" min="0" value="7">' +
        '<label for="act-reason">제재 사유 (필수)</label><textarea id="act-reason" rows="2" placeholder="예: 욕설·괴롭힘 신고 처리 (7일 정지)"></textarea>';
    } else if (op === 'reinstate') {
      body += '<label for="act-reason">해제 사유 (선택)</label><textarea id="act-reason" rows="2" placeholder="예: 오인 제재 확인 후 복구"></textarea>';
    } else if (op === 'points') {
      body += '<label for="act-delta">포인트 증감 (양수 지급 / 음수 차감, 0 불가)</label><input id="act-delta" type="number" value="1000">' +
        '<label for="act-memo">조정 사유 (필수)</label><textarea id="act-memo" rows="2" placeholder="예: 이벤트 오지급 보정"></textarea>';
    }
    body += '<div class="modal-actions"><button type="button" class="btn btn-primary" id="member-op-submit" data-action="submit-member-op">처리 실행</button><button type="button" class="btn" data-action="close-modal">취소</button></div>';
    return modalFrame(titles[op] || '회원 조치', body, 'modal-sm');
  }

  function profileSummaryHtml(which, p, fallbackId) {
    if (!p) return '<div class="party-card" id="' + which + '-summary"><h4>' + (which === 'reporter' ? '신고자' : '피신고자') + '</h4><p class="empty">프로필을 불러올 수 없습니다.</p></div>';
    var st = p.is_suspended ? ' <span class="tag tag-suspended">정지</span>' : '';
    var del = p.deletion_requested_at ? ' <span class="tag tag-deletion">삭제 요청</span>' : '';
    return '<div class="party-card" id="' + which + '-summary" data-profile-id="' + esc(p.id) + '">' +
      '<div class="party-head"><h4>' + (which === 'reporter' ? '신고자' : '피신고자') + '</h4>' + st + del + '</div>' +
      '<p class="party-name"><strong>' + esc(p.nickname || '-') + '</strong> <span class="hint">' + esc(GENDER_LABEL[p.gender] || p.gender || '') + (p.age ? ' · ' + esc(p.age) + '세' : '') + '</span></p>' +
      '<dl class="party-dl">' +
      '<dt>지역</dt><dd>' + esc((p.region || '-') + ' ' + (p.area || '')) + '</dd>' +
      '<dt>인증 상태</dt><dd>' + badgeVerify(p.verification_status) + (p.phone_verified ? ' <span class="hint small">휴대폰 인증</span>' : '') + '</dd>' +
      '<dt>가입일</dt><dd>' + esc(fmtDateOnly(p.created_at)) + '</dd>' +
      '</dl>' +
      '<button type="button" class="btn btn-xs" data-action="member-detail" data-id="' + esc(p.id || fallbackId) + '">회원 상세 보기</button>' +
      '</div>';
  }

  function msgText(m) {
    if (m.message_type === 'image') return '[사진] ' + (m.image_path || '');
    return m.body || '';
  }

  function renderReportDetailModal(m) {
    if (m.loading) return modalFrame('신고 상세 · 판단 자료', '<div class="loading">신고 판단 자료를 불러오는 중…</div>', 'modal-xl');
    if (m.error) return modalFrame('신고 상세 · 판단 자료', '<div id="modal-error" class="alert alert-error">' + esc(m.error) + '</div>', 'modal-xl');
    var d = state.reportDetail;
    if (!d) return modalFrame('신고 상세 · 판단 자료', '<div class="alert alert-error">데이터가 없습니다.</div>', 'modal-xl');
    var r = d.report || {};
    var ts = d.target_stats || {};
    var ctx = d.context;
    var body = '';
    body += '<div class="audit-badge" id="report-audit-badge">🔒 대화 원문 열람 시 감사 로그에 자동 기록됩니다 (<code>view_report_context</code>' + (d.audit_logged ? ' · 기록됨' : '') + ')</div>';
    body += '<div id="modal-error" class="alert alert-error"' + (m.error ? '' : ' hidden') + '>' + esc(m.error || '') + '</div>';

    body += '<div class="report-meta" id="report-meta">' +
      '<div><span class="hint">사유</span> <strong>' + esc(REASON_LABEL[r.reason] || r.reason) + '</strong></div>' +
      '<div><span class="hint">상태</span> ' + badgeReport(r.status) + '</div>' +
      '<div><span class="hint">접수</span> ' + esc(fmtDate(r.created_at)) + '</div>' +
      '<div><span class="hint">신고 ID</span> <span class="mono small">' + esc(r.id) + '</span></div>' +
      '</div>';
    if (r.detail) body += '<p class="report-detail-text"><span class="hint">신고 상세 내용</span><br>' + esc(r.detail) + '</p>';

    body += '<div class="party-grid">' + profileSummaryHtml('reporter', d.reporter, r.reporter_id) + profileSummaryHtml('target', d.target, r.target_user_id) + '</div>';

    body += '<section class="report-section"><h4>피신고자 누적 신고 · 제재 이력</h4>' +
      '<div class="stat-line" id="target-report-stats">' +
      '<span class="stat-chip">누적 신고 <strong>' + esc(ts.total != null ? ts.total : 0) + '</strong>건</span>' +
      '<span class="stat-chip">처리 대기 <strong>' + esc(ts.pending != null ? ts.pending : 0) + '</strong>건</span>' +
      '<span class="stat-chip">조치 완료 <strong>' + esc(ts.resolved != null ? ts.resolved : 0) + '</strong>건</span>' +
      '<span class="stat-chip">기각 <strong>' + esc(ts.dismissed != null ? ts.dismissed : 0) + '</strong>건</span>' +
      '<span class="stat-chip">제재 이력 <strong>' + esc(ts.sanction_count != null ? ts.sanction_count : (d.target_sanctions || []).length) + '</strong>건</span>' +
      '<span class="stat-chip ' + (ts.currently_suspended ? 'chip-danger' : '') + '">현재 ' + (ts.currently_suspended ? '정지 중' : '정상') + '</span>' +
      '</div>' +
      '<div id="target-sanctions">' + sanctionsTable(d.target_sanctions) + '</div>' +
      '</section>';

    body += '<section class="report-section"><h4>신고 대상 메시지</h4>';
    if (r.message_body || r.message_id) {
      body += '<div class="reported-message" id="reported-message">' +
        '<div class="rm-head">' + (r.message_deleted_at ? '<span class="tag tag-deleted">삭제된 메시지</span> ' : '') + '<span class="hint">message_id: <span class="mono">' + esc(r.message_id || '-') + '</span></span></div>' +
        '<blockquote>' + esc(r.message_body || '(본문 없음)') + '</blockquote></div>';
    } else {
      body += '<p class="empty" id="reported-message">메시지가 지정되지 않은 신고입니다. (프로필/채팅방 단위 신고)</p>';
    }
    body += '</section>';

    body += '<section class="report-section"><h4>대화 맥락 (신고 대상 메시지 기준 앞뒤)</h4>';
    if (!ctx) {
      body += '<div class="alert alert-info" id="report-context-empty">채팅방이 연결되지 않은 프로필 신고입니다. 대화 맥락이 없습니다.</div>';
    } else {
      var msgs = ctx.messages || [];
      body += '<p class="hint small" id="report-context-summary">총 ' + msgs.length + '건 표시 (앞 ' + esc(ctx.before) + '건 · 뒤 ' + esc(ctx.after) + '건) · room_id <span class="mono">' + esc(ctx.room_id) + '</span> · <span class="legend legend-target">■ 신고 대상</span> <span class="legend legend-deleted">■ 삭제됨</span></p>';
      body += '<div class="context-list" id="report-context">';
      if (!msgs.length) body += '<p class="empty">대화 맥락 메시지가 없습니다.</p>';
      msgs.forEach(function (msg) {
        var cls = 'ctx-msg' + (msg.is_target ? ' is-target' : '') + (msg.deleted ? ' is-deleted' : '');
        body += '<div class="' + cls + '" data-message-id="' + esc(msg.id) + '">' +
          '<div class="ctx-meta"><strong>' + esc(msg.sender_nickname || '알 수 없음') + '</strong>' +
          '<span class="hint">' + esc(GENDER_LABEL[msg.sender_gender] || '') + '</span>' +
          '<span class="hint">' + esc(fmtDate(msg.created_at)) + '</span>' +
          (msg.is_target ? ' <span class="tag tag-target">신고 대상</span>' : '') +
          (msg.deleted ? ' <span class="tag tag-deleted">삭제됨</span>' : '') +
          '</div>' +
          '<div class="ctx-body">' + esc(msgText(msg)) + '</div>' +
          '</div>';
      });
      body += '</div>';
    }
    body += '</section>';

    body += '<section class="report-section resolve-box" id="resolve-box"><h4>신고 처리</h4>' +
      '<div class="form-row">' +
      '<label for="resolve-status">처리 결과</label>' +
      selectHtml('resolve-status', [['resolved', '조치 완료 (resolved)'], ['dismissed', '기각 (dismissed)']], r.status === 'dismissed' ? 'dismissed' : 'resolved') +
      '</div>' +
      '<div class="form-row"><label for="resolve-sanction">피신고자 제재</label>' +
      selectHtml('resolve-sanction', [['', '제재 없음'], ['warning', '경고 (warning)'], ['suspend', '정지 (suspend)'], ['ban', '영구 정지 (ban)']], '') +
      '</div>' +
      '<div class="form-row"><label for="resolve-days">정지 기간(일) — suspend 선택 시</label><input id="resolve-days" type="number" min="0" value="7"></div>' +
      '<div class="form-row"><label for="resolve-note">처리 사유 / 메모</label><textarea id="resolve-note" rows="2" placeholder="예: 영구 정지 처리"></textarea></div>' +
      '<div class="modal-actions"><button type="button" class="btn btn-primary" id="resolve-submit" data-action="submit-resolve">신고 처리 저장</button></div>' +
      '</section>';

    return modalFrame('신고 상세 · 판단 자료', body, 'modal-xl');
  }

  function renderAuditJsonModal(m) {
    var a = m.item;
    if (!a) return modalFrame('감사 로그 JSON', '<p class="empty">항목을 찾을 수 없습니다.</p>', 'modal-md');
    var pretty = JSON.stringify({ id: a.id, created_at: a.created_at, admin_id: a.admin_id, admin_name: a.admin_name, admin_role: a.admin_role, action: a.action, target_table: a.target_table, target_id: a.target_id, meta: a.meta || {} }, null, 2);
    return modalFrame('감사 로그 JSON 상세 #' + a.id, '<pre id="audit-json" class="json-pre">' + esc(pretty) + '</pre>', 'modal-md');
  }

  function renderModal() {
    var root = doc.getElementById('modal-root');
    if (!root) return;
    root.innerHTML = modalInner();
  }

  /* ---------------- events ---------------- */
  function bindEvents() {
    doc.addEventListener('click', function (ev) {
      var t = ev.target;
      var el = t && t.closest ? t.closest('[data-action]') : null;
      if (!el) return;
      handleAction(el.getAttribute('data-action'), el, ev);
    });
    doc.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && state.modal) { state.modal = null; renderModal(); }
    });
  }

  /* ---------------- public test surface ---------------- */
  global.AdminConsole = {
    init: init,
    getState: function () { return state; },
    setView: function (v) { state.view = v; return loadView(); },
    refresh: function () { return loadView(); },
    exportAuditCsv: doAuditCsv,
    // 테스트/디버그용
    _handleAction: handleAction,
    _labels: { REASON_LABEL: REASON_LABEL, TX_LABEL: TX_LABEL, VERIFY_LABEL: VERIFY_LABEL, ACTION_LABEL: ACTION_LABEL }
  };

  if (doc.readyState === 'loading') {
    doc.addEventListener('DOMContentLoaded', function () { bindEvents(); init(); });
  } else {
    bindEvents();
    init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
