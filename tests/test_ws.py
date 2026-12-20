import pytest
from starlette.websockets import WebSocketDisconnect

from tests.conftest import ORNAMENT


def test_ws_receives_new_ornament(client, tree):
    slug = tree["slug"]
    with client.websocket_connect(f"/ws/trees/{slug}") as ws:
        assert ws.receive_json() == {"type": "viewers", "count": 1}
        client.post(f"/api/trees/{slug}/ornaments", json=ORNAMENT)
        event = ws.receive_json()
        assert event["type"] == "ornament_added"
        assert event["ornament"]["author_name"] == "루돌프"
        assert "message" not in event["ornament"]


def test_ws_ping(client, tree):
    with client.websocket_connect(f"/ws/trees/{tree['slug']}") as ws:
        ws.receive_json()
        ws.send_text("ping")
        assert ws.receive_json() == {"type": "pong"}


def test_ws_unknown_tree_closed(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws/trees/nope") as ws:
            ws.receive_json()
