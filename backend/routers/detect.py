"""POST /api/detect: checks chat messages for harmful content.

The Chrome extension sends messages here, and we pass them to
Data 1's detection service. See api-contract.md, section 4.5.

Which model answers is chosen in .env:
  DETECTION_PROVIDER=openai  -> an OpenAI model (see openai_detect.py)
  anything else, or not set  -> Data 1's model at DETECTION_URL

If Data 1's model is chosen and DETECTION_URL is not set, we return random
answers instead, so the extension can be tested before the model is connected.
"""
import os
import random
from typing import Optional

import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from auth import get_current_user
from routers.openai_detect import openai_results

load_dotenv()

# "openai" or "local" (Data 1's model). The default is Data 1's model.
DETECTION_PROVIDER = os.getenv("DETECTION_PROVIDER", "local").lower()

# Where Data 1's detection service runs, for example http://localhost:8001
DETECTION_URL = os.getenv("DETECTION_URL")

if DETECTION_PROVIDER == "openai":
    print("/api/detect uses OpenAI.")
    if not os.getenv("OPENAI_API_KEY"):
        print("WARNING: OPENAI_API_KEY is not set. /api/detect will return 503.")
elif not DETECTION_URL:
    print("WARNING: DETECTION_URL is not set. /api/detect returns RANDOM answers.")
router = APIRouter()


# ---------- The request shape (from the contract) ----------

class Message(BaseModel):
    id: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=2000)


class DetectRequest(BaseModel):
    platform: Optional[str] = None
    messages: list[Message] = Field(min_length=1, max_length=50)


    

# ---------- Random answers, until the model is connected ----------

def fake_results(req: DetectRequest):
    results = []
    for m in req.messages:
        score = round(random.random(), 3)
        offensive = score >= 0.5
        results.append({
            "id": m.id,
            "score": score,
            "is_offensive": offensive,
            "label": "harassment" if offensive else "safe",
            "severity": 2 if offensive else 0,
            "confidence": 0.5,
        })
    return {"results": results}

    

# ---------- The endpoint ----------

@router.post("/api/detect")
async def detect(req: DetectRequest, current_user=Depends(get_current_user)):
    # OpenAI was chosen in .env
    if DETECTION_PROVIDER == "openai":
        try:
            return await openai_results(req.messages)
        except Exception as error:
            # Print the reason for us, but don't send it to the extension
            print(f"OpenAI detection failed: {error!r}")
            return JSONResponse(status_code=503, content={"error": "Detection service is not available"})

    # No model yet: answer with random results
    if not DETECTION_URL:
        return fake_results(req)

    # Send the same request to Data 1's service
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            response = await client.post(f"{DETECTION_URL}/analyze", json=req.model_dump())
        body = response.json()
    except (httpx.HTTPError, ValueError):
        return JSONResponse(status_code=503, content={"error": "Detection service is not available"})

    # If Data 1's service returned an error (400 or 503), pass it on as is
    if response.status_code != 200:
        return JSONResponse(status_code=response.status_code, content=body)

    return body
