# 🎄 오너먼트 트리

> 내 크리스마스 트리를 만들어 링크를 보내면, 친구들이 반짝이는 **3D LED 트리**에 오너먼트를 달아 메시지를 남겨 주는 롤링페이퍼 서비스.
> 메시지는 **12월 25일 0시(KST)** 가 되어야 트리 주인에게만 열립니다.

FastAPI 백엔드 역량(인증과 소셜 로그인, 도메인 검증, 시간 기반 로직, WebSocket 실시간 처리, 도배 방지, 마이그레이션, 테스트, 컨테이너 배포)을 한 프로젝트에 담은 포트폴리오용 토이 프로젝트입니다.

| PC 트리 페이지 | 모바일 첫 화면 | 모바일 불빛 달기 |
| --- | --- | --- |
| ![PC 트리](docs/screenshots/tree-pc.png) | ![모바일 첫 화면](docs/screenshots/home-mobile.png) | ![모바일 불빛 달기](docs/screenshots/write-mobile.png) |

## 주요 기능

- **이메일 가입·로그인과 카카오 로그인** (OAuth 2.0 인가 코드 방식). 어느 쪽이든 같은 서비스 JWT를 발급합니다.
- **트리 만들기와 공유 링크** `/t/{slug}`. 공개 시각은 다가오는 12월 25일 0시(KST)로 자동 설정됩니다.
- **3D LED 트리**: 드래그나 방향키로 돌려 보고, 원하는 자리를 눌러 오너먼트(볼, 별, 종, 캔디, 선물, 눈송이)를 답니다. 친구는 로그인 없이 참여합니다.
- **실시간 반영**: 같은 트리를 보는 모든 사람에게 새 오너먼트와 접속자 수가 WebSocket으로 바로 전달됩니다.
- **메시지 잠금**: 크리스마스 전에는 주인도 메시지를 볼 수 없습니다(`423 Locked`). 공개 응답에는 message 필드 자체가 없습니다.
- **도배 방지**: IP·트리별 1분 5회, 트리당 최대 100개. 메모리 또는 Redis로 동작합니다.

## 기술 스택

| 영역 | 선택 |
| --- | --- |
| 웹 프레임워크 | FastAPI, Uvicorn |
| 검증·설정 | Pydantic v2, pydantic-settings |
| ORM·마이그레이션 | SQLAlchemy 2.x, Alembic |
| DB | SQLite(개발·테스트), PostgreSQL 16(Docker Compose) |
| 인증 | PyJWT, bcrypt, 카카오 로그인 REST API(httpx) |
| 도배 방지 | 메모리 또는 Redis 7 |
| 테스트·CI | pytest, TestClient, GitHub Actions |
| 프론트엔드 | 빌드 없는 HTML, CSS, Vanilla JS, Canvas 2D로 직접 구현한 3D 렌더러 |

## 아키텍처

```mermaid
flowchart LR
    B["브라우저<br/>HTML · JS · 3D Canvas"] -- "REST (JWT)" --> R
    B <-- "WebSocket /ws/trees/{slug}" --> W
    B -- "카카오 로그인" --> K["카카오 인증 서버<br/>kauth / kapi.kakao.com"]
    K -- "인가 코드 콜백" --> R

    subgraph API["FastAPI 앱"]
        R["라우터<br/>auth · trees"]
        W["WebSocket 라우터"]
        D["의존성<br/>get_db · get_now · get_current_user<br/>get_rate_limiter · get_kakao_client"]
        M["ConnectionManager<br/>트리별 방"]
        R --> D
        R -- "BackgroundTasks로 브로드캐스트" --> M
        W --> M
    end

    D --> DB[("SQLite / PostgreSQL")]
    D --> RD[("Redis<br/>도배 방지")]
```

라우터는 요청을 받기만 하고, 인증·현재 시각·도배 방지·카카오 API 호출은 모두 의존성으로 주입됩니다. 그래서 테스트에서 DB, 시계, 카카오 클라이언트를 갈아 끼울 수 있습니다.

```
app/
├── main.py            # 앱 조립, 정적 파일, /t/{slug} 페이지
├── models.py          # User, Tree, Ornament (SQLAlchemy 2.0 타입 매핑)
├── schemas.py         # 요청/응답 스키마와 도메인 검증
├── deps.py            # 현재 사용자, 트리 조회, 소유권 검사
├── ws_manager.py      # 트리별 WebSocket 방과 브로드캐스트
├── core/              # config, security(JWT·bcrypt), clock, ratelimit, kakao
├── routers/           # auth.py, trees.py, ws.py
└── static/            # index/tree 페이지, led3d.js(3D 렌더러)
alembic/               # 마이그레이션
tests/                 # pytest 33개 함수, 파라미터 포함 40개 케이스
```

