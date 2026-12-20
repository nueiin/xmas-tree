"""트리별 WebSocket 연결을 관리하고 이벤트를 브로드캐스트한다.

단일 프로세스용 in-memory 구현이다. 여러 워커로 확장할 때는
Redis Pub/Sub으로 이벤트를 중계하도록 바꾸면 된다.
"""

from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self) -> None:
        self._rooms: dict[str, set[WebSocket]] = defaultdict(set)

    async def connect(self, slug: str, ws: WebSocket) -> None:
        await ws.accept()
        self._rooms[slug].add(ws)

    def disconnect(self, slug: str, ws: WebSocket) -> None:
        room = self._rooms.get(slug)
        if room:
            room.discard(ws)
            if not room:
                del self._rooms[slug]

    def count(self, slug: str) -> int:
        return len(self._rooms.get(slug, ()))

    async def broadcast(self, slug: str, event: dict) -> None:
        dead = []
        for ws in list(self._rooms.get(slug, ())):
            try:
                await ws.send_json(event)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(slug, ws)


manager = ConnectionManager()
