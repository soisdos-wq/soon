/*
 * 모두의 채팅 (Modu Chat) — 관리자 웹 콘솔 DEMO/MOCK 데이터 (mock-data.js)
 *
 *  - 브라우저에서 바로 열었을 때(설정 없음) 동작하는 오프라인 데모 저장소와 API.
 *  - LIVE 모드의 005_admin_console.sql RPC 응답과 같은 모양(jsonb)을 돌려준다.
 *  - 모든 데이터는 결정적(고정)이며 실제 회원 정보가 아니다. 네트워크를 전혀 쓰지 않는다.
 *  - 비밀번호/토큰/service_role 키 등 어떤 비밀값도 포함하지 않는다.
 */
(function (global) {
  'use strict';

  var BASE_MS = Date.UTC(2026, 11, 25, 0, 0, 0); /* 2026-12-25 09:00 KST */
  function iso(daysAgo, hourKst, minute) {
    var h = hourKst == null ? 9 : hourKst;
    var m = minute == null ? 0 : minute;
    return new Date(BASE_MS - daysAgo * 86400000 + (h - 9) * 3600000 + m * 60000).toISOString();
  }
  function pad(n, len) {
    var s = String(n);
    while (s.length < len) s = '0' + s;
    return s;
  }
  function uid(prefix, n) { return prefix + '-0000-4000-8000-' + pad(n, 12); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  var REGIONS = [
    ['서울', '강남구'], ['서울', '마포구'], ['경기', '수원시 영통구'], ['경기', '성남시 분당구'],
    ['인천', '연수구'], ['부산', '해운대구'], ['대구', '수성구'], ['광주', '북구'],
    ['대전', '유성구'], ['울산', '남구'], ['세종', '보람동'], ['강원', '춘천시'],
    ['충북', '청주시'], ['충남', '천안시'], ['전북', '전주시'], ['전남', '목포시'],
    ['경북', '포항시'], ['경남', '창원시'], ['제주', '제주시']
  ];
  var JOBS = ['회사원', '교사', '간호사', '디자이너', '개발자', '자영업', '공무원', '프리랜서', '연구원', '상담사', '요리사', '사진작가'];
  var NAMES_F = ['김서연', '이지은', '박수빈', '최유리', '정하은', '강민지', '조은비', '윤서아', '장미래', '한소희', '오지현', '서다인'];
  var NAMES_M = ['이준호', '박도윤', '김시우', '최민재', '정우성', '강현우', '조성민', '윤재혁', '장태양', '한지훈', '오세훈', '서준영'];

  /* 24명 회원 상태 계획: [성별, 닉네임, verification_status, phone_verified, suspended?, deletion?, birth] */
  var MEMBER_PLAN = [
    ['female', NAMES_F[0], 'pending', true, false, false, '1996-03-12'],
    ['female', NAMES_F[1], 'unverified', false, false, false, '1994-07-21'],
    ['female', NAMES_F[2], 'pending', true, false, false, '1998-01-05'],
    ['male', NAMES_M[0], 'pending', true, false, false, '1993-11-02'],
    ['male', NAMES_M[1], 'unverified', false, false, false, '1991-04-18'],
    ['female', NAMES_F[3], 'rejected', true, false, false, '1995-09-30'],
    ['female', NAMES_F[4], 'verified', true, false, false, '1997-02-14'],
    ['male', NAMES_M[2], 'verified', true, true, false, '1990-06-08'],
    ['male', NAMES_M[3], 'verified', true, false, false, '1992-12-01'],
    ['female', NAMES_F[5], 'verified', true, false, false, '1999-05-22'],
    ['male', NAMES_M[4], 'verified', true, false, false, '1989-08-17'],
    ['female', NAMES_F[6], 'verified', true, false, true, '1996-10-09'],
    ['female', NAMES_F[7], 'verified', true, false, false, '2000-03-03'],
    ['male', NAMES_M[5], 'verified', true, false, false, '1988-01-27'],
    ['male', NAMES_M[6], 'verified', true, true, false, '1987-07-15'],
    ['female', NAMES_F[8], 'verified', true, false, false, '1994-11-11'],
    ['male', NAMES_M[7], 'verified', true, false, false, '1993-02-26'],
    ['female', NAMES_F[9], 'verified', true, false, false, '1997-08-04'],
    ['male', NAMES_M[8], 'unverified', false, false, true, '1995-12-19'],
    ['female', NAMES_F[10], 'verified', true, false, false, '1998-06-30'],
    ['male', NAMES_M[9], 'verified', true, true, false, '1990-10-12'],
    ['female', NAMES_F[11], 'verified', true, false, false, '1999-09-07'],
    ['male', NAMES_M[10], 'verified', true, false, false, '1991-05-16'],
    ['male', NAMES_M[11], 'pending', true, false, false, '1996-01-23']
  ];

  function buildStore() {
    var admins = [
      { user_id: uid('90000000', 1), email: 'soisdos@naver.com', display_name: '박순서 (owner)', role: 'owner', is_active: true, created_at: iso(30, 10) },
      { user_id: uid('90000000', 2), email: 'ops@example.invalid', display_name: '운영 담당', role: 'admin', is_active: true, created_at: iso(20, 11) },
      { user_id: uid('90000000', 3), email: 'mod@example.invalid', display_name: '신고 검토', role: 'moderator', is_active: true, created_at: iso(15, 14) }
    ];

    var members = [];
    var pointTx = [];
    var seq = 1;
    for (var i = 0; i < MEMBER_PLAN.length; i++) {
      var pl = MEMBER_PLAN[i];
      var id = uid('10000000', i + 1);
      var reg = REGIONS[i % REGIONS.length];
      var created = iso(40 - i, 10 + (i % 8), (i * 7) % 60);
      var verifiedAt = pl[2] === 'verified' ? iso(30 - i, 15, 5) : null;
      var suspendedUntil = null;
      var suspendedReason = null;
      if (pl[4]) {
        if (i === 14) { suspendedUntil = null; suspendedReason = '반복적인 위협적 언사 신고 누적 (영구 정지)'; }
        else if (i === 7) { suspendedUntil = iso(-5, 18, 0); suspendedReason = '욕설·괴롭힘 신고 처리 (7일 정지)'; }
        else if (i === 20) { suspendedUntil = iso(-3, 12, 0); suspendedReason = '광고성 메시지 반복 (3일 정지)'; }
      }

      /* 포인트 원장 시뮬레이션 (balance_after 일관) */
      var bal = 0;
      var ledgerRows = [];
      function addTx(daysAgo, hour, type, delta, memo, refId, adminId, adminName) {
        bal += delta;
        if (bal < 0) bal = 0;
        ledgerRows.push({
          id: uid('20000000', seq++),
          user_id: id,
          nickname: pl[1],
          delta: delta,
          balance_after: bal,
          tx_type: type,
          ref_id: refId || null,
          memo: memo || null,
          created_by_admin: adminId || null,
          admin_name: adminName || null,
          created_at: iso(daysAgo, hour, (i * 3) % 60)
        });
      }
      if (pl[2] === 'verified') addTx(30 - i, 15, 'signup_bonus', 2000, '신규 가입 이벤트 포인트', null, null, null);
      if (i % 2 === 0) {
        var ads = 1 + (i % 3);
        for (var a = 0; a < ads; a++) addTx(20 - i - a, 13, 'ad_reward', 10, '보상형 광고 시청 보상', 'admob-tx-' + pad(i * 10 + a, 4), null, null);
      }
      if (i % 3 === 0) addTx(18 - (i % 5), 11, 'purchase', i % 2 === 0 ? 110 : 350, (i % 2 === 0 ? '110포인트 충전' : '350포인트 충전'), 'GPA.0000-' + pad(i, 4), null, null);
      if (i % 4 === 1) addTx(14 - (i % 4), 19, 'chat_entry_fee', -100, '채팅방 입장료(남성)', uid('40000000', i + 1), null, null);
      if (i % 5 === 2) addTx(10 - (i % 3), 16, 'admin_adjust', (i % 2 === 0 ? 500 : -50), (i % 2 === 0 ? '이벤트 오지급 보정' : '중복 지급 회수'), null, admins[0].user_id, admins[0].display_name);
      if (i % 7 === 3) addTx(8, 12, 'refund', -110, '인앱결제 환불 차감', 'GPA-REFUND-' + pad(i, 4), null, null);

      members.push({
        id: id,
        nickname: pl[1],
        gender: pl[0],
        birth_date: pl[6],
        age: 2026 - parseInt(pl[6].slice(0, 4), 10),
        region: reg[0],
        area: reg[1],
        job: JOBS[i % JOBS.length],
        points_balance: bal,
        is_verified: pl[2] === 'verified',
        verification_status: pl[2],
        verification_method: pl[2] === 'verified' ? (i % 3 === 0 ? 'phone_otp' : (i % 3 === 1 ? 'social' : 'admin')) : (pl[2] === 'rejected' ? 'admin' : null),
        verified_at: verifiedAt,
        phone_verified: pl[3],
        is_suspended: pl[4],
        suspended_until: pl[4] ? suspendedUntil : null,
        suspended_reason: pl[4] ? suspendedReason : null,
        deletion_requested_at: pl[5] ? iso(2, 9, 30) : null,
        last_seen_at: iso(i % 6, 8 + (i % 10), (i * 11) % 60),
        created_at: created,
        updated_at: iso(i % 5, 12, 0)
      });
      for (var l = 0; l < ledgerRows.length; l++) pointTx.push(ledgerRows[l]);
    }

    /* 포인트 원장: 최신순 정렬 */
    pointTx.sort(function (a, b) { return a.created_at < b.created_at ? 1 : (a.created_at > b.created_at ? -1 : 0); });

    /* 제재 이력 */
    var sanctions = [
      { id: uid('50000000', 1), user_id: uid('10000000', 15), sanction_type: 'ban', reason: '반복적인 위협적 언사 신고 누적 (영구 정지)', report_id: uid('11000000', 6), starts_at: iso(4, 10, 20), ends_at: null, issued_by: admins[0].user_id, created_at: iso(4, 10, 20) },
      { id: uid('50000000', 2), user_id: uid('10000000', 8), sanction_type: 'suspend', reason: '욕설·괴롭힘 신고 처리 (7일 정지)', report_id: uid('11000000', 7), starts_at: iso(3, 14, 5), ends_at: iso(-5, 18, 0), issued_by: admins[0].user_id, created_at: iso(3, 14, 5) },
      { id: uid('50000000', 3), user_id: uid('10000000', 21), sanction_type: 'suspend', reason: '광고성 메시지 반복 (3일 정지)', report_id: null, starts_at: iso(1, 12, 0), ends_at: iso(-3, 12, 0), issued_by: admins[1].user_id, created_at: iso(1, 12, 0) },
      { id: uid('50000000', 4), user_id: uid('10000000', 11), sanction_type: 'warning', reason: '신고 처리 경고', report_id: null, starts_at: iso(12, 9, 0), ends_at: null, issued_by: admins[2].user_id, created_at: iso(12, 9, 0) }
    ];

    var reports = [
      { id: uid('11000000', 1), reporter_id: uid('10000000', 7), target_user_id: uid('10000000', 15), room_id: uid('40000000', 7), message_id: uid('60000000', 1), message_body: '찾아가서 가만두지 않겠다', reason: 'violence_threat', detail: '협박성 메시지를 반복해서 보냅니다.', status: 'open', reviewed_by: null, reviewed_at: null, resolution_note: null, created_at: iso(1, 10, 12) },
      { id: uid('11000000', 2), reporter_id: uid('10000000', 10), target_user_id: uid('10000000', 8), room_id: uid('40000000', 8), message_id: uid('60000000', 2), message_body: '사적인 사진 보내줘', reason: 'sexual_content', detail: '성적인 발언을 반복합니다.', status: 'open', reviewed_by: null, reviewed_at: null, resolution_note: null, created_at: iso(1, 14, 30) },
      { id: uid('11000000', 3), reporter_id: uid('10000000', 9), target_user_id: uid('10000000', 16), room_id: uid('40000000', 9), message_id: null, message_body: null, reason: 'spam', detail: '광고 링크를 여러 차례 보냈습니다.', status: 'open', reviewed_by: null, reviewed_at: null, resolution_note: null, created_at: iso(2, 9, 40) },
      { id: uid('11000000', 4), reporter_id: uid('10000000', 13), target_user_id: uid('10000000', 14), room_id: uid('40000000', 10), message_id: null, message_body: null, reason: 'impersonation', detail: '다른 회원인 척하며 접근했습니다.', status: 'reviewing', reviewed_by: admins[2].user_id, reviewed_at: iso(1, 11, 0), resolution_note: null, created_at: iso(3, 16, 20) },
      { id: uid('11000000', 5), reporter_id: uid('10000000', 17), target_user_id: uid('10000000', 20), room_id: null, message_id: null, message_body: null, reason: 'minor_safety', detail: '미성년자로 보이는 상대와 대화를 시도합니다.', status: 'reviewing', reviewed_by: admins[2].user_id, reviewed_at: iso(2, 13, 0), resolution_note: null, created_at: iso(4, 20, 5) },
      { id: uid('11000000', 6), reporter_id: uid('10000000', 11), target_user_id: uid('10000000', 15), room_id: uid('40000000', 11), message_id: null, message_body: null, reason: 'violence_threat', detail: '협박 메시지 캡처 첨부', status: 'resolved', reviewed_by: admins[0].user_id, reviewed_at: iso(4, 10, 20), resolution_note: '영구 정지 처리', created_at: iso(6, 18, 45) },
      { id: uid('11000000', 7), reporter_id: uid('10000000', 18), target_user_id: uid('10000000', 8), room_id: null, message_id: null, message_body: null, reason: 'harassment', detail: '욕설이 포함된 메시지', status: 'resolved', reviewed_by: admins[0].user_id, reviewed_at: iso(3, 14, 5), resolution_note: '7일 정지 처리', created_at: iso(5, 21, 10) },
      { id: uid('11000000', 8), reporter_id: uid('10000000', 23), target_user_id: uid('10000000', 22), room_id: null, message_id: null, message_body: null, reason: 'other', detail: '대화 중 불쾌한 표현이 있었습니다.', status: 'dismissed', reviewed_by: admins[1].user_id, reviewed_at: iso(6, 15, 0), resolution_note: '단순 오해로 확인', created_at: iso(7, 12, 25) },
      { id: uid('11000000', 9), reporter_id: uid('10000000', 22), target_user_id: uid('10000000', 11), room_id: null, message_id: null, message_body: null, reason: 'spam', detail: '같은 메시지를 계속 보냅니다.', status: 'dismissed', reviewed_by: admins[1].user_id, reviewed_at: iso(8, 10, 0), resolution_note: '위반 아님', created_at: iso(9, 17, 50) }
    ];

    /* 신고 목록 표시용 닉네임/메시지 (LIVE RPC 와 동일 필드) */
    var nick = {};
    members.forEach(function (m) { nick[m.id] = m.nickname; });
    reports.forEach(function (r) {
      r.reporter_nickname = nick[r.reporter_id] || null;
      r.target_nickname = nick[r.target_user_id] || null;
      r.message_type = r.message_id ? 'text' : null;
    });

    /* 신고 판단용 대화 맥락 메시지 (DEMO) — room_id / message_id 기준 앞뒤 맥락 */
    var messages = [];
    var rooms = [];
    var msgSeq = 1;
    function roomOf(list, id) {
      for (var k = 0; k < list.length; k++) if (list[k].id === id) return list[k];
      return null;
    }
    function addMsg(roomId, senderId, body, whenIso, opts) {
      opts = opts || {};
      var sender = null;
      for (var k = 0; k < members.length; k++) if (members[k].id === senderId) sender = members[k];
      messages.push({
        id: opts.id || uid('60000000', msgSeq++),
        room_id: roomId,
        sender_id: senderId,
        sender_nickname: sender ? sender.nickname : null,
        sender_gender: sender ? sender.gender : null,
        message_type: 'text',
        body: body,
        image_path: null,
        read_at: whenIso,
        deleted_at: opts.deleted ? whenIso : null,
        deleted: !!opts.deleted,
        is_target: !!opts.isTarget,
        created_at: whenIso
      });
    }
    function ensureRoom(roomId, reporterId, targetId, createdAt) {
      if (roomOf(rooms, roomId)) return;
      var a = findMemberIn(members, reporterId);
      var b = findMemberIn(members, targetId);
      var male = (a && a.gender === 'male') ? a : ((b && b.gender === 'male') ? b : a);
      var female = (a && a.gender === 'female') ? a : ((b && b.gender === 'female') ? b : b);
      rooms.push({
        id: roomId,
        status: 'active',
        male_user_id: (male && male.id) || reporterId,
        female_user_id: (female && female.id) || targetId,
        created_at: createdAt || iso(15, 10, 0),
        last_message_at: null,
        last_message_preview: null,
        unlocked_by_male_at: createdAt || iso(15, 10, 0)
      });
    }
    reports.forEach(function (r) {
      if (!r.room_id) return;
      ensureRoom(r.room_id, r.reporter_id, r.target_user_id, new Date(Date.parse(r.created_at) - 24 * 3600000).toISOString());
    });
    reports.forEach(function (r, ri) {
      if (!r.room_id) return;
      var a = findMemberIn(members, r.target_user_id) || { nickname: '상대' };
      var b = findMemberIn(members, r.reporter_id) || { nickname: '신고자' };
      var anchorMs = Date.parse(r.created_at) - 30 * 60000;
      var against = ['안녕하세요, 프로필 보고 연락드렸어요.', '주말에 시간 괜찮으세요?', '어떤 일 하시는지 궁금해요.', '사진이 참 인상적이네요.', '오늘 날씨 좋네요 ㅎㅎ', '혹시 관심사가 같으시네요!', '저녁 드셨어요?', '주말 계획 있으세요?'];
      var replies = ['반가워요~', '네, 괜찮아요.', '그냥 평범한 회사원이에요.', '감사합니다.', '그렇네요.', '네 맞아요!', '아직이요.', '특별한 계획은 없어요.'];
      if (r.message_id) {
        var beforeN = 20;
        for (var k = 0; k < beforeN; k++) {
          var isTarget = false;
          var who = (k % 2 === 0) ? r.reporter_id : r.target_user_id;
          var txt = (k % 2 === 0) ? (against[k % against.length] + ' (' + (k + 1) + ')') : replies[k % replies.length];
          var when = new Date(anchorMs - (beforeN - k) * 3 * 60000 - ((anchorMs - (beforeN - k) * 3 * 60000) % 1000)).toISOString();
          addMsg(r.room_id, who, txt, when, { deleted: (k === 5) });
        }
        addMsg(r.room_id, r.target_user_id, r.message_body || '문제가 되는 메시지입니다.', new Date(anchorMs).toISOString(), { id: r.message_id, isTarget: true });
        for (var k2 = 1; k2 <= 10; k2++) {
          var who2 = (k2 % 2 === 1) ? r.reporter_id : r.target_user_id;
          var txt2 = (k2 % 2 === 1) ? replies[k2 % replies.length] : against[k2 % against.length];
          addMsg(r.room_id, who2, txt2, new Date(anchorMs + k2 * 4 * 60000).toISOString());
        }
      } else {
        var repMs = Date.parse(r.created_at);
        for (var k3 = 8; k3 >= 1; k3--) {
          var who3 = (k3 % 2 === 0) ? r.reporter_id : r.target_user_id;
          var txt3 = (k3 % 2 === 0) ? against[k3 % against.length] : replies[k3 % replies.length];
          addMsg(r.room_id, who3, txt3, new Date(repMs - k3 * 6 * 60000).toISOString(), { deleted: (k3 === 4) });
        }
        for (var k4 = 1; k4 <= 4; k4++) {
          var who4 = (k4 % 2 === 0) ? r.reporter_id : r.target_user_id;
          var txt4 = (k4 % 2 === 0) ? replies[k4 % replies.length] : against[k4 % against.length];
          addMsg(r.room_id, who4, txt4, new Date(repMs + k4 * 5 * 60000).toISOString());
        }
      }
    });
    messages.sort(function (x, y) { return x.created_at < y.created_at ? -1 : (x.created_at > y.created_at ? 1 : 0); });

    /* 회원 상세의 사전 채팅 조회용 일반 채팅방 예시 (DEMO) */
    var extraPairs = [[8, 9], [10, 12], [13, 15], [16, 17], [19, 21], [22, 23]];
    extraPairs.forEach(function (pair, pi) {
      var x = members[pair[0]]; var y = members[pair[1]];
      if (!x || !y || x.gender === y.gender) return;
      var male = x.gender === 'male' ? x : y;
      var female = x.gender === 'male' ? y : x;
      var roomId = uid('40000000', 101 + pi);
      if (roomOf(rooms, roomId)) return;
      var startMs = Date.parse(iso(20 - pi, 10, 0));
      rooms.push({
        id: roomId, status: (pi === 2 ? 'archived' : 'active'),
        male_user_id: male.id, female_user_id: female.id,
        created_at: iso(20 - pi, 10, 0), last_message_at: null, last_message_preview: null,
        unlocked_by_male_at: iso(20 - pi, 10, 0)
      });
      var lines = [
        '안녕하세요! 프로필 보고 연락드렸어요.', '반가워요 :)', '주말에 시간 괜찮으세요?', '토요일 오후는 괜찮아요.',
        '어떤 일 하시는지 궁금해요.', '디자인 관련 일을 하고 있어요.', '사진이 참 인상적이네요.', '감사합니다!',
        '관심사가 비슷하네요.', '맞아요, 저도 카페 좋아해요.', '혹시 이번 주에 시간 되세요?', '네, 연락드릴게요.',
        '오늘 날씨 좋네요.', '그러게요. 좋은 하루 보내세요!'
      ];
      for (var k = 0; k < lines.length; k++) {
        var who = (k % 2 === 0) ? male.id : female.id;
        var when = new Date(startMs + k * 7 * 60000).toISOString();
        addMsg(roomId, who, lines[k], when, { deleted: (k === 3) });
      }
    });
    messages.sort(function (x, y) { return x.created_at < y.created_at ? -1 : (x.created_at > y.created_at ? 1 : 0); });
    rooms.forEach(function (rm) {
      var list = messages.filter(function (m) { return m.room_id === rm.id; });
      if (list.length) {
        var last = list[list.length - 1];
        rm.last_message_at = last.created_at;
        rm.last_message_preview = last.body ? String(last.body).slice(0, 80) : '[사진]';
      }
    });

    var auditLog = [
      { id: 12, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_mark_phone_verified', target_table: 'profiles', target_id: uid('10000000', 1), meta: { bonus: { granted: true, points: 2000, reason: null }, admin_role: 'owner' }, created_at: iso(0, 8, 5) },
      { id: 11, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_set_verification', target_table: 'profiles', target_id: uid('10000000', 7), meta: { from: 'pending', to: 'verified', method: 'admin', note: '신분증 확인 완료', admin_role: 'owner' }, created_at: iso(1, 9, 10) },
      { id: 10, admin_id: admins[1].user_id, admin_name: admins[1].display_name, admin_role: 'admin', action: 'admin_adjust_points', target_table: 'profiles', target_id: uid('10000000', 3), meta: { delta: 500, memo: '이벤트 오지급 보정', result: { applied: true, duplicate: false, balance_after: 605 }, admin_role: 'admin' }, created_at: iso(1, 11, 25) },
      { id: 9, admin_id: admins[1].user_id, admin_name: admins[1].display_name, admin_role: 'admin', action: 'admin_suspend_user', target_table: 'profiles', target_id: uid('10000000', 21), meta: { sanction: 'suspend', days: 3, until: iso(-3, 12, 0), reason: '광고성 메시지 반복 (3일 정지)', admin_role: 'admin' }, created_at: iso(1, 12, 0) },
      { id: 8, admin_id: admins[2].user_id, admin_name: admins[2].display_name, admin_role: 'moderator', action: 'admin_resolve_report', target_table: 'reports', target_id: uid('11000000', 4), meta: { close_status: 'reviewing', sanction: null, suspend_days: null, note: '추가 확인 중', admin_role: 'moderator' }, created_at: iso(1, 11, 0) },
      { id: 7, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_suspend_user', target_table: 'profiles', target_id: uid('10000000', 15), meta: { sanction: 'ban', days: null, until: null, reason: '반복적인 위협적 언사 신고 누적 (영구 정지)', admin_role: 'owner' }, created_at: iso(4, 10, 20) },
      { id: 6, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_resolve_report', target_table: 'reports', target_id: uid('11000000', 6), meta: { close_status: 'resolved', sanction: 'ban', suspend_days: null, note: '영구 정지 처리', admin_role: 'owner' }, created_at: iso(4, 10, 20) },
      { id: 5, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_suspend_user', target_table: 'profiles', target_id: uid('10000000', 8), meta: { sanction: 'suspend', days: 7, until: iso(-5, 18, 0), reason: '욕설·괴롭힘 신고 처리 (7일 정지)', admin_role: 'owner' }, created_at: iso(3, 14, 5) },
      { id: 4, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_resolve_report', target_table: 'reports', target_id: uid('11000000', 7), meta: { close_status: 'resolved', sanction: 'suspend', suspend_days: 7, note: '7일 정지 처리', admin_role: 'owner' }, created_at: iso(3, 14, 5) },
      { id: 3, admin_id: admins[1].user_id, admin_name: admins[1].display_name, admin_role: 'admin', action: 'admin_reinstate_user', target_table: 'profiles', target_id: uid('10000000', 12), meta: { reason: '오인 제재 확인 후 복구', admin_role: 'admin' }, created_at: iso(5, 16, 40) },
      { id: 2, admin_id: admins[1].user_id, admin_name: admins[1].display_name, admin_role: 'admin', action: 'admin_set_verification', target_table: 'profiles', target_id: uid('10000000', 6), meta: { from: 'rejected', to: 'unverified', method: 'admin', note: '재인증 안내', admin_role: 'admin' }, created_at: iso(6, 9, 15) },
      { id: 1, admin_id: admins[0].user_id, admin_name: admins[0].display_name, admin_role: 'owner', action: 'admin_set_verification', target_table: 'profiles', target_id: uid('10000000', 8), meta: { from: 'unverified', to: 'verified', method: 'phone_otp', note: null, admin_role: 'owner' }, created_at: iso(8, 13, 30) }
    ];
    auditLog.forEach(function (a) { a.created_at = a.created_at; });

    return {
      admins: admins,
      members: members,
      reports: reports,
      rooms: rooms,
      messages: messages,
      point_transactions: pointTx,
      sanctions: sanctions,
      audit_log: auditLog,
      seq: { audit: 100, point: 5000, sanction: 500, report: 900 }
    };
  }

  var REASON_LABEL = {
    sexual_content: '성적 콘텐츠', harassment: '괴롭힘/욕설', impersonation: '사칭',
    spam: '스팸/광고', minor_safety: '미성년자 안전', violence_threat: '폭력/협박', other: '기타'
  };
  var TX_TYPE_LABEL = {
    signup_bonus: '가입 보너스', ad_reward: '광고 보상', purchase: '충전',
    chat_entry_fee: '채팅방 입장료', admin_adjust: '관리자 조정', refund: '환불'
  };
  var VERIFY_LABEL = { unverified: '미인증', pending: '승인 대기', verified: '인증 완료', rejected: '인증 반려' };

  function norm(s) { return String(s == null ? '' : s).trim().toLowerCase(); }
  function findMemberIn(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function paginate(list, limit, offset) {
    var l = Math.max(1, Math.min(Number(limit) || 50, 200));
    var o = Math.max(0, Number(offset) || 0);
    return list.slice(o, o + l);
  }

  function createApi(initialStore) {
    var store = initialStore || buildStore();

    function ok(data) { return Promise.resolve({ data: data, error: null }); }
    function fail(code, message) { return Promise.resolve({ data: null, error: { code: code, message: message } }); }
    function findMember(id) {
      for (var i = 0; i < store.members.length; i++) if (store.members[i].id === id) return store.members[i];
      return null;
    }
    function adminName(id) {
      for (var i = 0; i < store.admins.length; i++) if (store.admins[i].user_id === id) return store.admins[i].display_name;
      return null;
    }
    function currentAdmin() { return store.admins[0]; }
    function logAction(action, targetTable, targetId, meta) {
      var a = currentAdmin();
      var row = {
        id: store.seq.audit++,
        admin_id: a.user_id,
        admin_name: a.display_name,
        admin_role: a.role,
        action: action,
        target_table: targetTable,
        target_id: targetId,
        meta: meta || {},
        created_at: new Date().toISOString()
      };
      store.audit_log.unshift(row);
      return row;
    }
    function addSanction(userId, type, reason, reportId, endsAt) {
      var row = {
        id: uid('50000000', store.seq.sanction++),
        user_id: userId,
        sanction_type: type,
        reason: reason,
        report_id: reportId || null,
        starts_at: new Date().toISOString(),
        ends_at: endsAt || null,
        issued_by: currentAdmin().user_id,
        created_at: new Date().toISOString()
      };
      store.sanctions.unshift(row);
      return row;
    }

    return {
      _store: store,
      _reset: function () { store = buildStore(); this._store = store; },
      getDashboardKpi: function () {
        var m = store.members;
        var kpi = {
          ok: true, admin_role: currentAdmin().role,
          total_members: m.length,
          active_members: m.filter(function (x) { return !x.deletion_requested_at; }).length,
          pending_verification: m.filter(function (x) { return !x.deletion_requested_at && (x.verification_status === 'pending' || x.verification_status === 'unverified'); }).length,
          verified_members: m.filter(function (x) { return x.verification_status === 'verified'; }).length,
          suspended_members: m.filter(function (x) { return x.is_suspended; }).length,
          deletion_requested: m.filter(function (x) { return !!x.deletion_requested_at; }).length,
          unresolved_reports: store.reports.filter(function (x) { return x.status === 'open' || x.status === 'reviewing'; }).length,
          total_points: m.reduce(function (s, x) { return s + (x.points_balance || 0); }, 0),
          generated_at: new Date().toISOString()
        };
        return ok(kpi);
      },
      listPending: function () {
        var items = store.members.filter(function (x) { return !x.deletion_requested_at && (x.verification_status === 'pending' || x.verification_status === 'unverified'); });
        return ok({ ok: true, admin_role: currentAdmin().role, total: items.length, items: clone(items) });
      },
      listMembers: function (f) {
        f = f || {};
        var search = norm(f.search);
        var status = norm(f.status);
        var gender = norm(f.gender);
        var region = norm(f.region);
        var verified = norm(f.verified);
        if (status && ['active', 'suspended', 'deletion_requested'].indexOf(status) < 0) return fail('INVALID_STATUS_FILTER', '허용되지 않는 상태 필터입니다.');
        if (verified && ['verified', 'pending', 'unverified', 'rejected', 'awaiting'].indexOf(verified) < 0) return fail('INVALID_VERIFIED_FILTER', '허용되지 않는 인증 필터입니다.');
        var rows = store.members.filter(function (x) {
          if (search) {
            var hay = (x.nickname + ' ' + (x.area || '') + ' ' + (x.region || '') + ' ' + (x.job || '')).toLowerCase();
            if (hay.indexOf(search) < 0 && x.id.toLowerCase() !== search) return false;
          }
          if (status === 'active' && (x.is_suspended || x.deletion_requested_at)) return false;
          if (status === 'suspended' && !x.is_suspended) return false;
          if (status === 'deletion_requested' && !x.deletion_requested_at) return false;
          if (gender && x.gender !== gender) return false;
          if (region && norm(x.region) !== region) return false;
          if (verified === 'awaiting' && !(x.deletion_requested_at === null && (x.verification_status === 'pending' || x.verification_status === 'unverified'))) return false;
          if (verified && verified !== 'awaiting' && x.verification_status !== verified) return false;
          return true;
        }).slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
        return ok({ ok: true, admin_role: currentAdmin().role, total: rows.length, items: clone(paginate(rows, f.limit, f.offset)) });
      },
      getMember: function (userId) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        var reports = store.reports.filter(function (r) { return r.target_user_id === userId; });
        return ok({
          ok: true, admin_role: currentAdmin().role,
          member: clone(m),
          sanctions: clone(store.sanctions.filter(function (s) { return s.user_id === userId; }).slice(0, 20)),
          recent_points: clone(store.point_transactions.filter(function (p) { return p.user_id === userId; }).slice(0, 20)),
          report_stats: { total: reports.length, open: reports.filter(function (r) { return r.status === 'open' || r.status === 'reviewing'; }).length }
        });
      },
      listReports: function (status, limit, offset) {
        var st = norm(status);
        if (st && ['open', 'reviewing', 'resolved', 'dismissed'].indexOf(st) < 0) return fail('INVALID_STATUS', '허용되지 않는 신고 상태입니다.');
        var rows = store.reports.filter(function (r) { return !st || r.status === st; })
          .slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : -1; });
        return ok({ ok: true, admin_role: currentAdmin().role, total: rows.length, items: clone(paginate(rows, limit, offset)) });
      },
      /* 신고 판단 자료: 대화 맥락 + 당사자 요약 + 피신고자 누적 신고·제재 이력 (+열람 내부 기록) */
      getReportContext: function (reportId, before, after) {
        var r = null;
        for (var i = 0; i < store.reports.length; i++) if (store.reports[i].id === reportId) r = store.reports[i];
        if (!r) return fail('REPORT_NOT_FOUND', '신고를 찾을 수 없습니다.');
        var b = Math.max(0, Math.min(Number(before) || 15, 50));
        var a = Math.max(0, Math.min(Number(after) || 15, 50));
        function summary(m) {
          if (!m) return null;
          return {
            id: m.id, nickname: m.nickname, gender: m.gender, age: m.age,
            region: m.region, area: m.area, job: m.job,
            verification_status: m.verification_status, is_verified: m.is_verified,
            phone_verified: m.phone_verified, is_suspended: m.is_suspended,
            suspended_until: m.suspended_until, suspended_reason: m.suspended_reason,
            deletion_requested_at: m.deletion_requested_at, created_at: m.created_at
          };
        }
        var reporter = summary(findMember(r.reporter_id));
        var target = summary(findMember(r.target_user_id));
        var targetReports = store.reports.filter(function (x) { return x.target_user_id === r.target_user_id; });
        var targetSanctions = store.sanctions.filter(function (s) { return s.user_id === r.target_user_id; })
          .slice().sort(function (x, y) { return x.created_at < y.created_at ? 1 : -1; })
          .map(function (s) {
            var out = clone(s);
            out.ended = !!(s.ends_at && Date.parse(s.ends_at) <= Date.parse('2026-12-25T00:00:00Z'));
            out.is_restore = s.sanction_type === 'restore';
            return out;
          });
        var stats = {
          total: targetReports.length,
          pending: targetReports.filter(function (x) { return x.status === 'open' || x.status === 'reviewing'; }).length,
          open: targetReports.filter(function (x) { return x.status === 'open'; }).length,
          reviewing: targetReports.filter(function (x) { return x.status === 'reviewing'; }).length,
          resolved: targetReports.filter(function (x) { return x.status === 'resolved'; }).length,
          dismissed: targetReports.filter(function (x) { return x.status === 'dismissed'; }).length,
          sanction_count: targetSanctions.length,
          currently_suspended: !!(target && target.is_suspended)
        };
        var context = null;
        var contextReason = null;
        if (!r.room_id) {
          contextReason = 'NO_ROOM_CONTEXT';
        } else {
          var roomMsgs = store.messages.filter(function (m) { return m.room_id === r.room_id; })
            .slice().sort(function (x, y) { return x.created_at < y.created_at ? -1 : (x.created_at > y.created_at ? 1 : (x.id < y.id ? -1 : 1)); });
          var anchorIdx = -1;
          if (r.message_id) {
            for (var k = 0; k < roomMsgs.length; k++) if (roomMsgs[k].id === r.message_id) anchorIdx = k;
          }
          var msgs;
          if (anchorIdx >= 0) {
            msgs = roomMsgs.slice(Math.max(0, anchorIdx - b), anchorIdx + 1 + a);
          } else {
            var splitAt = roomMsgs.length;
            for (var k2 = 0; k2 < roomMsgs.length; k2++) { if (roomMsgs[k2].created_at > r.created_at) { splitAt = k2; break; } }
            msgs = roomMsgs.slice(Math.max(0, splitAt - b), splitAt + a);
            msgs = msgs.map(function (m) { var c2 = clone(m); c2.is_target = false; return c2; });
          }
          context = {
            room_id: r.room_id, message_id: r.message_id, before: b, after: a,
            message_count: msgs.length, messages: clone(msgs)
          };
        }
        var reportOut = clone(r);
        reportOut.message_deleted_at = null;
        if (r.message_id) {
          for (var mm = 0; mm < store.messages.length; mm++) {
            if (store.messages[mm].id === r.message_id) reportOut.message_deleted_at = store.messages[mm].deleted_at;
          }
        }
        /* ★ 열람 내부 기록 자동 저장 (DEMO) */
        logAction('view_report_context', 'reports', reportId, {
          report_id: reportId,
          room_id: r.room_id || null,
          message_id: r.message_id || null,
          message_count: context ? context.message_count : 0,
          before: b, after: a, context_reason: contextReason, admin_role: currentAdmin().role
        });
        return ok({
          ok: true, admin_role: currentAdmin().role,
          report: reportOut, reporter: reporter, target: target,
          target_stats: stats, target_sanctions: targetSanctions,
          context: context, context_reason: contextReason,
          audit_logged: true, generated_at: new Date().toISOString()
        });
      },
      listPointTransactions: function (f) {
        f = f || {};
        var search = norm(f.search);
        var userId = norm(f.user_id);
        var txType = norm(f.tx_type);
        if (txType && Object.keys(TX_TYPE_LABEL).indexOf(txType) < 0) return fail('INVALID_TX_TYPE', '허용되지 않는 포인트 유형입니다.');
        var rows = store.point_transactions.filter(function (p) {
          if (userId && p.user_id !== userId) return false;
          if (txType && p.tx_type !== txType) return false;
          if (search) {
            var hay = ((p.nickname || '') + ' ' + (p.memo || '') + ' ' + (p.ref_id || '')).toLowerCase();
            if (hay.indexOf(search) < 0 && p.user_id.toLowerCase() !== search) return false;
          }
          if (f.from && p.created_at < f.from) return false;
          if (f.to && p.created_at > f.to) return false;
          return true;
        });
        return ok({ ok: true, admin_role: currentAdmin().role, total: rows.length, items: clone(paginate(rows, f.limit, f.offset)) });
      },
      listAuditLog: function (f) {
        f = f || {};
        var rows = store.audit_log.filter(function (a) {
          if (f.admin_id && a.admin_id !== f.admin_id) return false;
          if (f.action && a.action !== f.action) return false;
          if (f.target_table && a.target_table !== f.target_table) return false;
          if (f.target_id && a.target_id !== f.target_id) return false;
          if (f.from && a.created_at < f.from) return false;
          if (f.to && a.created_at > f.to) return false;
          return true;
        }).slice().sort(function (a, b) { return a.created_at < b.created_at ? 1 : (a.created_at > b.created_at ? -1 : b.id - a.id); });
        return ok({ ok: true, admin_role: currentAdmin().role, total: rows.length, items: clone(paginate(rows, f.limit, f.offset)) });
      },
      listAdmins: function () {
        return ok({ ok: true, items: clone(store.admins) });
      },
      /* 회원 상세 → 참여 채팅방 목록 (사전 채팅 조회 1단계) */
      listUserRooms: function (userId) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        var rows = store.rooms.filter(function (rm) { return rm.male_user_id === userId || rm.female_user_id === userId; })
          .map(function (rm) {
            var peerId = rm.male_user_id === userId ? rm.female_user_id : rm.male_user_id;
            var peer = findMember(peerId);
            var msgs = store.messages.filter(function (x) { return x.room_id === rm.id; });
            return {
              room_id: rm.id, status: rm.status, created_at: rm.created_at,
              last_message_at: rm.last_message_at, last_message_preview: rm.last_message_preview,
              unlocked_by_male_at: rm.unlocked_by_male_at,
              peer_user_id: peerId,
              peer_nickname: peer ? peer.nickname : null,
              peer_gender: peer ? peer.gender : null,
              message_count: msgs.length,
              deleted_message_count: msgs.filter(function (x) { return !!x.deleted; }).length,
              user_is_male: rm.male_user_id === userId
            };
          })
          .sort(function (a, b) { return String(b.last_message_at || '') < String(a.last_message_at || '') ? -1 : 1; });
        return ok({ ok: true, admin_role: currentAdmin().role, user_id: userId, total: rows.length, items: clone(rows) });
      },
      /* 최근 채팅 기록 조회 (v2 즉시 조회) — 사유가 비어 있으면 기본값으로 자동 치환하고 내부 기록을 남긴다 */
      getRoomMessages: function (roomId, reason, targetUserId, limit) {
        var rawReason = String(reason == null ? '' : reason).trim();
        var rsn = rawReason.length ? rawReason : '관리자 즉시 조회';
        var rm = null;
        for (var i = 0; i < store.rooms.length; i++) if (store.rooms[i].id === roomId) rm = store.rooms[i];
        if (!rm) return fail('ROOM_NOT_FOUND', '채팅방을 찾을 수 없습니다.');
        var lim = Math.max(1, Math.min(Number(limit) || 50, 200));
        var all = store.messages.filter(function (x) { return x.room_id === roomId; })
          .slice().sort(function (a, b) { return a.created_at < b.created_at ? -1 : (a.created_at > b.created_at ? 1 : 0); });
        var msgs = all.slice(Math.max(0, all.length - lim));
        var parties = [];
        [rm.male_user_id, rm.female_user_id].forEach(function (pid) {
          var mm = findMember(pid);
          if (mm) parties.push({ id: mm.id, nickname: mm.nickname, gender: mm.gender });
        });
        var target = targetUserId || rm.male_user_id;
        /* ★ 사전 채팅 열람 내부 기록 (DEMO) */
        logAction('view_user_chat_precheck', 'chat_rooms', roomId, {
          room_id: roomId, reason: rsn, reason_defaulted: rawReason.length === 0, target_user_id: target,
          message_count: msgs.length, limit: lim,
          room_user_ids: [rm.male_user_id, rm.female_user_id], admin_role: currentAdmin().role
        });
        return ok({
          ok: true, admin_role: currentAdmin().role,
          room: {
            id: rm.id, status: rm.status, male_user_id: rm.male_user_id, female_user_id: rm.female_user_id,
            created_at: rm.created_at, last_message_at: rm.last_message_at
          },
          participants: parties,
          messages: clone(msgs),
          total_messages: all.length, limit: lim, reason: rsn,
          reason_defaulted: rawReason.length === 0,
          audit_logged: true, generated_at: new Date().toISOString()
        });
      },
      setVerification: function (userId, status, method, note) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        if (['verified', 'rejected', 'unverified', 'pending'].indexOf(status) < 0) return fail('INVALID_STATUS', '허용되지 않는 인증 상태입니다.');
        var from = m.verification_status;
        m.verification_status = status;
        m.is_verified = status === 'verified';
        m.verification_method = (status === 'verified') ? (method || 'admin') : (method || m.verification_method || 'admin');
        m.verified_at = status === 'verified' ? new Date().toISOString() : null;
        m.updated_at = new Date().toISOString();
        logAction('admin_set_verification', 'profiles', userId, { from: from, to: status, method: method || 'admin', note: note || null, admin_role: currentAdmin().role });
        return ok({ ok: true, user_id: userId, verification_status: m.verification_status, is_verified: m.is_verified, verified_at: m.verified_at });
      },
      verifyPhone: function (userId) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        m.phone_verified = true;
        m.updated_at = new Date().toISOString();
        logAction('admin_mark_phone_verified', 'profiles', userId, { bonus: { granted: false, reason: 'DEMO_MODE' }, admin_role: currentAdmin().role });
        return ok({ ok: true, user_id: userId, phone_verified: true, bonus: { granted: false, reason: 'DEMO_MODE' } });
      },
      suspend: function (userId, days, reason) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        if (!reason || !String(reason).trim()) return fail('REASON_REQUIRED', '제재 사유가 필요합니다.');
        var d = Number(days) || 0;
        var ends = d > 0 ? new Date(Date.now() + d * 86400000).toISOString() : null;
        var type = d > 0 ? 'suspend' : 'ban';
        m.is_suspended = true;
        m.suspended_until = ends;
        m.suspended_reason = String(reason).trim();
        m.updated_at = new Date().toISOString();
        addSanction(userId, type, m.suspended_reason, null, ends);
        logAction('admin_suspend_user', 'profiles', userId, { sanction: type, days: d || null, until: ends, reason: m.suspended_reason, admin_role: currentAdmin().role });
        return ok({ ok: true, user_id: userId, sanction: type, suspended_until: ends });
      },
      reinstate: function (userId, reason) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        m.is_suspended = false;
        m.suspended_until = null;
        m.suspended_reason = null;
        m.updated_at = new Date().toISOString();
        addSanction(userId, 'restore', String(reason || '').trim() || '관리자 해제', null, null);
        logAction('admin_reinstate_user', 'profiles', userId, { reason: reason || null, admin_role: currentAdmin().role });
        return ok({ ok: true, user_id: userId, is_suspended: false });
      },
      resolveReport: function (reportId, closeStatus, note, sanction, suspendDays) {
        var r = null;
        for (var i = 0; i < store.reports.length; i++) if (store.reports[i].id === reportId) r = store.reports[i];
        if (!r) return fail('REPORT_NOT_FOUND', '신고를 찾을 수 없습니다.');
        if (['resolved', 'dismissed'].indexOf(closeStatus) < 0) return fail('INVALID_CLOSE_STATUS', '처리 상태는 resolved 또는 dismissed 여야 합니다.');
        r.status = closeStatus;
        r.reviewed_by = currentAdmin().user_id;
        r.reviewed_at = new Date().toISOString();
        r.resolution_note = String(note || '').trim() || null;
        if (sanction) {
          if (['warning', 'suspend', 'ban'].indexOf(sanction) < 0) return fail('INVALID_SANCTION', '허용되지 않는 제재입니다.');
          var target = findMember(r.target_user_id);
          if (target) {
            if (sanction === 'suspend' || sanction === 'ban') {
              var d = Number(suspendDays) || 0;
              var ends = (sanction === 'suspend' && d > 0) ? new Date(Date.now() + d * 86400000).toISOString() : null;
              target.is_suspended = true;
              target.suspended_until = ends;
              target.suspended_reason = r.resolution_note || '신고 처리 결과';
            }
            addSanction(r.target_user_id, sanction, r.resolution_note || '신고 처리', reportId, sanction === 'suspend' && Number(suspendDays) > 0 ? new Date(Date.now() + Number(suspendDays) * 86400000).toISOString() : null);
          }
        }
        logAction('admin_resolve_report', 'reports', reportId, { close_status: closeStatus, sanction: sanction || null, suspend_days: suspendDays == null ? null : Number(suspendDays), note: note || null, admin_role: currentAdmin().role });
        return ok({ ok: true, report_id: reportId, status: closeStatus, sanction: sanction || null });
      },
      adjustPoints: function (userId, delta, memo) {
        var m = findMember(userId);
        if (!m) return fail('PROFILE_NOT_FOUND', '회원을 찾을 수 없습니다.');
        var d = Math.trunc(Number(delta));
        if (!d) return fail('INVALID_POINT_AMOUNT', '0이 아닌 정수 delta 가 필요합니다.');
        if (!memo || !String(memo).trim()) return fail('MEMO_REQUIRED', '조정 사유가 필요합니다.');
        var after = m.points_balance + d;
        if (after < 0) return fail('INSUFFICIENT_POINTS', '보유 포인트가 부족합니다. (보유 ' + m.points_balance + 'P, 차감 ' + (-d) + 'P)');
        m.points_balance = after;
        m.updated_at = new Date().toISOString();
        var tx = {
          id: uid('20000000', store.seq.point++),
          user_id: userId, nickname: m.nickname, delta: d, balance_after: after,
          tx_type: 'admin_adjust', ref_id: null, memo: String(memo).trim(),
          created_by_admin: currentAdmin().user_id, admin_name: currentAdmin().display_name,
          created_at: new Date().toISOString()
        };
        store.point_transactions.unshift(tx);
        var result = { applied: true, duplicate: false, ledger_id: tx.id, delta: d, balance_after: after, balance: after };
        logAction('admin_adjust_points', 'profiles', userId, { delta: d, memo: tx.memo, result: result, admin_role: currentAdmin().role });
        return ok({ ok: true, user_id: userId, result: result });
      }
    };
  }

  global.ModuAdminMock = {
    REASON_LABEL: REASON_LABEL,
    TX_TYPE_LABEL: TX_TYPE_LABEL,
    VERIFY_LABEL: VERIFY_LABEL,
    buildStore: buildStore,
    createApi: createApi
  };
})(typeof window !== 'undefined' ? window : globalThis);
