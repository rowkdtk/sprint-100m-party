# 🏃 100m 달리기 파티 (sprint-100m-party)

모임·술자리용 **100m 달리기 웹게임**입니다.
TV 큰 화면(전광판)에 트랙을 띄우고, 친구들은 각자 폰으로 QR을 찍어 입장해 버튼을 연타해요.
**TV가 없어도 괜찮아요!** 폰 하나가 방장이 되어, 각자 폰 화면 위쪽의 미니 트랙을 보며 다 같이 달릴 수 있어요.

- 🌐 **바로 플레이**: <https://rowkdtk.github.io/sprint-100m-party/>
- 📱 **폰 참가자 화면**: <https://rowkdtk.github.io/sprint-100m-party/player.html> (방 코드/QR로 입장)
- 💻 **소스 코드**: <https://github.com/rowkdtk/sprint-100m-party>
- 빌드 도구 없음! 순수 HTML + CSS + JS 파일만으로 동작해요.

> ⚠️ **수정 후 배포 주의**: 이 저장소의 GitHub Pages는 **`gh-pages` 브랜치**를 바라보고 있어요. 아래처럼 하면 한 번에 반영됩니다.
> ```bash
> ./deploy.sh "봇 속도 조정"          # main + gh-pages 둘 다 자동 push
> ```
> 스크립트를 안 쓰고 손으로 할 땬라면:
> ```bash
> git push                       # main 올리기
> git push origin main:gh-pages  # 사이트에 반영! (1~2분 뒤 자동 배포)
> ```
> (저장소 → Settings → Pages에서 Branch를 `main` / `/ (root)`로 바꿔 두면, 이후엔 `git push`만으로 자동 배포돼요)

---

## 🎮 이렇게 놀아요

| 모드 | 준비물 | 설명 |
|---|---|---|
| 🤖 **AI 봇 연습·시연** | TV 또는 폰 1대 | 서버 없이 바로! 나(1번 레인) + AI 봇 3·5·7명 → **최대 8레인 풀 경기**. `Space` 키 또는 화면 아래 **달리기!** 버튼 연타 |
| 👥 **2인 분할 대결** | TV 또는 노트북 1대 | 같은 화면에서 1P vs 2P. **1P = A / S**, **2P = K / L** 번갈아 누르기 (또는 아래 좌·우 버튼 터치) |
| 🌐 **실시간 방 (최대 8명)** | TV(전광판) + 각자 폰 | TV에 방 코드(4자리)+QR이 떠요. 폰으로 QR 찍고 닉네임·캐릭터 고르고 입장 → 전원 **폰 올인원 화면**에서 달려요 |
| 📱 **폰 올인원 방 (TV 없이!)** | 폰만 (방장 1명 + 친구들) | 방장 폰에서 **이 폰으로 방 만들기** → QR/코드 공유 → 방장 폰도 함께 달려요. 모든 폰 화면 **위쪽에 미니 트랙 + 실시간 순위**, **아래에 초대형 연타 버튼** |

### 🏁 게임 규칙 (아주 간단)

- 100m 완주에는 **연타 70번**이 필요해요. (좌·우 버튼 아무거나! 번갈아 누르면 두 배로 편해요)
- 키보드는 **꾹 누르고 있으면 안 되고**, 톡톡 실제로 연타해야 해요.
- 3 · 2 · 1 · 출발! 카운트다운 뒤 출발하고, 먼저 결승선을 끊으면 결승 테이프가 펑! 🎉 폭죽이 터져요.
- 최종 기록(초)과 순위가 나오고, **꼴찌에게는 "오늘 한 잔 🍺" 벌칙**이 기다립니다.

### 📱 폰 올인원 화면이란?

TV가 없는 술자리에서도 아무 문제 없어요.

- **TV가 있을 때**: TV(`index.html`)에 전광판을 크게 띄우고, 각자 폰(`player.html`)으로 입장해 연타. 폰 화면에도 미니 트랙이 같이 나와서 폰만 보고 달려도 돼요.
- **TV가 없을 때**: 한 명이 폰에서 **[📱 이 폰으로 방 만들기 (TV 없이!)]** → 방 코드 4자리와 QR이 만들어져요. 친구들은 각자 폰으로 입장 → 위쪽 **8레인 미니 트랙 + 실시간 순위**를 보면서 아래 **초대형 달리기! 버튼**을 연타!
- 방은 **최대 8명(8레인)**까지 들어올 수 있어요. 레인마다 색이 다르고, 캐릭터는 겹치지 않게 자동으로 배정돼요.

