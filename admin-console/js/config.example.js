/*
 * 모두의 채팅 (Modu Chat) — 관리자 웹 콘솔 설정 예시 (config.example.js)
 *
 *  index.html 은 config.js 를 읽습니다. 실제 설정을 파일에 박아 두려면
 *  이 파일을 config.js 로 복사한 뒤 플레이스홀더를 채우세요.
 *  (권장: 파일을 고치지 말고 콘솔 화면의 [⚙ 설정] 모달에서 입력 → localStorage 저장)
 *
 *  주의:
 *    - SUPABASE_ANON_KEY 에는 Supabase 대시보드 > Project Settings > API 의
 *      "anon public" 키만 넣습니다.
 *    - service_role 키(비밀 키)는 절대 넣지 마세요. 콘솔은 JWT payload role 이
 *      service_role 인 키를 감지하면 즉시 거부합니다.
 *    - 프로젝트 참조: ezlbstggstrdrsielmyj (박순서님 실서버)
 */
window.MODU_ADMIN_CONFIG = {
  SUPABASE_URL: 'https://<PROJECT_REF>.supabase.co',
  SUPABASE_ANON_KEY: '<SUPABASE_ANON_PUBLIC_KEY_PLACEHOLDER>',
  APP_ENV: 'demo',
  USE_EDGE_FUNCTIONS: false
};
