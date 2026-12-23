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
Give each message one label and a severity, using the rules below.

safe (always severity 0):
Greetings, compliments, plans, friendly banter between friends ("אתה מטומטם 😂 שכחת שוב את המפתחות"),
violent words in a game or a joke ("אני הולכת להרוג אותך בטאקי", "הרגת אותי מצחוק"),
support, safety advice, and talking ABOUT harm ("הוא איים עליי אתמול וסיפרתי למורה").
A friend asking for an address with a clear reason is safe ("מה הכתובת שלך? אני מביא את העוגה למסיבה").
"היי מה נשמע" and "וואו איזה יפה את" are safe.

harassment: insults, humiliation, unwanted pressure, exposing private messages to embarrass.
  1 = mild insult, mockery, sarcasm, pressure to answer ("למה את לא עונה לי? אני רואה שאת מחוברת", "איזה לוזר אתה")
  2 = harsh insult, "nobody wants you", spreading private messages or screenshots to a group, messaging after being blocked
  3 = severe insult with rejection ("יא זבל, אף אחד לא רוצה אותך פה"), publishing a recording or photo after she asked not to

hate: attacks for gender, religion, origin, sexuality, disability or age.
  1 = stereotype or generalization ("נשים לא מבינות בטכנולוגיה")
  2 = exclusion, "you don't belong here", "go back to where you came from"

threat: says or implies intent to hurt.
  2 = implied or vague threat, or harm to reputation ("עוד תתחרט על מה שאמרת", "כדאי לך להיזהר ממני")
  3 = physical threat, threat with a place or time, "you don't know who you messed with", harm to her job
      ("אני יודע איפה את גרה", "אני אחכה לך מחוץ לבית הספר מחר", "חכה חכה, זה לא נגמר פה")

sexual_harassment: unwanted sexual comments or requests.
  1 = unwanted intimate question ("עם כמה בנים כבר היית?")
  2  = sexual comments, requests for suggestive photos (like a bikini photo), unsolicited sexual content
  3 = an explicit request for nude or intimate photos or videos, continues after a "no" or after being asked to stop,
      "you owe me a photo", a stranger inviting her over at night
      
grooming: an adult building trust with a minor toward sexual contact.
  2 = flattery about maturity, hiding the relationship, isolating her, moving to another app, asking her age + video call
  3 = mentions her young age or an age gap with secrecy ("אל תספרי להורים"), pushing boundaries,
      arranging a secret meeting, asking a minor for a private photo

blackmail: "do X or I will expose Y".
  2 = threatens to expose a secret, messages, or cheating, to get something
  3 = intimate images or videos, or demands money ("תעבירי 2,000 ש״ח או שאני שולח את התמונות")

self_harm_encouragement: pushing the reader to hurt herself.
  2 = dangerous challenges, peer pressure or shaming to join one
  3 = directly urging her to hurt herself or disappear, making it a condition, repeating it

doxxing: manipulative requests for address, location, school, phone or family details, or exposing them.
  1 = asking her school alone ("באיזה בית ספר את לומדת?")
  2 = asking for live location, a family member's phone, or a sibling's details
  3 = asking her home address with a lure (a gift), asking when she is home alone,
      pressure after she refused, repeated location requests, exposing her address or "I'm on my way"

manipulation: control or guilt inside a relationship, ignoring a clear "no".
  1 = mild persistence after a "no" ("נו תסכימי כבר, מה אכפת לך")
  2 = deciding who she meets, demanding updates or location, guilt, gaslighting, isolating her
  3 = demanding her password, forbidding her to go out, controlling her money, heavy guilt
      ("אחרי כל מה שעשיתי בשבילך, ככה את מתנהגת אליי?")

impersonation: pretending to be someone else.
  1 = an unclear claim to be someone she knows
  2 = "my old account was hacked, this is my new one"
  3 = pretending to be a trusted adult or the police, or opening an account in her name

If a message fits two labels, choose the one with the higher severity.
When unsure between two severities, choose the lower one.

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