---

## 🚀 사용 방법

### 1) 그냥 바로 해 보기 (설정 없음)

1. TV/PC/폰 브라우저에서 <https://rowkdtk.github.io/sprint-100m-party/> 열기
2. **🤖 AI 봇 연습·시연** → 봇 7명(8레인 풀) 선택 → **[🏁 바로 달리기!]** → `Space` 연타!
3. 또는 **👥 2인 분할 대결**로 1P(A/S) vs 2P(K/L)
4. 폰에서 혼자 해 보고 싶으면 <https://rowkdtk.github.io/sprint-100m-party/player.html> 열고 맨 아래 **[🤖 봇 연습!]** (AI 봇 7명 = 8레인 풀)
   - 같은 화면에서 연타하니 노트북/태블릿이 더 편해요.

> 소리는 오른쪽 위 🔊 버튼으로 끄고 켤 수 있어요. TV는 오른쪽 위 ⛶ 버튼(전체 화면)을 누르면 딱 좋아요.

### 2) 여러 명이 실시간으로 하려면: 무료 Firebase 주소 1개만!

폰 여러 대가 서로의 진행 상황을 실시간으로 주고받으려면 **무료 "실시간 서버"**가 한 개 필요해요. 아래 순서대로 하면 **5분이면 끝**나고, **요금은 0원**이에요. (Firebase Realtime Database의 무료 Spark 요금제 — 카드 등록 없음)

#### ① Firebase 프로젝트 만들기

1. <https://console.firebase.google.com> 접속 → 구글 계정 로그인
2. **[프로젝트 만들기]** → 프로젝트 이름 아무거나 (예: `sprint-100m-party`) → Google Analytics는 꺼도 됨 → **[만들기]**
3. 왼쪽 메뉴에서 **빌드(Build) → Realtime Database** 클릭
4. **[데이터베이스 만들기]**
   - 위치 선택: **싱가포르 `asia-southeast1`** 추천 (한국에서 가장 가까움) → [다음]
   - 보안 규칙: **"테스트 모드로 시작"** 선택 → **[사용 설정]**
5. 데이터 화면 위쪽(또는 규칙 탭)에 나오는 주소를 복사해요. 모양은 이렇게 생겼어요:
   ```
   https://내프로젝트-default-rtdb.asia-southeast1.firebasedatabase.app
   ```
   (끝에 `/` 는 빼도 돼요)

#### ② 이 게임에 주소 알려 주기 (아래 둘 중 하나)

- **방법 A — 화면에서 입력 (가장 쉬움)**
  1. TV 화면 오른쪽 위 **[⚙️ 실시간 방 서버 연결]** 클릭
  2. 복사한 주소를 붙여넣기 → **[연결 테스트]** → "연결 성공!" 확인 → **[저장]**
  3. 홈 화면에 🟢 **실시간 서버 연결됨** 이 뜨면 끝!
  4. **[📱 방 만들기 (4자리 코드 + QR)]** → QR을 폰으로 찍으면 **폰은 주소를 따로 입력할 필요 없어요** (QR 링크에 주소가 함께 담겨 있어요)
- **방법 B — 코드에 고정 (모든 기기에 자동 적용)**
  1. `js/config.js` 파일을 열어요
  2. 아래처럼 `firebaseDatabaseURL` 값에 주소를 넣고 저장 → 커밋 → GitHub에 push
     ```js
     window.SPRINT_CONFIG = {
       firebaseDatabaseURL: "https://내프로젝트-default-rtdb.asia-southeast1.firebasedatabase.app"
     };
     ```
  3. 이제 TV든 폰이든 `player.html`을 직접 열어도 주소가 자동으로 설정돼요.

