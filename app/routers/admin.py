"""관리자 전용 API. ADMIN_USER_IDS에 넣은 사용자만 쓸 수 있다."""

from datetime import datetime

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import func, select

from app.deps import DB, AdminUser, TreeDep
from app.models import Ornament, OrnamentKind, Tree, User

router = APIRouter(prefix="/api/admin", tags=["admin"])

# 다른 사람 트리를 미리 볼 때 진짜 메시지 대신 보여줄 예시 문구
SAMPLE_MESSAGES = [
    "메리 크리스마스! 올해도 함께해서 고마웠어 🎄",
    "새해에는 하고 싶은 일 다 이루길 바랄게!",
    "따뜻한 연말 보내고 맛있는 거 많이 먹자 ☃️",
    "늘 응원하고 있어. 내년에도 잘 부탁해!",
    "산타가 선물 꼭 들고 갈 거야 🎁",
    "올해 제일 잘한 일은 너를 만난 거야 ✨",
]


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
    real: bool  # 진짜 메시지인지(관리자 본인 트리), 예시 문구인지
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
def preview(tree: TreeDep, admin: AdminUser):
    """크리스마스에 열릴 메시지 화면을 미리 본다.
    관리자 본인 트리는 진짜 메시지를, 다른 사람 트리는 개인 메시지를 보호하려고 예시 문구를 돌려준다."""
    real = tree.owner_id == admin.id
    return PreviewOut(
        real=real,
        messages=[
            PreviewMessage(kind=o.kind, author_name=o.author_name,
                           message=o.message if real else SAMPLE_MESSAGES[i % len(SAMPLE_MESSAGES)])
            for i, o in enumerate(tree.ornaments)
        ],
    )
