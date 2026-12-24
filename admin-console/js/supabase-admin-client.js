/*
 * 모두의 채팅 (Modu Chat) — 관리자 콘솔용 경량 Supabase 클라이언트 (supabase-admin-client.js)
 *
 *  - 외부 CDN/빌드 도구 없이 fetch 만으로 Supabase Auth(이메일+비밀번호),
 *    PostgREST(RPC/select), Edge Functions(invoke)를 호출한다.
 *  - DEMO/MOCK 모드에서는 이 클라이언트를 아예 만들지 않는다(네트워크 0).
 *  - service_role 키는 절대 받지 않는다: 생성 시점에 JWT payload role=='service_role' 이면
 *    예외(service_role_key_forbidden)로 즉시 중단한다. (config.js 가드와 이중 방어)
 *  - anon 키 + 관리자 사용자 JWT 만 사용한다. 세션은 localStorage('modu_admin_console_session_v1')에 보관.
 */
(function (global) {
  'use strict';

  var SESSION_STORAGE_KEY = 'modu_admin_console_session_v1';
  var VERSION = 'admin-lite-1.0';

  function jwtRole(token) {
    try {
      if (typeof token !== 'string') return '';
      var parts = token.trim().split('.');
      if (parts.length !== 3) return '';
      var b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var json = typeof global.atob === 'function' ? global.atob(b64)
        : (typeof Buffer !== 'undefined' ? Buffer.from(b64, 'base64').toString('utf8') : '');
      var payload = JSON.parse(json || '{}');
      return String((payload && payload.role) || '');
    } catch (e) {
      return '';
    }
  }

  function memoryStorage() {
    var m = {};
    return {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
      setItem: function (k, v) { m[k] = String(v); },
      removeItem: function (k) { delete m[k]; }
    };
  }

  function safeStorage() {
    try {
      if (global.localStorage) {
        var probe = '__modu_admin_probe__';
        global.localStorage.setItem(probe, '1');
        global.localStorage.removeItem(probe);
        return global.localStorage;
      }
    } catch (e) { /* storage 접근 불가 → 메모리 */ }
    return memoryStorage();
  }

  function parseJsonSafe(res) {
    if (!res) return Promise.resolve(null);
    if (typeof res.json === 'function') {
      return Promise.resolve().then(function () { return res.json(); }).catch(function () { return null; });
    }
    if (typeof res.text === 'function') {
      return Promise.resolve().then(function () { return res.text(); }).then(function (t) {
        try { return t ? JSON.parse(t) : null; } catch (e) { return null; }
      });
    }
    return Promise.resolve(null);
  }

  function httpError(res, body, fallback) {
    var b = body || {};
    var nest = (b.error && typeof b.error === 'object') ? b.error : null;
    var code = (nest && nest.code) || (typeof b.error === 'string' && b.error) || b.error_code || b.code || 'HTTP_' + (res && res.status ? res.status : 0);
    var message = (nest && nest.message) || b.msg || b.error_description || b.message || fallback || String(code);
    var details = (nest && nest.details !== undefined) ? nest.details : b.details;
    return { code: String(code), message: String(message), details: details, status: res ? res.status : 0 };
  }

  function createClient(url, anonKey, options) {
    options = options || {};
    var baseUrl = String(url || '').trim().replace(/\/+$/, '');
    var key = String(anonKey || '').trim();
    if (!baseUrl) throw { code: 'CONFIG_REQUIRED', message: 'Supabase URL 이 없습니다.' };
    /* 이중 가드: service_role 키는 클라이언트 생성 자체를 거부한다. */
    if (jwtRole(key) === 'service_role') {
      throw { code: 'service_role_key_forbidden', message: 'service_role 키는 브라우저 콘솔에서 사용할 수 없습니다.' };
    }
    if (!key || jwtRole(key) === '') {
      if (!key) throw { code: 'CONFIG_REQUIRED', message: 'Supabase Anon Key 가 없습니다.' };
    }

    var fetchImpl = options.fetch || function (input, init) {
      if (typeof global.fetch !== 'function') return Promise.reject(new Error('fetch is not available'));
      return global.fetch(input, init);
    };
    var storage = options.storage || safeStorage();
    var storageKey = options.storageKey || SESSION_STORAGE_KEY;
    var session = loadSession();

    function loadSession() {
      try {
        var raw = storage.getItem(storageKey);
        if (!raw) return null;
        var s = JSON.parse(raw);
        if (s && s.access_token) return s;
      } catch (e) { /* ignore */ }
      return null;
    }

    function persistSession(s) {
      session = s || null;
      try {
        if (session) storage.setItem(storageKey, JSON.stringify(session));
        else storage.removeItem(storageKey);
      } catch (e) { /* ignore */ }
    }

    function authHeaders(extra) {
      var h = { apikey: key, 'Content-Type': 'application/json' };
      h.Authorization = 'Bearer ' + (session && session.access_token ? session.access_token : key);
      if (extra) Object.keys(extra).forEach(function (k) { h[k] = extra[k]; });
      return h;
    }

    function authFetch(path, init) {
      return fetchImpl(baseUrl + '/auth/v1' + path, init).then(function (res) {
        return parseJsonSafe(res).then(function (body) { return { res: res, body: body }; });
      });
    }

    function toSession(body) {
      if (!body || !body.access_token) return null;
      return {
        access_token: body.access_token,
        refresh_token: body.refresh_token || null,
        expires_at: body.expires_at || (Math.floor(Date.now() / 1000) + (body.expires_in || 3600)),
        user: body.user || null
      };
    }

    function refreshIfNeeded() {
      if (!session) return Promise.resolve(session);
      var nowSec = Math.floor(Date.now() / 1000);
      if (session.expires_at && nowSec > session.expires_at - 30 && session.refresh_token) {
        return authFetch('/token?grant_type=refresh_token', {
          method: 'POST',
          headers: { apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: session.refresh_token })
        }).then(function (r) {
          if (r.res.ok && r.body && r.body.access_token) {
            persistSession(toSession(r.body) || session);
            return session;
          }
          persistSession(null);
          return null;
        }).catch(function () { return session; });
      }
      return Promise.resolve(session);
    }

    var auth = {
      getSession: function () {
        if (!session) session = loadSession();
        return refreshIfNeeded().then(function () {
          return { data: { session: session }, error: null };
        });
      },
      getUser: function () {
        if (!session) session = loadSession();
        if (!session || !session.access_token) {
          return Promise.resolve({ data: { user: null }, error: { code: 'UNAUTHENTICATED', message: '로그인이 필요합니다.', status: 401 } });
        }
        return refreshIfNeeded().then(function () {
          return authFetch('/user', { method: 'GET', headers: authHeaders() });
        }).then(function (r) {
          if (r.res.ok && r.body) {
            session.user = r.body;
            persistSession(session);
            return { data: { user: r.body }, error: null };
          }
          return { data: { user: null }, error: httpError(r.res, r.body, 'UNAUTHENTICATED') };
        }).catch(function (e) {
          return { data: { user: null }, error: { code: 'NETWORK_ERROR', message: String(e && e.message ? e.message : e), status: 0 } };
        });
      },
      signInWithPassword: function (email, password) {
        return authFetch('/token?grant_type=password', {
          method: 'POST',
          headers: { apikey: key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: String(email || '').trim(), password: String(password || '') })
        }).then(function (r) {
          if (r.res.ok && r.body && r.body.access_token) {
            var s = toSession(r.body);
            persistSession(s);
            return { data: { session: s, user: s.user }, error: null };
          }
          return { data: null, error: httpError(r.res, r.body, 'SIGN_IN_FAILED') };
        }).catch(function (e) {
          return { data: null, error: { code: 'NETWORK_ERROR', message: String(e && e.message ? e.message : e), status: 0 } };
        });
      },
      signOut: function () {
        var p = (session && session.access_token)
          ? authFetch('/logout', { method: 'POST', headers: authHeaders() }).catch(function () { return null; })
          : Promise.resolve(null);
        return p.then(function () { persistSession(null); return { error: null }; });
      }
    };

    function rpc(fn, args) {
      return refreshIfNeeded().then(function () {
        return fetchImpl(baseUrl + '/rest/v1/rpc/' + encodeURIComponent(fn), {
          method: 'POST', headers: authHeaders(), body: JSON.stringify(args || {})
        });
      }).then(function (res) {
        return parseJsonSafe(res).then(function (body) {
          if (res.ok) return { data: body, error: null, status: res.status };
          return { data: null, error: httpError(res, body, 'RPC_FAILED'), status: res.status };
        });
      }).catch(function (e) {
        return { data: null, error: { code: 'NETWORK_ERROR', message: String(e && e.message ? e.message : e), status: 0 }, status: 0 };
      });
    }

    /* 최소 select 쿼리: from(table).select(cols).eq(col,val).maybeSingle() / .then(...) */
    function from(table) {
      var st = { table: table, method: 'GET', select: null, filters: [], single: false, maybeSingle: false };

      function buildUrl() {
        var params = [];
        if (st.select !== null) params.push('select=' + encodeURIComponent(st.select));
        st.filters.forEach(function (f) { params.push(encodeURIComponent(f.col) + '=' + encodeURIComponent(f.val)); });
        return baseUrl + '/rest/v1/' + encodeURIComponent(st.table) + (params.length ? '?' + params.join('&') : '');
      }

      function execute() {
        return refreshIfNeeded().then(function () {
          var headers = authHeaders({ Accept: st.single || st.maybeSingle ? 'application/vnd.pgrst.object+json' : 'application/json' });
          return fetchImpl(buildUrl(), { method: st.method, headers: headers });
        }).then(function (res) {
          return parseJsonSafe(res).then(function (body) {
            if (res.ok) return { data: body, error: null, status: res.status };
            var err = httpError(res, body, 'QUERY_FAILED');
            if (st.maybeSingle && (res.status === 406 || err.code === 'PGRST116')) {
              return { data: null, error: null, status: res.status };
            }
            return { data: null, error: err, status: res.status };
          });
        }).catch(function (e) {
          return { data: null, error: { code: 'NETWORK_ERROR', message: String(e && e.message ? e.message : e), status: 0 }, status: 0 };
        });
      }

      var q = {
        select: function (cols) { st.select = cols || '*'; return q; },
        eq: function (col, val) {
          st.filters.push({ col: col, val: 'eq.' + String(val) });
          return q;
        },
        maybeSingle: function () { st.maybeSingle = true; return q; },
        single: function () { st.single = true; return q; },
        then: function (onFulfilled, onRejected) { return execute().then(onFulfilled, onRejected); },
        catch: function (onRejected) { return execute().catch(onRejected); }
      };
      return q;
    }

    var functions = {
      invoke: function (name, opts) {
        opts = opts || {};
        return refreshIfNeeded().then(function () {
          return fetchImpl(baseUrl + '/functions/v1/' + encodeURIComponent(name), {
            method: 'POST', headers: authHeaders(), body: JSON.stringify(opts.body || {})
          });
        }).then(function (res) {
          return parseJsonSafe(res).then(function (body) {
            if (res.ok && body && body.ok !== false) return { data: body, error: null, status: res.status };
            return { data: body || null, error: httpError(res, body, 'EDGE_FUNCTION_FAILED'), status: res.status };
          });
        }).catch(function (e) {
          return { data: null, error: { code: 'NETWORK_ERROR', message: String(e && e.message ? e.message : e), status: 0 }, status: 0 };
        });
      }
    };

    return {
      url: baseUrl,
      anonKey: key,
      auth: auth,
      rpc: rpc,
      from: from,
      functions: functions,
      getAccessToken: function () { if (!session) session = loadSession(); return session && session.access_token ? session.access_token : null; },
      _getSession: function () { if (!session) session = loadSession(); return session; }
    };
  }

  global.ModuAdminSupabase = {
    VERSION: VERSION,
    SESSION_STORAGE_KEY: SESSION_STORAGE_KEY,
    jwtRole: jwtRole,
    createClient: createClient
  };
})(typeof window !== 'undefined' ? window : globalThis);