> ⚠️ **"테스트 모드"는 30일 뒤 만료돼요.** 계속 쓰려면 Firebase 콘솔 → Realtime Database → **규칙(Rules)** 탭에서 아래처럼 바꿔 주세요. (모임·술자리용 임시 게임이므로 방 코드만 알면 읽고 쓸 수 있게 열어 두는 설정이에요. **이름·전화번호 같은 개인정보는 넣지 마세요!**)
> ```json
> {
>   "rules": {
>     "rooms": {
>       ".read": true,
>       ".write": true
>     }
>   }
> }
> ```
> 끝난 모임의 방 데이터가 남기 싫으면 콘솔 데이터 화면에서 `rooms` 항목을 지우면 돼요. (방장이 화면의 [방 닫기]를 누르면 그 방은 바로 지워져요)

#### ③ 실시간 방 열기 (TV가 있는 경우)

1. TV에서 <https://rowkdtk.github.io/sprint-100m-party/> → **📱 방 만들기** → 방 코드(4자리) + QR 등장
2. 친구들은 폰 카메라로 QR을 찍거나, `player.html`에서 방 코드를 입력 → 닉네임·캐릭터 고르고 **[입장하기]**
3. TV 오른쪽 "참가자 N / 8"에 들어온 사람들이 차례대로 나타나요 → **[🚀 경기 시작!]**
4. 3·2·1·출발! → 폰 화면 아래 **달리기!** 버튼 연타 → TV 트랙 위에서 캐릭터들이 질주! 🏃💨
5. 다 들어오면 결과/폭죽 → **[🔁 한 번 더 (같은 멤버)]**로 로비로 돌아가 다음 판!

#### ④ 실시간 방 열기 (TV가 없는 경우 — 폰 올인원)

1. 방장 폰에서 <https://rowkdtk.github.io/sprint-100m-party/player.html> 열기 (QR 링크로 들어왔다면 이미 서버 주소가 설정돼 있어요. 직접 열었다면 입장 화면 아래 **[⚙️ 실시간 서버 주소 직접 입력]** 에서 Firebase 주소를 한 번 넣어 주세요 → 저장)
2. 닉네임·캐릭터 고르고 **[📱 이 폰으로 방 만들기 (TV 없이!)]**
3. 방 코드/QR/링크가 나오면 친구들에게 공유 → 친구들은 각자 폰으로 QR 촬영 또는 방 코드 입력 → 입장
4. 방장 폰에서 **[🚀 경기 시작!]** → 방장 폰도 1번 레인으로 함께 달려요!
5. 모든 폰 화면 위쪽엔 **미니 트랙 + 실시간 순위**, 아래엔 **초대형 달리기! 버튼**! 결과가 끝나면 방장 폰의 **[🔁 한 번 더 (같은 멤버)]**로 계속 놀 수 있어요.

> 💡 카카오톡 안에서 링크를 열면 일부 기능이 제한될 수 있어요. **외부 브라우저(사파리/크롬)로 열기**를 눌러 주세요.

---

## 🛠 Google Antigravity에서 불러와 직접 수정하기

이 저장소는 **빌드 도구가 없는 순수 HTML/CSS/JS**라서, 구글의 AI 코딩 도구 **Google Antigravity**에서 불러와 말로 시켜서 고치기 좋아요.

### 1) 저장소 불러오기

1. <https://antigravity.google> 에서 Antigravity 설치 → 구글 계정으로 로그인
2. 에디터에서 **GitHub 연동**(또는 "Clone Repository") → 아래 주소를 클론해요:
   ```
   https://github.com/rowkdtk/sprint-100m-party.git
   ```
   (또는 GitHub 페이지의 초록색 **[Code]** 버튼에서 주소 복사)
3. 폴더를 열면 `index.html`, `player.html`, `js/`, `css/` 가 보여요.

### 2) 내 컴퓨터에서 미리 보기

- Antigravity 터미널에서:
  ```bash
  python3 -m http.server 8080
  ```
  (또는 `npx serve .`)
  → 브라우저에서 `http://localhost:8080/index.html`, `http://localhost:8080/player.html`
- `index.html` 파일을 그냥 더블클릭해서 열어도 **AI 봇 연습 / 2인 대결**은 바로 돼요. (실시간 방·QR은 배포 주소에서 쓰는 걸 추천!)

### 3) Antigravity 에이전트에게 이렇게 시켜 보세요 (예시)