## 데이터 모델

| 테이블 | 주요 컬럼 | 비고 |
| --- | --- | --- |
| users | id, email(unique, 선택), kakao_id(unique, 선택), nickname, password_hash(선택) | 이메일 가입은 password_hash, 카카오 가입은 kakao_id로 식별 |
| trees | id, slug(unique), owner_id → users, title, theme, unlock_at | unlock_at은 생성 시 계산해 UTC로 저장 |
| ornaments | id, tree_id → trees, kind(enum), height, angle, author_name, message | 3D 원뿔 표면 좌표 (height 0.06~0.9, angle 0~360도) |

## API

서버 실행 후 [`/docs`](http://localhost:8000/docs)(Swagger)에서 바로 호출해 볼 수 있습니다.

| Method | Path | 인증 | 설명 | 주요 응답 |
| --- | --- | --- | --- | --- |
| GET | `/api/auth/providers` | 없음 | 사용 가능한 로그인 방식 | 200 |
| POST | `/api/auth/signup` | 없음 | 이메일 회원가입 | 201, 409 |
| POST | `/api/auth/login` | 없음 | 이메일 로그인(OAuth2 form), JWT 발급 | 200, 401 |
| GET | `/api/auth/kakao/login` | 없음 | 카카오 인가 페이지로 이동(state 쿠키 발급) | 307, 503 미설정 |
| GET | `/api/auth/kakao/callback` | 없음 | 인가 코드로 프로필 조회 후 가입/로그인, `/#token=` 으로 이동 | 307, 400 |
| GET | `/api/auth/me` | 필요 | 내 정보 | 200, 401 |
| POST | `/api/trees` | 필요 | 트리 생성 | 201 |
| GET | `/api/trees/me` | 필요 | 내 트리 목록 | 200 |
| GET | `/api/trees/{slug}` | 없음 | 트리 공개 조회(메시지 제외), 남은 초 | 200, 404 |
| PATCH | `/api/trees/{slug}` | 주인 | 제목·테마 수정 | 200, 403 |
| DELETE | `/api/trees/{slug}` | 주인 | 트리 삭제 | 204, 403 |
| POST | `/api/trees/{slug}/ornaments` | 없음 | 오너먼트 달기 | 201, 422, 429, 409 |
| GET | `/api/trees/{slug}/messages` | 주인 | 메시지 열람 | 200, 423, 403 |
| DELETE | `/api/trees/{slug}/ornaments/{id}` | 주인 | 오너먼트 삭제 | 204, 403, 404 |
| WS | `/ws/trees/{slug}` | 없음 | 실시간 이벤트 | `ornament_added`, `ornament_removed`, `viewers` |

오너먼트 달기 요청 예시:

```json
POST /api/trees/Xk3p9QaZ/ornaments
{ "kind": "star", "height": 0.42, "angle": 135, "author_name": "루돌프", "message": "메리 크리스마스!" }
```

## 설계 결정

**1. 메시지 잠금과 테스트 가능한 시계.** 공개 시각은 설정한 타임존(기본 Asia/Seoul)의 12월 25일 0시를 UTC로 바꿔 트리에 저장합니다. 규칙이 바뀌어도 이미 만든 트리의 약속은 그대로입니다. 12월 26일 이후 만든 트리는 다음 해에 열립니다. 현재 시각은 `get_now` 의존성이라 테스트에서 크리스마스 전후를 재현합니다. 잠긴 상태는 403이 아니라 **423 Locked** 로 응답해 "권한 없음"과 "아직 때가 아님"을 구분합니다.

**2. 3D 좌표를 그대로 저장.** 오너먼트는 화면 픽셀이 아니라 원뿔 표면의 `(height, angle)` 로 저장합니다. 화면 크기나 트리를 돌린 방향과 상관없이 늘 같은 자리에 붙어 있고, 범위 검증은 Pydantic 필드 제약 한 줄로 끝납니다. 프론트의 `led3d.js` 와 백엔드 `schemas.py` 가 같은 상수를 씁니다.

**3. 의존성 없는 3D 렌더러.** three.js 없이 Canvas 2D에 직접 원근 투영합니다. 나선형 전구 210개, 흩뿌린 전구 90개, 잎 1,400개를 깊이 순으로 그리고 전구는 가산 합성으로 빛나게 합니다. 자리를 고를 때는 누른 화면 좌표와 가장 가까운 원뿔 앞면의 점을 찾아 `(height, angle)` 로 되돌립니다. 키보드 사용자는 방향키로 돌리고, 폼을 열면 정면 자리가 기본으로 잡힙니다. 움직임 줄이기 설정에서는 회전과 깜빡임을 멈춥니다.

**4. 카카오 로그인.** 백엔드가 인가 페이지로 보내고, 콜백에서 인가 코드를 토큰으로 바꿔 `/v2/user/me` 로 회원번호와 닉네임을 받습니다. 카카오 토큰은 저장하지 않고 우리 서비스 JWT를 발급하므로 이후 API는 로그인 방식을 몰라도 됩니다. CSRF 방지용 `state` 는 HttpOnly 쿠키로 대조합니다. 카카오 이메일은 검수가 필요한 동의 항목이라 선택 값으로 두었고, 검증된 이메일만 저장합니다.

**5. 실시간 업데이트.** 트리별 방에 WebSocket을 모아 두고, 저장이 끝난 뒤 `BackgroundTasks` 로 브로드캐스트합니다. 브로드캐스트에도 메시지는 담지 않습니다.

**6. 도배 방지.** 같은 인터페이스의 메모리 구현과 Redis 구현(`INCR` + `EXPIRE NX`)을 두고 `REDIS_URL` 유무로 고릅니다. 초과 시 429와 `Retry-After` 를 돌려줍니다.

**알려진 한계.** WebSocket 방이 프로세스 메모리에 있어 서버를 여러 대로 늘리면 Redis Pub/Sub 중계가 필요합니다. DB 드라이버는 동기 방식입니다.

## 실행하기

### 환경 변수 (.env)

프로젝트 폴더에 `.env` 파일을 만들고 아래 값을 채웁니다. 이 파일은 비밀 값이 들어가므로 `.gitignore`로 저장소에서 제외됩니다. 아무것도 넣지 않아도 SQLite와 이메일 로그인으로 동작합니다.

```dotenv
# 32자 이상 임의 문자열: python -c "import secrets; print(secrets.token_urlsafe(48))"
JWT_SECRET=
# 기본값 sqlite:///./xmas.db
# DATABASE_URL=postgresql+psycopg://user:pass@host:5432/db
# REDIS_URL=redis://localhost:6379/0
UNLOCK_TIMEZONE=Asia/Seoul

# 카카오 로그인. 비워 두면 카카오 버튼이 숨겨집니다.
KAKAO_REST_API_KEY=
KAKAO_CLIENT_SECRET=
KAKAO_REDIRECT_URI=http://localhost:8000/api/auth/kakao/callback
```

### 로컬 (SQLite)

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload
```

http://localhost:8000 에서 화면을, http://localhost:8000/docs 에서 API를 볼 수 있습니다.

### Docker Compose (PostgreSQL + Redis)

```bash
docker compose up --build
```

앱이 뜰 때 `alembic upgrade head` 가 먼저 실행됩니다.

### 테스트

```bash
pytest
```

외부 서비스 없이 40개 케이스가 돕니다. 인메모리 SQLite, 가짜 시계, 가짜 카카오 클라이언트를 `dependency_overrides` 로 끼웁니다. CI(`.github/workflows/test.yml`)는 pytest와 함께 `alembic check` 로 모델과 마이그레이션이 어긋나지 않았는지도 확인합니다.

## 카카오 로그인 설정

1. [Kakao Developers](https://developers.kakao.com) 에서 애플리케이션을 만듭니다.
2. **앱 키** 의 REST API 키를 `KAKAO_REST_API_KEY` 에 넣습니다.
3. **카카오 로그인** 을 켜고, Redirect URI에 `http://localhost:8000/api/auth/kakao/callback` 을 등록합니다(배포 시 실제 도메인도 추가).
4. **동의항목** 에서 닉네임을 설정합니다. 이메일은 선택입니다.
5. **보안** 의 Client Secret을 쓰는 경우 `KAKAO_CLIENT_SECRET` 에 넣습니다.

키를 비워 두면 카카오 버튼이 숨겨지고 `/api/auth/kakao/login` 은 503을 돌려줍니다.
