/*
 * sprint-100m-party 설정 파일
 * ------------------------------------------------------------
 * 실시간 방(폰 여러 대 동시 접속)을 쓰려면 Firebase Realtime Database의
 * databaseURL을 아래 따옴표 안에 붙여넣고 저장하면 됩니다.
 * (TV/폰 화면의 [⚙️ 실시간 방 서버 연결] 버튼에서 입력해도 됩니다.
 *  화면에서 입력한 값이 있으면 이 파일보다 우선 적용돼요.)
 *
 * 예시:
 * firebaseDatabaseURL: "https://sprint-party-default-rtdb.asia-southeast1.firebasedatabase.app"
 *
 * 비워 두면? AI 봇 연습 / 2인 대결은 그대로 잘 동작하고,
 * 실시간 방을 만들 때만 "서버 주소를 넣어 주세요" 안내가 나옵니다.
 * 만드는 방법은 README.md를 보세요!
 */
window.SPRINT_CONFIG = {
  firebaseDatabaseURL: "https://sprint100-default-rtdb.asia-southeast1.firebasedatabase.app"
};