- "AI 봇들이 너무 빨라. 초보도 이길 수 있게 봇 속도를 조금 낮춰 줘." → `js/bots.js`
- "100m를 50m로 바꿔 줘. 더 빨리 끝나게." → `js/common.js`의 `TAPS_TO_FINISH`
- "꼴찌 벌칙 문구를 '노래 한 곡 부르기 🎤'로 바꿔 줘." → `js/host.js`, `js/player.js`
- "캐릭터 이모지 10개 더 추가해 줘." → `js/common.js`의 `CHARACTERS`
- "트랙 색깔을 파란색 계열로 바꿔 줘." → `css/track.css`의 `:root` 색 변수
- "결승선을 지날 때 폭죽을 더 많이 터뜨려 줘." → `js/fx.js`, `js/host.js`

### 4) 수정한 내용 배포하기

**가장 간단한 방법 — 준비된 스크립트 사용 (main + 사이트 동시 배포)**
```bash
./deploy.sh "봇 속도 조정"
```

손으로 할 때:
```bash
git add -A
git commit -m "봇 속도 조정"
git push                          # ① 소스(main) 올리기
git push origin main:gh-pages      # ② 실제 사이트(gh-pages)에 반영
```
push하고 1~2분 뒤 <https://rowkdtk.github.io/sprint-100m-party/> 에 자동 반영돼요.
(현재 GitHub Pages는 `gh-pages` 브랜치를 바라보고 있어서 ②번이 필요해요. 저장소 → **Settings → Pages → Branch**를 `main` / `/ (root)`로 바꿔 두면 ②번 없이 `git push`만으로도 배포됩니다. — **Actions** 탭에 `pages build and deployment`가 초록불이면 성공!)

---

## 📁 파일 구조 (수정 가이드)

```
sprint-100m-party/
├── index.html        # 🖥 TV 전광판 화면 (홈 / 로비 / 레이스 / 결과 + 설정 모달)
├── player.html       # 📱 폰 참가자 화면 (입장 / 대기 / 폰 올인원 로비 / 미니 트랙 레이스 / 결과)
├── deploy.sh         # 수정 후 main + gh-pages 한 번에 배포하는 스크립트
├── css/
│   ├── common.css    # 색 변수(:root), 버튼, 카운트다운, 결과 목록, 모달 공통
│   ├── track.css     # 트랙 스타일 (TV 전체 트랙 + 폰 미니 트랙)
│   ├── host.css      # TV 전광판 화면 전용
│   └── player.css    # 폰 화면 전용
├── js/
│   ├── config.js     # ⭐ Firebase databaseURL 적는 곳
│   ├── qrcode.js     # QR 코드 생성 라이브러리 (qrcode-generator, MIT, 오프라인 OK)
│   ├── common.js     # ⭐ 게임 규칙 상수(TAPS_TO_FINISH), 캐릭터 목록, 레인 색, 공통 함수
│   ├── sound.js      # Web Audio 효과음 (삐-삐-삐-빵!, 발걸음, 결승 팡파르)
│   ├── fx.js         # 결승 폭죽/색종이 캔버스 효과
│   ├── bots.js       # ⭐ AI 봇 이름·속도 범위
│   ├── net.js        # Firebase REST 통신 (방/참가자 읽고 쓰기)
│   ├── room-host.js  # 온라인 방 "방장" 로직 (TV 전광판·폰 방장이 같이 사용)
│   ├── track.js      # 트랙 그리기 (전체 트랙 / 미니 트랙)
│   ├── host.js       # TV 전광판 앱 로직
│   └── player.js     # 폰 앱 로직 (게스트 / 폰 방장 / 봇 연습)
├── LICENSE
└── README.md
```

**자주 바꾸고 싶은 값 TOP 5**

| 바꾸고 싶은 것 | 파일 | 찾을 것 |
|---|---|---|
| 완주에 필요한 연타 횟수 | `js/common.js` | `TAPS_TO_FINISH = 70` |
| AI 봇 난이도 | `js/bots.js` | `BOT_TPS_MIN`, `BOT_TPS_MAX` (초당 연타 수) |
| 캐릭터 이모지 | `js/common.js` | `CHARACTERS` |
| 레인 색깔 | `js/common.js` | `TEAM_COLORS` (1~8번 레인) |
| Firebase 주소 | `js/config.js` | `firebaseDatabaseURL` |

---

## ❓ 자주 묻는 질문 / 제한사항

