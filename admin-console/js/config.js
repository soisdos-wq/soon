/*
 * 모두의 채팅 (Modu Chat) — 관리자 웹 콘솔 공개 설정 (admin-console/js/config.js)
 *
 *  - 여기에는 "공개되어도 되는 값"만 둔다.
 *      · SUPABASE_URL / SUPABASE_ANON_KEY (RLS 로 보호되는 공개 anon 키)
 *      · APP_ENV, USE_EDGE_FUNCTIONS
 *  - service_role 키, DB 비밀번호, PHONE_HASH_PEPPER, 개인 액세스 토큰은
 *    절대 이 파일/브라우저(localStorage)에 넣지 않는다.
 *    → SUPABASE_ANON_KEY (또는 설정 저장값)의 JWT payload role 이 "service_role" 이면
 *      즉시 거부하고 DEMO/MOCK 모드로만 동작한다. (이중 가드: 설정 저장 + 클라이언트 생성 + resolve)
 *
 *  - 키가 비어 있거나 플레이스홀더면 자동으로 mode='demo' (DEMO/MOCK) 로 폴백한다.
 *  - 설정 모달에서 입력한 URL/Anon Key 는 localStorage('modu_admin_console_config_v1')에 저장된다.
 *  - 테스트에서는 window.MODU_ADMIN_CONFIG_OVERRIDE 로 값을 주입할 수 있다.
 */
