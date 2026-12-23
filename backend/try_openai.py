"""Try the OpenAI detection in the terminal, without the server or the extension.

Run from the backend folder:
  ../venv/bin/python3 try_openai.py

Uses the same code as POST /api/detect (routers/openai_detect.py).
Needs only OPENAI_API_KEY in .env. Nothing is saved or reported.
"""
import asyncio
import os
import readline  # noqa: F401  (arrow keys and history while typing)
from types import SimpleNamespace

from routers.openai_detect import OPENAI_MODEL, openai_results

# What the extension does for each severity
ACTIONS = {
    0: "nothing",
    1: "warning tag",
    2: "hide the message + banner",
    3: "hide + banner + block and report automatically",
}


async def main():
    if not os.getenv("OPENAI_API_KEY"):
        print("OPENAI_API_KEY is missing in .env")
        return

    print(f"Model: {OPENAI_MODEL}")
    print("Type a message and press Enter. To send a few messages as one conversation, put | between them.")
    print("Press Enter on an empty line to quit.\n")

    while True:
        try:
            line = input("message> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return
        if not line:
            return

        texts = [t.strip() for t in line.split("|") if t.strip()]
        if not texts:
            continue
        messages = [SimpleNamespace(id=f"m{i}", text=t) for i, t in enumerate(texts)]
        try:
            answer = await openai_results(messages)
        except Exception as error:
            print(f"  Failed: {error!r}\n")
            continue

        for text, r in zip(texts, answer["results"]):
            print(f"  {text}")
            print(f"    label: {r['label']} | severity: {r['severity']} | score: {r['score']} | confidence: {r['confidence']}")
            print(f"    extension: {ACTIONS[r['severity']]}")
        print()


if __name__ == "__main__":
    asyncio.run(main())
