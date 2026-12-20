"""add carol choice to trees

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-20 20:15:00
"""
from alembic import op
import sqlalchemy as sa


revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 이미 만들어진 트리는 징글벨로 채운다
    with op.batch_alter_table('trees', schema=None) as batch_op:
        batch_op.add_column(sa.Column('carol', sa.String(length=20), server_default='jingle', nullable=False))


def downgrade() -> None:
    with op.batch_alter_table('trees', schema=None) as batch_op:
        batch_op.drop_column('carol')
