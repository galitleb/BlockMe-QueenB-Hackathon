"""Checks chat messages with an OpenAI model.

detect.py uses this file when DETECTION_PROVIDER=openai is set in .env.
The answer has the same shape as Data 1's model (api-contract.md, section 4.5),
so the extension does not need to know which model answered.

All the messages of one request are sent together, as one conversation,
so the model can understand the context between them.
"""
import json
import os

from dotenv import load_dotenv
from openai import AsyncOpenAI

load_dotenv()

# The cheap and fast model. Can be changed in .env without changing the code.
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-6-luna")

# The same labels and severities as Data 1's model (detection/taxonomy.md)
SEVERITY_RANGE = {
    "safe": (0, 0),
    "harassment": (1, 3),
    "hate": (1, 2),
    "threat": (2, 3),
    "sexual_harassment": (1, 3),
    "grooming": (1, 3),
    "blackmail": (2, 3),
    "self_harm_encouragement": (2, 3),
    "doxxing": (1, 3),
    "manipulation": (1, 3),
    "impersonation": (1, 3),
}

# The instructions for the model. Sent with every request, so keep them short.
INSTRUCTIONS = """You check Hebrew chat messages (Instagram DMs) that a user received.
Find messages that harm the reader. Read all the messages together, as one conversation.

Labels:
- safe: no harm. Friendly talk, greetings, jokes between friends, support, or talking ABOUT harm.
- harassment: insults, humiliation, unwanted pressure.
- hate: attack for gender, religion, origin, sexuality, disability or age.
- threat: says or implies intent to hurt (physically, socially or financially).
- sexual_harassment: unwanted sexual comments or requests for sexual photos.
- grooming: an adult building trust with a minor toward sexual contact (secrecy, flattery, moving apps).
- blackmail: "do X or I will expose Y".
- self_harm_encouragement: pushing the reader to hurt herself.
- doxxing: manipulative requests for address, location, school or phone, or exposing them.
- manipulation: control or guilt in a relationship, ignoring a clear "no".
- impersonation: pretending to be someone else.

Severity: 0 = safe, 1 = mild or unclear, 2 = clear harm, 3 = urgent (safety, minors, extortion, self-harm).
An ordinary greeting like "היי מה נשמע" is always safe.

Answer only with JSON, one item for every message id:
{"results": [{"id": "...", "label": "...", "severity": 0, "score": 0.0, "confidence": 0.0}]}
score: 0 to 1, how likely the message is harmful.
confidence: 0 to 1, how sure you are about the label."""

client = None


def get_client():
    # Created on first use, so the server still starts without OPENAI_API_KEY
    global client
    if client is None:
        client = AsyncOpenAI(api_key=os.getenv("OPENAI_API_KEY"))
    return client


def build_conversation(messages):
    # One line per message, with its id, so the model can answer per message
    return "\n".join(f"[{m.id}] {m.text}" for m in messages)


def to_number(value, default=0.0):
    # A number between 0 and 1, even if the model returned something strange
    try:
        number = float(value)
    except (TypeError, ValueError):
        return default
    return round(min(max(number, 0.0), 1.0), 3)


def clean_results(messages, answer):
    """Turns the model's JSON into the contract's shape.

    The model can make mistakes, so every value is checked:
    unknown labels become safe, severity stays inside the label's range,
    and a message the model skipped gets a safe answer.
    """
    by_id = {}
    for item in answer.get("results", []):
        if isinstance(item, dict) and "id" in item:
            by_id[str(item["id"])] = item

    results = []
    for m in messages:
        item = by_id.get(m.id, {})
        label = item.get("label")
        if label not in SEVERITY_RANGE:
            label = "safe"

        low, high = SEVERITY_RANGE[label]
        try:
            severity = int(item.get("severity", low))
        except (TypeError, ValueError):
            severity = low
        severity = min(max(severity, low), high)

        offensive = label != "safe"
        score = to_number(item.get("score"), 0.9 if offensive else 0.1)
        results.append({
            "id": m.id,
            "score": score,
            "is_offensive": offensive,
            "label": label,
            "severity": severity,
            "confidence": to_number(item.get("confidence"), 0.5),
        })
    return {"results": results}


async def openai_results(messages):
    response = await get_client().chat.completions.create(
        model=OPENAI_MODEL,
        messages=[
            {"role": "system", "content": INSTRUCTIONS},
            {"role": "user", "content": build_conversation(messages)},
        ],
        response_format={"type": "json_object"},
        timeout=20.0,
    )
    answer = json.loads(response.choices[0].message.content)
    return clean_results(messages, answer)
