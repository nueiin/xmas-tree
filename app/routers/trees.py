import secrets
from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select

from app.core.clock import as_utc, get_now, next_unlock_at
from app.core.config import get_settings
from app.core.notify import notify_admin
from app.core.ratelimit import get_rate_limiter
from app.deps import DB, CurrentUser, OwnedTree, TreeDep
from app.models import Ornament, Tree
from app.schemas import (
    OrnamentCreate,
    OrnamentPublic,
    OrnamentWithMessage,
    TreeCreate,
    TreeDetail,
    TreeSummary,
    TreeUpdate,
)
from app.ws_manager import manager

router = APIRouter(prefix="/api/trees", tags=["trees"])
Now = Annotated[datetime, Depends(get_now)]


def _summary(tree: Tree, count: int) -> TreeSummary:
    return TreeSummary.model_validate(tree).model_copy(update={"ornament_count": count})


def _new_slug(db) -> str:
    while True:
        slug = secrets.token_urlsafe(6)
        if not db.scalar(select(Tree.id).where(Tree.slug == slug)):
            return slug


# ---------- 트리 ----------
@router.post("", response_model=TreeSummary, status_code=status.HTTP_201_CREATED)
def create_tree(body: TreeCreate, user: CurrentUser, db: DB, now: Now, background: BackgroundTasks):
    # 트리는 한 사람당 하나만 만들 수 있다
    if db.scalar(select(Tree.id).where(Tree.owner_id == user.id).limit(1)):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="트리는 한 사람당 하나만 만들 수 있어요")
    tree = Tree(
        slug=_new_slug(db),
        owner_id=user.id,
        title=body.title,
        theme=body.theme,
        carol=body.carol,
        unlock_at=next_unlock_at(now),
    )
    db.add(tree)
    db.commit()
    background.add_task(notify_admin, f"🌲 새 트리: {tree.title} ({user.nickname})")
    return _summary(tree, 0)


@router.get("/me", response_model=list[TreeSummary])
def my_trees(user: CurrentUser, db: DB):
    rows = db.execute(
        select(Tree, func.count(Ornament.id))
        .outerjoin(Ornament)
        .where(Tree.owner_id == user.id)
        .group_by(Tree.id)
        .order_by(Tree.id.desc())
    ).all()
    return [_summary(tree, count) for tree, count in rows]


@router.get("/{slug}", response_model=TreeDetail)
def get_tree(tree: TreeDep, now: Now):
    """공개 조회. 오너먼트 모양·위치·작성자만 보이고 메시지는 숨겨진다."""
    remaining = int((as_utc(tree.unlock_at) - now).total_seconds())
    return TreeDetail(
        **_summary(tree, len(tree.ornaments)).model_dump(),
        owner_nickname=tree.owner.nickname,
        is_unlocked=remaining <= 0,
        seconds_until_unlock=max(remaining, 0),
        ornaments=[OrnamentPublic.model_validate(o) for o in tree.ornaments],
    )


@router.patch("/{slug}", response_model=TreeSummary)
def update_tree(body: TreeUpdate, tree: OwnedTree, db: DB):
    for field, value in body.model_dump(exclude_unset=True, exclude_none=True).items():
        setattr(tree, field, value)
    db.commit()
    return _summary(tree, len(tree.ornaments))


@router.delete("/{slug}", status_code=status.HTTP_204_NO_CONTENT)
def delete_tree(tree: OwnedTree, db: DB):
    db.delete(tree)
    db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- 오너먼트 ----------
def ornament_rate_limit(slug: str, request: Request) -> None:
    """같은 IP가 같은 트리에 짧은 시간 동안 도배하지 못하게 막는다."""
    s = get_settings()
    ip = request.client.host if request.client else "unknown"
    if not get_rate_limiter().hit(f"ornament:{ip}:{slug}", s.ornament_rate_limit, s.ornament_rate_window_seconds):
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            detail="잠시 후에 다시 달아주세요",
            headers={"Retry-After": str(s.ornament_rate_window_seconds)},
        )


@router.post(
    "/{slug}/ornaments",
    response_model=OrnamentPublic,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(ornament_rate_limit)],
)
def add_ornament(body: OrnamentCreate, tree: TreeDep, db: DB, background: BackgroundTasks):
    """로그인 없이 누구나 오너먼트를 달 수 있다. 연결된 WebSocket 클라이언트에 바로 알린다."""
    if len(tree.ornaments) >= get_settings().max_ornaments_per_tree:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="트리가 꽉 찼어요")
    count = len(tree.ornaments) + 1
    ornament = Ornament(tree_id=tree.id, **body.model_dump())
    db.add(ornament)
    db.commit()
    out = OrnamentPublic.model_validate(ornament)
    background.add_task(
        manager.broadcast, tree.slug, {"type": "ornament_added", "ornament": out.model_dump(mode="json")}
    )
    # 메시지 내용은 넣지 않는다 (25일 전까지 잠겨 있어야 하므로)
    background.add_task(
        notify_admin, f"✨ {tree.title}에 {ornament.author_name}님이 불빛을 달았어요 (지금 {count}개)"
    )
    return out


@router.get(
    "/{slug}/messages",
    response_model=list[OrnamentWithMessage],
    responses={423: {"description": "크리스마스 전이라 아직 잠겨 있음"}},
)
def read_messages(tree: OwnedTree, now: Now):
    """트리 주인만, 그리고 크리스마스가 된 뒤에만 메시지를 읽을 수 있다."""
    unlock_at = as_utc(tree.unlock_at)
    if now < unlock_at:
        raise HTTPException(
            status.HTTP_423_LOCKED,
            detail={"message": "크리스마스에 열려요", "unlock_at": unlock_at.isoformat()},
        )
    return tree.ornaments


@router.delete("/{slug}/ornaments/{ornament_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_ornament(ornament_id: int, tree: OwnedTree, db: DB, background: BackgroundTasks):
    ornament = db.get(Ornament, ornament_id)
    if ornament is None or ornament.tree_id != tree.id:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="오너먼트를 찾을 수 없어요")
    db.delete(ornament)
    db.commit()
    background.add_task(manager.broadcast, tree.slug, {"type": "ornament_removed", "id": ornament_id})
    return Response(status_code=status.HTTP_204_NO_CONTENT)
