"""Automatic tests for the API. 
"""

import logging
import pytest
from fastapi.testclient import TestClient
from service import app as api


class FakeAnalyzer:
    """Pretends to be the model: anything with 'מיקום' is doxxing, the rest is safe."""
    name = "fake"
    device = "cpu"

    def __init__(self):
        self.calls = []

    def analyze(self, texts):
        self.calls.append(list(texts))
        return [{"score": 0.9, "is_offensive": True, "label": "doxxing", "severity": 2, "confidence": 0.8}
                if "מיקום" in t else
                {"score": 0.1, "is_offensive": False, "label": "safe", "severity": 0, "confidence": 0.9}
                for t in texts]


@pytest.fixture
def client():
    fake = FakeAnalyzer()
    api.state.update(analyzer=fake, error=None)
    api.cache.data.clear()
    with TestClient(api.app) as c:
        c.fake = fake
        yield c
    api.state.update(analyzer=None, error=None)


def body(*texts):
    return {"platform": "instagram", "messages": [{"id": f"m{i}", "text": t} for i, t in enumerate(texts, 1)]}


def test_contract_shape(client):
    r = client.post("/analyze", json=body("מה נשמע?", "תשלחי לי מיקום"))
    assert r.status_code == 200
    res = r.json()["results"]
    assert [x["id"] for x in res] == ["m1", "m2"]
    assert res[0]["is_offensive"] is False and res[0]["label"] == "safe" and res[0]["severity"] == 0
    assert res[1] == {"id": "m2", "score": 0.9, "is_offensive": True, "label": "doxxing",
                      "severity": 2, "confidence": 0.8}


def test_cache_runs_each_text_once(client):
    client.post("/analyze", json=body("שלום", "שלום"))          # duplicate inside one batch
    client.post("/analyze", json=body("שלום", "תשלחי לי מיקום"))  # one cached, one new
    assert client.fake.calls == [["שלום"], ["תשלחי לי מיקום"]]


def test_cache_keys_are_hashes_not_text(client):
    client.post("/analyze", json=body("תשלחי לי מיקום"))
    keys = list(api.cache.data)
    assert len(keys) == 1 and len(keys[0]) == 64 and "מיקום" not in keys[0]


def test_cache_drops_oldest_when_full(client, monkeypatch):
    monkeypatch.setattr(api.cache, "size", 2)
    client.post("/analyze", json=body("א א", "ב ב", "ג ג"))
    assert len(api.cache.data) == 2
    assert api.HashCache.key("א א") not in api.cache.data


def test_logs_never_contain_text(client, caplog):
    with caplog.at_level(logging.INFO, logger="detection"):
        client.post("/analyze", json=body("סוד גדול מאוד"))
    assert caplog.records and all("סוד" not in r.getMessage() for r in caplog.records)


@pytest.mark.parametrize("payload", [
    {},                                                          # messages missing
    {"messages": []},                                            # empty
    {"messages": [{"id": "m1"}]},                                # text missing
    {"messages": [{"id": "m1", "text": ""}]},                    # empty text
    {"messages": [{"id": "m1", "text": "א" * 2001}]},            # too long
    {"messages": [{"id": f"m{i}", "text": "היי"} for i in range(51)]},  # more than 50
])
def test_bad_requests_get_400_with_error(client, payload):
    r = client.post("/analyze", json=payload)
    assert r.status_code == 400
    assert set(r.json()) == {"error"}


def test_health_ok(client):
    r = client.get("/health")
    assert r.status_code == 200 and r.json()["status"] == "ok"


def test_503_when_model_missing():
    api.state.update(analyzer=None, error="not loaded")
    c = TestClient(api.app)  # no lifespan: the model is not loaded
    assert c.get("/health").status_code == 503
    r = c.post("/analyze", json=body("היי"))
    assert r.status_code == 503 and "error" in r.json()
