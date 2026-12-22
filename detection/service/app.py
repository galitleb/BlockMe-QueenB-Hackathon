"""The detection model as a web API (FastAPI).

Privacy (the contract says messages are checked and forgotten):
    - the cache lives only in memory and its keys are SHA-256 hashes, never the text
    - logs contain counts and timings only, never message text
"""

import hashlib
import logging
import os
import sys
import threading
import time
from collections import OrderedDict
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

DETECTION_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(DETECTION_DIR))
# model_path = "/Users/mayasharon/Desktop/BlockMe-QueenB-Hackathon/detection/model_out_v5"
MODEL_DIR = os.environ.get("MODEL_DIR", str(DETECTION_DIR / model_path))
OFFENSIVE_THRESHOLD = float(os.environ.get("OFFENSIVE_THRESHOLD", "0.5"))
SEV3_THRESHOLD = float(os.environ.get("SEV3_THRESHOLD", "0.3"))
CACHE_SIZE = int(os.environ.get("CACHE_SIZE", "10000"))
MAX_MESSAGES = 50
MAX_TEXT = 2000
MAX_TOKENS = 128  # the model reads at most this many tokens; longer messages are cut

log = logging.getLogger("detection")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


# ---------- request and response shapes (the contract) ----------

class Message(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=MAX_TEXT)


class DetectRequest(BaseModel):
    platform: Optional[str] = None
    messages: list[Message] = Field(min_length=1, max_length=MAX_MESSAGES)


class Result(BaseModel):
    id: str
    score: float          # 0-1: how likely the message is harmful (1 - P(safe))
    is_offensive: bool    # score >= OFFENSIVE_THRESHOLD
    label: str            # one of the 11 labels in taxonomy.md
    severity: int         # 0-3, see taxonomy.md
    confidence: float     # how sure the model is about the label


class DetectResponse(BaseModel):
    results: list[Result]


# ---------- the cache ----------

class HashCache:
    """Remembers answers by the SHA-256 of the text. Memory only; the oldest answer is dropped
    when it is full (LRU)."""

    def __init__(self, size):
        self.size = size
        self.data = OrderedDict()
        self.lock = threading.Lock()
        self.hits = self.misses = 0

    @staticmethod
    def key(text):
        return hashlib.sha256(text.encode("utf-8")).hexdigest()

    def get(self, key):
        with self.lock:
            if key in self.data:
                self.data.move_to_end(key)
                self.hits += 1
                return self.data[key]
            self.misses += 1
            return None

    def put(self, key, value):
        with self.lock:
            self.data[key] = value
            self.data.move_to_end(key)
            while len(self.data) > self.size:
                self.data.popitem(last=False)


# ---------- the model ----------

class Analyzer:
    """Wraps the trained model: texts in, one dict per text out."""

    def __init__(self, model_dir):
        import torch
        from train_classifier import load_trained, pick_device
        self.torch = torch
        self.device = pick_device()
        self.model, self.tok, self.id2label = load_trained(model_dir)
        self.model.to(self.device)
        self.safe_id = next(i for i, l in self.id2label.items() if l == "safe")
        self.name = Path(model_dir).name

    def analyze(self, texts):
        from train_classifier import consistent_severity, model_inputs
        torch = self.torch
        with torch.no_grad():
            enc = self.tok(texts, padding=True, truncation=True, max_length=MAX_TOKENS, return_tensors="pt")
            enc = {k: v.to(self.device) for k, v in enc.items()}
            lo, so = self.model(**model_inputs(enc))
            lp, sp = lo.softmax(-1).cpu(), so.softmax(-1).cpu()
        out = []
        for l_row, s_row in zip(lp, sp):
            score = 1.0 - float(l_row[self.safe_id])
            offensive = score >= OFFENSIVE_THRESHOLD
            if offensive:
                # the most likely harmful label (even if "safe" alone scored a little higher)
                harmful = l_row.clone()
                harmful[self.safe_id] = -1
                i = int(harmful.argmax())
                label, confidence = self.id2label[i], float(l_row[i])
            else:
                label, confidence = "safe", float(l_row[self.safe_id])
            severity = consistent_severity(label, s_row.tolist(), SEV3_THRESHOLD)
            out.append({"score": round(score, 3), "is_offensive": offensive, "label": label,
                        "severity": severity, "confidence": round(confidence, 3)})
        return out


state = {"analyzer": None, "error": None}
cache = HashCache(CACHE_SIZE)


@asynccontextmanager
async def lifespan(app):
    # Load the model once, when the server starts (it takes a few seconds).
    if state["analyzer"] is None:
        try:
            state["analyzer"] = Analyzer(MODEL_DIR)
            log.info("model loaded from %s on %s", MODEL_DIR, state["analyzer"].device)
        except BaseException as e:  # SystemExit from load_trained too
            state["error"] = f"{type(e).__name__}: {e}"
            log.error("model failed to load: %s", state["error"])
    yield


app = FastAPI(title="Hebrew harmful-message detection", version="1.0", lifespan=lifespan)


# The contract's error shape is {"error": "..."} with status 400, not FastAPI's default 422.
@app.exception_handler(RequestValidationError)
async def bad_request(request: Request, exc: RequestValidationError):
    first = exc.errors()[0] if exc.errors() else {}
    where = ".".join(str(p) for p in first.get("loc", []) if p != "body")
    return JSONResponse(status_code=400, content={"error": f"{where}: {first.get('msg', 'invalid request')}"})


@app.get("/health")
def health():
    a = state["analyzer"]
    if a is None:
        return JSONResponse(status_code=503, content={"error": "model not loaded"})
    return {"status": "ok", "model": a.name, "offensive_threshold": OFFENSIVE_THRESHOLD,
            "sev3_threshold": SEV3_THRESHOLD, "cache_entries": len(cache.data)}


@app.post("/analyze", response_model=DetectResponse)
def analyze(req: DetectRequest):
    a = state["analyzer"]
    if a is None:
        return JSONResponse(status_code=503, content={"error": "model not available"})
    start = time.perf_counter()
    keys = [HashCache.key(m.text) for m in req.messages]
    answers = [cache.get(k) for k in keys]
    todo = [i for i, ans in enumerate(answers) if ans is None]
    if todo:
        # Run the model only on messages we have not seen; same text twice in one batch runs once.
        unique = list(dict.fromkeys(keys[i] for i in todo))
        texts = {keys[i]: req.messages[i].text for i in todo}
        fresh = dict(zip(unique, a.analyze([texts[k] for k in unique])))
        for k, ans in fresh.items():
            cache.put(k, ans)
        for i in todo:
            answers[i] = fresh[keys[i]]
    ms = (time.perf_counter() - start) * 1000
    # Counts and timings only: never the text.
    log.info("analyzed %d messages (%d from cache) in %.0f ms", len(keys), len(keys) - len(todo), ms)
    return {"results": [{"id": m.id, **ans} for m, ans in zip(req.messages, answers)]}
