from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_serializer

from app.core.clock import as_utc
from app.models import OrnamentKind

# 3D 트리(원뿔) 표면 좌표. 프론트엔드 led3d.js의 CONE과 같은 값을 쓴다.
# height: 바닥 0 ~ 꼭대기 1, angle: 트리 축을 도는 각도(도 단위, 0 이상 360 미만)
ORNAMENT_MIN_HEIGHT = 0.06
ORNAMENT_MAX_HEIGHT = 0.90

Nickname = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]

Theme = Annotated[str, Field(pattern=r"^(warm|rainbow|ice)$")]

# 트리 페이지에서 재생할 캐롤. 프론트엔드 carol.js의 SONGS id와 같다.
Carol = Annotated[str, Field(pattern=r"^(jingle|silent|wish)$")]


class UTCModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    @field_serializer("*", when_used="json")
    def _utc(self, v):  # datetime은 항상 UTC(ISO 8601, +00:00)로 내보낸다
        return as_utc(v).isoformat() if isinstance(v, datetime) else v


# ---------- Auth ----------
class SignupIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)  # bcrypt 최대 72바이트
    nickname: Nickname


class UserOut(UTCModel):
    id: int
    email: EmailStr | None
    nickname: str
    login_type: str
    created_at: datetime
    is_admin: bool = False


class ProvidersOut(BaseModel):
    email: bool = True
    kakao: bool


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


# ---------- Tree ----------
class TreeCreate(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    theme: Theme = "warm"
    carol: Carol = "jingle"


class TreeUpdate(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)] | None = None
    theme: Theme | None = None
    carol: Carol | None = None


class OrnamentPublic(UTCModel):
    """누구나 볼 수 있는 오너먼트 정보. 메시지는 포함하지 않는다."""

    id: int
    kind: OrnamentKind
    height: float
    angle: float
    author_name: str
    created_at: datetime


class OrnamentWithMessage(OrnamentPublic):
    message: str


class TreeSummary(UTCModel):
    id: int
    slug: str
    title: str
    theme: str
    carol: str
    unlock_at: datetime
    created_at: datetime
    ornament_count: int = 0


class TreeDetail(TreeSummary):
    owner_nickname: str
    is_unlocked: bool
    seconds_until_unlock: int
    ornaments: list[OrnamentPublic]


# ---------- Ornament ----------
class OrnamentCreate(BaseModel):
    kind: OrnamentKind
    height: float = Field(ge=ORNAMENT_MIN_HEIGHT, le=ORNAMENT_MAX_HEIGHT, description="트리 바닥 0 ~ 꼭대기 1")
    angle: float = Field(ge=0, lt=360, description="트리 축을 도는 각도(도)")
    author_name: Nickname
    message: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
