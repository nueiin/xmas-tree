from typing import Annotated

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decode_access_token
from app.db import get_db
from app.models import Tree, User

oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")

DB = Annotated[Session, Depends(get_db)]


def get_current_user(db: DB, token: Annotated[str, Depends(oauth2_scheme)]) -> User:
    user_id = decode_access_token(token)
    user = db.get(User, int(user_id)) if user_id and user_id.isdigit() else None
    if user is None:
        raise HTTPException(
            status.HTTP_401_UNAUTHORIZED,
            detail="인증 정보가 올바르지 않아요",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(get_current_user)]


def get_tree_or_404(slug: str, db: DB) -> Tree:
    tree = db.scalar(select(Tree).where(Tree.slug == slug))
    if tree is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="트리를 찾을 수 없어요")
    return tree


TreeDep = Annotated[Tree, Depends(get_tree_or_404)]


def get_owned_tree(tree: TreeDep, user: CurrentUser) -> Tree:
    if tree.owner_id != user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="트리 주인만 할 수 있어요")
    return tree


OwnedTree = Annotated[Tree, Depends(get_owned_tree)]


def get_admin_user(user: CurrentUser) -> User:
    from app.core.config import get_settings

    if not get_settings().is_admin(user.id):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="관리자만 볼 수 있어요")
    return user


AdminUser = Annotated[User, Depends(get_admin_user)]
