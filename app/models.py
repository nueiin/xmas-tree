import enum
from datetime import datetime

from sqlalchemy import BigInteger, DateTime, Enum, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.clock import utcnow
from app.db import Base


class OrnamentKind(str, enum.Enum):
    ball = "ball"
    star = "star"
    bell = "bell"
    candy = "candy"
    gift = "gift"
    snowflake = "snowflake"


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    # 이메일 가입자는 email + password_hash, 카카오 가입자는 kakao_id로 식별한다
    email: Mapped[str | None] = mapped_column(String(255), unique=True, index=True)
    kakao_id: Mapped[int | None] = mapped_column(BigInteger, unique=True, index=True)
    nickname: Mapped[str] = mapped_column(String(20))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    trees: Mapped[list["Tree"]] = relationship(back_populates="owner", cascade="all, delete-orphan")


class Tree(Base):
    __tablename__ = "trees"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    slug: Mapped[str] = mapped_column(String(16), unique=True, index=True)  # 공유 링크용
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(40))
    theme: Mapped[str] = mapped_column(String(20), default="warm")
    carol: Mapped[str] = mapped_column(String(20), default="jingle", server_default="jingle")
    unlock_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    owner: Mapped[User] = relationship(back_populates="trees")
    ornaments: Mapped[list["Ornament"]] = relationship(
        back_populates="tree", cascade="all, delete-orphan", order_by="Ornament.id"
    )


class Ornament(Base):
    __tablename__ = "ornaments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    tree_id: Mapped[int] = mapped_column(ForeignKey("trees.id", ondelete="CASCADE"), index=True)
    kind: Mapped[OrnamentKind] = mapped_column(Enum(OrnamentKind, name="ornament_kind"))
    height: Mapped[float] = mapped_column(Float)  # 3D 원뿔 표면 높이 0~1
    angle: Mapped[float] = mapped_column(Float)  # 트리 축 기준 각도(도)
    author_name: Mapped[str] = mapped_column(String(20))
    message: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    tree: Mapped[Tree] = relationship(back_populates="ornaments")