- **실시간 방이 안 만들어져요**: 홈 화면 상태가 "⚪ 미설정"이면 `js/config.js` 또는 [⚙️ 실시간 방 서버 연결]에 Firebase 주소를 넣어 주세요. [연결 테스트]로 읽기·쓰기가 되는지 확인할 수 있어요.
- **"Firebase 권한이 막혀 있어요" 가 나와요**: 콘솔 → Realtime Database → 규칙(Rules)에서 `.read`/`.write`가 허용인지 확인하세요. (테스트 모드는 30일 후 만료)
- **폰에서 소리가 안 나요**: 휴대폰 브라우저는 화면을 한 번 터치한 뒤부터 소리가 나요. 조용히 하고 싶으면 🔇 버튼.
- **온라인 기록의 정확도**: 기록은 방장(TV 또는 폰 방장)이 도착 신호를 받은 순간을 기준으로 재요. 네트워크 상태에 따라 약 0.1초 정도의 오차가 생길 수 있어요.
- **무료 한도**: Firebase Spark 요금제는 동시 접속 100명, 저장 1GB, 월 다운로드 10GB까지 무료예요. 모임·술자리용으로 충분하고 카드 등록도 필요 없어요.
- **방 정리**: 방장이 [방 닫기]를 누르면 방 데이터가 삭제돼요. 방장이 앱을 그냥 닫았다면 Firebase 콘솔에서 `rooms`를 지우거나 그냥 두어도 동작에는 문제없어요.
- **지원 브라우저**: 최신 아이폰 사파리 / 안드로이드 크롬 / PC 크롬·엣지·사파리. (카카오톡 인앱 브라우저는 외부 브라우저로 여는 걸 추천)
- **QR 라이브러리**: [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT License, © Kazuhiko Arase) — `js/qrcode.js`에 포함되어 인터넷 없이도 QR이 만들어져요.


---

## ❄️ 눈싸움 서바이벌 (2026-12 추가)

모임·송년회·점심 내기용 **눈싸움 서바이벌** 게임이 함께 들어 있어요. 같은 저장소·같은 Firebase를 쓰지만 방은 `rooms/snowball_XXXX`로 완전히 분리되어 100m 달리기와 섞이지 않아요.

- 🖥️ **전광판(방장)**: <https://rowkdtk.github.io/sprint-100m-party/snowball.html>
- 📱 **폰 참가자**: <https://rowkdtk.github.io/sprint-100m-party/snowball-play.html> (QR·방 코드로 입장, 최대 16명)
- 🤖 **혼자 연습**: 두 화면 모두에서 AI 봇(3·5·7명)과 바로 플레이

### 게임 규칙
- **꾹 눌러 눈덩이 모으기**: 누르고 있는 동안 게이지가 차요(1.2초에 100%). 짧게 톡 = 작은 눈덩이(1), 35%↑ = 큰 눈덩이(2), **80%↑ = 👑 왕눈덩이(3 + 넉백·화면 흔들림)**
- **타겟**: 상대 칩을 눌러 저격하거나 🎯 랜덤 모드로 자동 선택
- **🔥 피버**: 15초마다 5초간 공격력 2배 · **75초 뒤 서든데스**는 3배
- **🛡 얼음 방패**: 8초마다 1번, 1.5초간 공격을 한 번 막아요
- 체력 20, 마지막 1인이 남으면 우승 🏆 (킬왕·생존왕 배지, 폭죽)

### 파일
| 파일 | 설명 |
|---|---|
| `snowball.html` / `snowball-play.html` | 전광판·폰 화면 |
| `js/snowball-common.js` | 규칙 상수(체력·차지 시간·피버 주기 등)와 자리 배치 |
| `js/snowball-sim.js` | 게임 규칙 엔진 + AI 봇 |
| `js/snowball-arena.js` | 설원 아레나 캔버스(60fps rAF, 파티클·팝업) |
| `js/snowball-sound.js` | Web Audio 합성 효과음 |
| `js/snowball-net.js` | Firebase Realtime Database REST 동기화(`rooms/snowball_XXXX`) |
| `js/snowball-host.js` / `js/snowball-play.js` | 화면별 조작·방 진행 |

> 값 바꾸기: `js/snowball-common.js`의 `MAX_HP`, `CHARGE_MS`, `FEVER_PERIOD_MS`, `SHIELD_CD_MS`만 고치면 게임 밸런스가 바뀝니다.

즐거운 모임 되세요! 🍻🏃💨
