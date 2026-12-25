# 모두의 채팅 — 관리자 웹 콘솔 v2 (`admin-console/`)

> **무빌드 · 무CDN 정적 웹 앱** — `index.html` 을 브라우저로 열거나 GitHub Pages 에 그대로 올리면 동작합니다.
> 설정이 없으면 자동으로 **DEMO/MOCK** (오프라인 데모 데이터), Supabase URL + **anon public** 키를 입력하면 **LIVE** 로 전환됩니다.
>
> **v2 변경**: 화면에서 운영 기록(감사 로그) 메뉴·대시보드 미리보기·열람 안내 배지를 제거했고, 회원 상세의 참여 채팅방은 클릭 즉시 최근 채팅 기록이 열립니다. 서버 DB(`admin_audit_log`) 내부 기록은 그대로 유지됩니다 → `docs/07-admin-console-v2-changes.md`

---

## 1. 파일 구성

```
admin-console/
├─ index.html                  ← 진입점 (js/config.js → mock-data.js → supabase-admin-client.js → app.js)
├─ styles.css                  ← 다크 테마 관리자 UI (외부 폰트/CDN 없음)
├─ README.md                   ← 이 문서 (v2)
└─ js/
   ├─ config.js                ← 공개 설정 + DEMO/LIVE 판정 + service_role JWT 즉시 거부 가드
   ├─ config.example.js        ← 설정 예시(플레이스홀더만, 로드되지 않음)
   ├─ mock-data.js             ← DEMO/MOCK 결정적 데이터 + API (LIVE RPC 와 동일 응답 모양)
   ├─ supabase-admin-client.js ← fetch 기반 경량 클라이언트(Auth 비밀번호 로그인·RPC·EDGE·select)
   └─ app.js                   ← 화면·이벤트·8종 액션·신고 판단 자료·최근 채팅 기록 즉시 조회
```

## 2. 빠른 시작

### DEMO/MOCK (기본)
- `admin-console/index.html` 을 브라우저로 그냥 엽니다.
- 상단 배지가 **DEMO/MOCK** 이면 끝입니다. 회원 24명·신고 9건·포인트 원장·채팅방/메시지 목 데이터로 모든 기능을 누를 수 있습니다.

### LIVE 로 전환
1. Supabase 프로젝트(박순서님 실서버: `ezlbstggstrdrsielmyj`)에 `005_admin_console.sql` → `006_admin_console_quick_chat.sql` 순서로 적용 → `docs/07-admin-console-v2-changes.md` §3.
2. `admin_users` 에 관리자 계정 등록 → `docs/06-admin-console-guide.md` §3 (비밀번호는 Supabase Auth 에서 직접 설정, SQL 에 넣지 않음).
3. 콘솔 우측 상단 **[⚙ 설정]** 모달에서
   - Supabase URL: `https://ezlbstggstrdrsielmyj.supabase.co`
   - Supabase Anon Key: Supabase 대시보드 **anon public** 키
   → **[저장하고 연결]** → **LIVE** 배지 + 이메일/비밀번호 로그인 화면.
4. 관리자 계정으로 로그인하면 `admin_users(is_active=true)` 확인 후 대시보드에 들어갑니다.
   - 일반 회원 계정은 자동 로그아웃 + "관리자 권한이 없습니다" 차단 안내.

> ⛔ **service_role 키(비밀 키)는 절대 넣지 마세요.** 설정 저장·설정 판정(`config.js`), 클라이언트 생성(`supabase-admin-client.js`), 로그인 화면 모두에서 JWT payload `role=service_role` 을 감지하면 즉시 거부합니다.

### GitHub Pages 배포
```bash
# 저장소에 admin-console/ 폴더를 그대로 올리고 Settings → Pages
#   Source: Deploy from a branch → main / (root)  →  https://<user>.github.io/<repo>/admin-console/
# 또는 admin-console/ 만 gh-pages 브랜치 루트로 배포 → https://<user>.github.io/<repo>/
```
- 빌드 단계 없음 · 외부 CDN 없음 · `noindex` 메타로 검색 색인 차단.
- 공개 저장소라도 anon public 키와 관리자 이메일만 알 수 있을 뿐, **비밀번호·service_role 키·회원 원문 데이터는 포함되지 않습니다** (모든 데이터는 로그인 + RLS/RPC 관리자 검증 후에만 로드).
- 관리자 계정 보호를 위해 Supabase Auth 에서 **MFA(2단계 인증)** 활성화를 권장합니다.

## 3. 기능 요약 (v2)

