from fastapi import APIRouter, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select

from app.db import SessionLocal
from app.models import Tree
from app.ws_manager import manager

router = APIRouter(tags=["realtime"])


@router.websocket("/ws/trees/{slug}")
async def tree_updates(ws: WebSocket, slug: str):
    """트리 페이지가 구독하는 채널. 서버 → 클라이언트로 오너먼트 추가/삭제 이벤트를 보낸다."""
    with SessionLocal() as db:
        exists = db.scalar(select(Tree.id).where(Tree.slug == slug))
    if not exists:
        await ws.close(code=status.WS_1008_POLICY_VIOLATION)
        return

    await manager.connect(slug, ws)
    await manager.broadcast(slug, {"type": "viewers", "count": manager.count(slug)})
    try:
        while True:
            # 클라이언트 메시지는 keep-alive(ping) 용도로만 받는다
            if await ws.receive_text() == "ping":
                await ws.send_json({"type": "pong"})
    except WebSocketDisconnect:
        manager.disconnect(slug, ws)
        await manager.broadcast(slug, {"type": "viewers", "count": manager.count(slug)})