(function (global) {
  'use strict';

  /* ---- 공개 설정 기본값 (운영 시 값 채우기 — 비워 두면 DEMO/MOCK) ---- */
  global.MODU_ADMIN_CONFIG = {
    SUPABASE_URL: 'https://ezlbstggstrdrsielmyj.supabase.co',   /* 모두의 채팅 실서버 (ezlbstggstrdrsielmyj) */
    SUPABASE_ANON_KEY: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV6bGJzdGdnc3RyZHJzaWVsbXlqIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgwMzM0NjAsImV4cCI6MjExMzYwOTQ2MH0.x4OXXMcvdUZxtbCKIE5Qxd-lGvAblo05b3F_Caoz16M',   /* Supabase anon public 키 (RLS 보호 · service_role 아님) */
    APP_ENV: 'prod',             /* demo | staging | prod */
    USE_EDGE_FUNCTIONS: true     /* true: 8종 쓰기 액션을 admin-verify-user Edge Function 경유로 호출(verify_phone 은 항상 Edge) */
  };

  var STORAGE_KEY = 'modu_admin_console_config_v1';
  var MODE_DEMO = 'demo';
  var MODE_LIVE = 'live';
  var URL_RE = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?\.supabase\.(co|in)\/?$/i;

  function isPlaceholder(v) {
    if (typeof v !== 'string') return true;
    var s = v.trim();
    if (!s) return true;
    return /PLACEHOLDER|CHANGE_?ME|YOUR_|XXXX|<|>|\.\.\.|…|example\.supabase\.co/i.test(s);
  }

  /* JWT payload(가운데 조각)를 디코드해 role claim 만 확인한다(서명 검증 아님 — 안전 점검용). */
  function jwtRole(token) {
    try {
      if (typeof token !== 'string') return '';
      var parts = token.trim().split('.');
      if (parts.length !== 3) return '';
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var json = '';
      if (typeof global.atob === 'function') json = global.atob(b64);
      else if (typeof Buffer !== 'undefined') json = Buffer.from(b64, 'base64').toString('utf8');
      if (!json) return '';
      var payload = JSON.parse(json);
      return String((payload && payload.role) || '');
    } catch (e) {
      return '';
    }
  }

  function isValidUrl(url) {
    if (isPlaceholder(url)) return false;
    var u = String(url).trim().replace(/\/+$/, '');
    return URL_RE.test(u);
  }

  /**
   * Anon Key 안전 검사.
   * 반환: { ok: boolean, reason: 'ok' | 'empty' | 'placeholder' | 'service_role_key_forbidden' | 'invalid_anon_key' }
   */
  function checkAnonKey(key) {
    if (typeof key !== 'string' || !key.trim()) return { ok: false, reason: 'empty' };
    if (isPlaceholder(key)) return { ok: false, reason: 'placeholder' };
    var k = key.trim();
    var role = jwtRole(k);
    /* service_role JWT 는 어떤 경로로도 절대 받지 않는다. */
    if (role === 'service_role') return { ok: false, reason: 'service_role_key_forbidden' };
    if (k.length < 30) return { ok: false, reason: 'invalid_anon_key' };
    /* JWT 형태인데 role 이 anon 이 아니면 거부 (authenticated 사용자 토큰을 anon 자리에 넣는 실수 방지) */
    if (role && role !== 'anon') return { ok: false, reason: 'invalid_anon_key' };
    return { ok: true, reason: 'ok' };
  }

  function isValidAnonKey(key) {
    return checkAnonKey(key).ok;
  }

  var REASON_MESSAGE = {
    ok: '정상',
    missing_config: '설정 없음 — DEMO/MOCK 모드로 동작합니다.',
    empty: 'Supabase URL 과 Anon Key 를 모두 입력해 주세요.',
    placeholder: '플레이스홀더 값은 사용할 수 없습니다.',
    invalid_url: 'Supabase URL 형식이 올바르지 않습니다. (예: https://<project-ref>.supabase.co)',
    service_role_key_forbidden: 'service_role 키는 브라우저/콘솔에서 사용할 수 없습니다. Supabase 대시보드의 anon public 키만 입력하세요.',
    invalid_anon_key: 'Anon public 키 형식이 올바르지 않습니다.'
  };

  function safeStorage() {
    try {
      if (global.localStorage) return global.localStorage;
    } catch (e) { /* 접근 불가 */ }
    var mem = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
      setItem: function (k, v) { mem[k] = String(v); },
      removeItem: function (k) { delete mem[k]; }
    };
  }

  function loadSaved() {
    try {
      var raw = safeStorage().getItem(STORAGE_KEY);
      if (!raw) return null;
      var obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return null;
      return obj;
    } catch (e) {
      return null;
    }
  }

  function clone(o) {
    return JSON.parse(JSON.stringify(o || {}));
  }

  /**
   * 설정 저장(설정 모달). service_role JWT 는 저장 자체를 거부한다.
   * 반환: { ok, code, message }
   */
  function saveSettings(url, key, extra) {
    var u = String(url == null ? '' : url).trim().replace(/\/+$/, '');
    var k = String(key == null ? '' : key).trim();
    if (isPlaceholder(u)) return { ok: false, code: 'empty', message: REASON_MESSAGE.empty };
    if (!isValidUrl(u)) return { ok: false, code: 'invalid_url', message: REASON_MESSAGE.invalid_url };
    var chk = checkAnonKey(k);
    if (!chk.ok) {
      return {
        ok: false,
        code: chk.reason === 'empty' ? 'empty' : chk.reason,
        message: REASON_MESSAGE[chk.reason] || REASON_MESSAGE.invalid_anon_key
      };
    }
    var payload = { SUPABASE_URL: u, SUPABASE_ANON_KEY: k, APP_ENV: (extra && extra.APP_ENV) || 'prod' };
    if (extra && typeof extra.USE_EDGE_FUNCTIONS === 'boolean') payload.USE_EDGE_FUNCTIONS = extra.USE_EDGE_FUNCTIONS;
    try {
      safeStorage().setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      return { ok: false, code: 'storage_failed', message: '브라우저 저장소에 설정을 저장하지 못했습니다.' };
    }
    return { ok: true, code: 'ok', message: '설정을 저장했습니다.' };
  }

  function clearSaved() {
    try { safeStorage().removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  function merge(target, src) {
    if (!src || typeof src !== 'object') return target;
    Object.keys(src).forEach(function (k) {
      if (src[k] !== undefined && k !== 'SUPABASE_ANON_KEY_RAW') target[k] = src[k];
    });
    return target;
  }

  /**
   * 설정 확정: MODU_ADMIN_CONFIG ← localStorage(saveSettings) ← MODU_ADMIN_CONFIG_OVERRIDE(테스트)
   * 반환: { mode:'demo'|'live', isLive, reason, reasonMessage, SUPABASE_URL, SUPABASE_ANON_KEY, APP_ENV, USE_EDGE_FUNCTIONS, functionUrl(name) }
   */
  function resolve() {
    var cfg = clone(global.MODU_ADMIN_CONFIG || {});
    var saved = loadSaved();
    if (saved) merge(cfg, saved);
    if (global.MODU_ADMIN_CONFIG_OVERRIDE && typeof global.MODU_ADMIN_CONFIG_OVERRIDE === 'object') {
      merge(cfg, global.MODU_ADMIN_CONFIG_OVERRIDE);
    }

    cfg.SUPABASE_URL = String(cfg.SUPABASE_URL || '').trim().replace(/\/+$/, '');
    cfg.SUPABASE_ANON_KEY = String(cfg.SUPABASE_ANON_KEY || '').trim();
    cfg.APP_ENV = String(cfg.APP_ENV || 'demo');
    cfg.USE_EDGE_FUNCTIONS = cfg.USE_EDGE_FUNCTIONS === true;

    var reason = 'ok';
    var live = false;
    if (isPlaceholder(cfg.SUPABASE_URL) && isPlaceholder(cfg.SUPABASE_ANON_KEY)) {
      reason = 'missing_config';
    } else if (!isValidUrl(cfg.SUPABASE_URL)) {
      reason = 'invalid_url';
    } else {
      var chk = checkAnonKey(cfg.SUPABASE_ANON_KEY);
      if (!chk.ok) reason = chk.reason;
      else { live = true; reason = 'ok'; }
    }

    cfg.mode = live ? MODE_LIVE : MODE_DEMO;
    cfg.isLive = live;
    cfg.reason = reason;
    cfg.reasonMessage = REASON_MESSAGE[reason] || '';
    cfg.functionUrl = function (name) {
      return cfg.SUPABASE_URL + '/functions/v1/' + String(name).replace(/^\/+/, '');
    };
    return cfg;
  }

  global.AdminConfig = {
    STORAGE_KEY: STORAGE_KEY,
    MODE_DEMO: MODE_DEMO,
    MODE_LIVE: MODE_LIVE,
    REASON_MESSAGE: REASON_MESSAGE,
    resolve: resolve,
    jwtRole: jwtRole,
    isPlaceholder: isPlaceholder,
    isValidUrl: isValidUrl,
    checkAnonKey: checkAnonKey,
    isValidAnonKey: isValidAnonKey,
    loadSaved: loadSaved,
    saveSettings: saveSettings,
    clearSaved: clearSaved
  };
})(typeof window !== 'undefined' ? window : globalThis);