| 화면 | 내용 |
|---|---|
| 대시보드 | KPI 6종: 전체 회원 · 승인 대기 · 인증 완료 · 정지 회원 · 미처리 신고 · 총 유통 포인트 + 승인 대기 회원(최근 5명) 미리보기 |
| 회원·인증 | 검색(닉네임·지역·직업·UUID) + 상태/성별/지역/인증 필터, 상세 모달, **8종 액션**: 인증 승인/반려(`set_verification`), 휴대폰 인증(`verify_phone`), 정지(`suspend`), 복구(`reinstate`), 포인트 조정(`adjust_points`), 신고 조치/기각(`resolve_report`), 목록 조회(`list_pending`·`list_reports`) |
| 회원 상세 → 참여 채팅방 | 참여 채팅방 목록(`admin_list_user_rooms`) → **채팅방을 클릭하면 사유 입력 없이 최근 채팅 기록이 바로 열림**(`admin_get_room_messages`, 기본 사유 `'관리자 즉시 조회'`). 삭제된 메시지는 "삭제됨"으로 구분 표시됩니다. |
| 신고 관리 | 상태 필터, **상세·판단 자료**: ① 문제 메시지 원문 + 앞뒤 각 15건 대화 맥락(신고 대상 메시지 하이라이트·삭제 메시지 구분) ② 신고자/피신고자 프로필 요약(닉네임·성별·지역·인증·가입일, 회원 상세 이동) ③ 피신고자 누적 신고 건수(전체/대기/조치/기각)와 `user_sanctions` 전체 이력 → 조치(`resolved`) 또는 기각(`dismissed`) + 제재(경고/정지/영구정지) |
| 포인트 내역 | `point_ledger` 원장 — 회원(닉네임/UUID/메모)별·유형별 필터 |

**v2에서 화면에서 제거된 것**: 좌측 `감사 로그` 메뉴·뷰(필터/JSON/CSV 내보내기), 대시보드 `최근 감사 로그` 미리보기, 신고 상세·회원 상세·채팅 조회 화면의 `열람 감사 로그 기록됨` 배지·안내 문구.

## 4. 개인정보 · 내부 열람 기록 (화면 미노출 · DB 유지)

- 화면에는 표시하지 않지만, 서버 DB `admin_audit_log` 에는 **조회 시마다 자동 기록이 그대로 남습니다**:
  - 신고 판단 자료 열람(`admin_get_report_context`) → `view_report_context`(관리자 ID · report_id · room_id · message_id · 표시 건수 · 시각)
  - 최근 채팅 기록 조회(`admin_get_room_messages`) → `view_user_chat_precheck`(관리자 ID · target_user_id · room_id · reason · 조회 건수 · 시각). 사유를 입력하지 않으면 `reason='관리자 즉시 조회'`, `reason_defaulted=true` 로 기록됩니다.
- **최소 열람 원칙**: 회원 상세의 채팅 기록은 운영상 필요할 때만 확인하고, 확인한 내용을 외부에 공유·보관하지 않습니다.
- 채팅 원문·프로필 요약은 **활성 관리자(`admin_users.is_active=true`)만** 열람 가능하며, 모든 조회 RPC 는 `SECURITY DEFINER` + 내부 `private.require_admin()` 검증을 거칩니다. `phone_hash`·전화번호 원문·이메일은 반환하지 않습니다.
- 내부 기록은 `admin_audit_log` 에 append-only 로 보존됩니다. 보관 기간·파기 절차·법적 근거는 `docs/07-admin-console-v2-changes.md` §5~§6 및 법무 검토로 확정해야 합니다.
- 실서비스 적용 전 **대한민국 개인정보 보호법 · 통신비밀보호법 등 관련 법령에 대한 변호사/법무 검토가 필수**입니다.

## 5. 테스트

```bash
# 1) DB: 로컬 PostgreSQL 16.2 (pgserver) — 001→006 적용 + 관리자 RPC/권한/즉시 조회/내부 기록
PYTHONPATH=/workspace/.tools/pgserver python3 tools/db_smoke_test.py

# 2) jsdom: DEMO 전체 화면·8종 액션·신고 판단 자료·즉시 조회·감사 로그 UI 0건·service_role 가드
NODE_PATH=/workspace/.tools/jsdomtest/node_modules /workspace/.tools/node/bin/node tools/smoke-test-admin-console.js
```

자세한 v1→v2 변경 내역·`006` 적용 절차·법무 유의사항은 **`docs/07-admin-console-v2-changes.md`**, v1 기준 배포·관리자 등록·법무 문구 초안은 **`docs/06-admin-console-guide.md`** 를 보세요.
