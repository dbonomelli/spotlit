from fastapi.testclient import TestClient

from app.main import app


def test_health_and_sample():
    with TestClient(app) as client:
        health = client.get("/api/health").json()
        assert health["ok"] is True and health["launched"] is False
        assert "Enterprise Account" in client.get("/sample").text


def test_websocket_sends_status_and_rejects_steps_before_launch():
    with TestClient(app) as client, client.websocket_connect("/ws") as ws:
        assert ws.receive_json()["type"] == "status"
        ws.send_json({"type": "pick_mode", "enabled": True})
        msg = ws.receive_json()
        assert msg["type"] == "log" and msg["level"] == "warning"
