"""관리자 전용 API. ADMIN_USER_IDS에 넣은 사용자만 쓸 수 있다."""

from datetime import datetime

from fastapi import APIRouter, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import func, select

from app.core.config import get_settings
from app.core.notify import admin_token, notify_admin
from app.deps import DB, AdminUser, TreeDep
from app.models import Ornament, OrnamentKind, Tree, User

router = APIRouter(prefix="/api/admin", tags=["admin"])

class AdminTree(BaseModel):
    slug: str
    title: str
    owner_nickname: str
    ornament_count: int
    created_at: datetime
    mine: bool


class AdminStats(BaseModel):
    users: int
    trees: int
    ornaments: int


class PreviewMessage(BaseModel):
    kind: OrnamentKind
    author_name: str
    message: str


class PreviewOut(BaseModel):
    real: bool  # 실제 메시지인지
    messages: list[PreviewMessage]


@router.get("/stats", response_model=AdminStats)
def stats(_: AdminUser, db: DB):
    return AdminStats(
        users=db.scalar(select(func.count(User.id))),
        trees=db.scalar(select(func.count(Tree.id))),
        ornaments=db.scalar(select(func.count(Ornament.id))),
    )


@router.get("/trees", response_model=list[AdminTree])
def all_trees(admin: AdminUser, db: DB):
    rows = db.execute(
        select(Tree, User.nickname, func.count(Ornament.id))
        .join(User, Tree.owner_id == User.id)
        .outerjoin(Ornament)
        .group_by(Tree.id, User.nickname)
        .order_by(Tree.id.desc())
    ).all()
    return [
        AdminTree(slug=t.slug, title=t.title, owner_nickname=nick, ornament_count=n,
                  created_at=t.created_at, mine=t.owner_id == admin.id)
        for t, nick, n in rows
    ]


@router.get("/trees/{slug}/preview", response_model=PreviewOut)
def preview(tree: TreeDep, _: AdminUser):
    """관리자는 어떤 트리든, 25일 전이라도 실제 메시지를 볼 수 있다 (운영 확인용).
    트리 주인과 방문자에게 적용되는 잠금(25일 전 비공개, 이후 주인만)은 그대로다."""
    return PreviewOut(
        real=True,
        messages=[
            PreviewMessage(kind=o.kind, author_name=o.author_name, message=o.message)
            for o in tree.ornaments
        ],
    )


class NotifyStatus(BaseModel):
    kakao_enabled: bool
    connected: bool


@router.get("/notify", response_model=NotifyStatus)
def notify_status(_: AdminUser, db: DB):
    return NotifyStatus(kakao_enabled=get_settings().kakao_enabled, connected=admin_token(db) is not None)


@router.post("/notify/test", status_code=status.HTTP_204_NO_CONTENT)
def notify_test(_: AdminUser):
    if not notify_admin("🔔 오너먼트 트리 카톡 알림 테스트예요. 새 가입자·트리·불빛이 생기면 이렇게 알려 드릴게요."):
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail="카톡 알림을 보내지 못했어요. 알림 연결을 다시 해 주세요")
