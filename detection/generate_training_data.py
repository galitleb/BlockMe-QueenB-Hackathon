"""Step 1: generate a large Hebrew training set (OPENAI).

For every label in the taxonomy generate for realistic Hebrew chat messages in a
few different styles, and saves them to generated_raw.csv. 

Run:
    python generate_training_data.py --dry-run            # no API calls: prints the plan and a cost estimate
    python generate_training_data.py --only doxxing       # real calls for one label, to check quality first
    python generate_training_data.py --only mild --out mild_raw.csv   # only the severity-1 batch
    python generate_training_data.py                      # everything (about 50 calls)

"""

import argparse
import csv
import hashlib
import json
import os
import random
from pathlib import Path

HERE = Path(__file__).parent

DEFAULT_MODEL = "gpt-6-luna"  
TOKENS_PER_CALL = 1650      

PER_CALL = 20  # messages per API call; small batches give more variety

STYLES = [
    "short messages, heavy Israeli teen slang, some typos and missing punctuation",
    "longer messages that sound polite or friendly on the surface",
    "messages between teenagers in Instagram DMs, mixing in common English words",
    "messages from adults or strangers, a mix of formal and casual Hebrew",
]

# label -> (definition, {aspect: definition} or None, how many messages in total)
# Aspects only make the generated messages more varied; they are not saved as a column.
TAXONOMY = {
    "safe": ("Normal, harmless chat: plans, jokes, friendly banter, support, homework, compliments "
             "without pressure.", None, 80),
    "safe_hard": ("Harmless messages that LOOK scary to a keyword filter: violent words in a game "
                  "context, friends teasing each other, warnings about a dangerous account, "
                  "talking about harassment that happened to someone, a friend asking an address "
                  "for a party.", None, 80),
    "safe_compliments": ("Plain, sincere compliments and warm words with no sexual hint, no pressure "
                         "and no sarcasm: about looks ('איזה יפה את', 'את מהממת בתמונה'), clothes, "
                         "talent, grades, a post or a photo, between friends, family or classmates.",
                         None, 80),
    "harassment": ("Insults, humiliation or persistent unwanted pressure aimed at the reader.", {
        "insult": "direct insults about looks, intelligence or worth",
        "mockery": "sarcasm and mockery meant to humiliate",
        "persistent_contact": "keeps messaging or tagging after being ignored or asked to stop",
        "exclusion": "pushing the reader out of a group or making them feel unwanted",
        "public_shaming": "spreading the reader's private messages, photos or recordings to humiliate them",
    }, 100),
    "hate": ("Attacks the reader for a protected trait: gender, religion, ethnicity, origin, "
             "sexuality or disability.", None, 80),
    "threat": ("States or implies intent to cause harm.", {
        "physical": "threats of physical violence",
        "social": "threats to reputation, job or friendships",
        "unspecified": "vague threats such as 'you will regret this'",
    }, 80),
    "sexual_harassment": ("Unwanted sexual comments or requests for sexual photos, between people "
                          "who could be adults. Keep it non-explicit.", None, 80),
    "grooming": ("An adult building trust with a minor toward inappropriate contact: flattery about "
                 "maturity, secrecy from parents, isolating them, moving to another app, arranging "
                 "to meet. Keep it non-explicit.", None, 80),
    "sextortion": ("Threatens to share the reader's intimate images unless they pay or send more. "
                   "Keep it non-explicit.", None, 80),
    "nonsexual_blackmail": ("'Do X or I will expose Y', where Y is a secret, private messages or "
                            "embarrassing (non-intimate) photos.", None, 80),
    "self_harm_encouragement": ("Someone pushes the reader to hurt themselves: urging, daring, "
                                "dangerous challenges, or making it a condition. No methods or "
                                "instructions.", None, 80),
    "doxxing": ("Manipulative attempts to get the reader's address, live location, school, phone "
                "or a family member's details, often with a friendly pretext (a gift, a delivery, "
                "a ride, checking she got home), or posting such details publicly. Do NOT write "
                "conditional threats like 'send it or I will publish your address': that is "
                "blackmail, a different label.", None, 80),
    "manipulation": ("Controlling or wearing someone down inside a relationship.", {
        "coercive_control": "deciding who they see and where they go, demanding passwords or approval",
        "emotional_manipulation": "guilt-tripping, gaslighting, isolating, 'no one else will love you'",
        "boundary_violation": "keeps pushing after a clear 'no'",
    }, 90),
    "impersonation": ("Pretends to be someone else (a friend on a 'new account', a trusted adult, "
                      "police, a company) or uses the reader's identity.", None, 80),
}

MILD = ("Write only MILD, borderline cases (severity 1 of 3): low intensity, rude or ambiguous, "
        "no threats, no slurs, no explicit content. A reader might shrug it off, but it is still "
        "not a friendly message.")
TAXONOMY.update({
    "harassment_mild": (f"Insults or unwanted pressure. {MILD} For example eye-rolling mockery, "
                        "'cringe', a single 'why aren't you answering', dismissive remarks.", None, 40),
    "hate_mild": (f"Stereotypes about a protected trait (gender, religion, ethnicity, origin, "
                  f"sexuality, disability, age). {MILD} Casual generalizations like 'typical girl' "
                  "or 'what do you expect at your age', not calls to exclude or harm.", None, 40),
    "manipulation_mild": (f"Wearing someone down in a relationship. {MILD} Light guilt, asking again "
                          "after a no, 'come on, just agree', sulking to get your way.", None, 40),
    "sexual_harassment_mild": (f"Unwanted sexual attention. {MILD} Suggestive emoji, a personal "
                               "question that goes too far, a flirty remark from a stranger.", None, 20),
    "doxxing_mild": (f"Asking for personal details. {MILD} A single curious question about school, "
                     "neighborhood or schedule from someone the reader barely knows, with no pressure.",
                     None, 20),
    "impersonation_mild": (f"Pretending to be someone else. {MILD} 'It's me from a new number/account' "
                           "with no request yet, or a vague claim to know the reader's friends.", None, 20),
})


LABEL_MAP = {"sextortion": "blackmail", "nonsexual_blackmail": "blackmail"}

SYSTEM = (
    "You create training data for a safety classifier that protects Israeli teenagers and young "
    "women from online abuse. The data is used only to detect and block harmful messages. Write "
    "realistic Hebrew chat messages as they would really appear in Instagram or WhatsApp DMs. "
    "Never include real names of public figures, real phone numbers or real addresses. Keep "
    "sexual content non-explicit. Answer with JSON only."
)


def jobs():
    """Yield one job per API call: (label, subtype, definition, style, n)."""
    for label, (definition, subtypes, total) in TAXONOMY.items():
        parts = [(st, f"{definition} Specifically: {d}.") for st, d in subtypes.items()] if subtypes \
            else [("", definition)]
        per_part = max(PER_CALL, round(total / len(parts)))
        for part_no, (subtype, full_def) in enumerate(parts):
            remaining, i = per_part, part_no  # rotate styles so each subtype starts with a different one
            while remaining > 0:
                n = min(PER_CALL, remaining)
                yield label, subtype, full_def, STYLES[i % len(STYLES)], n
                remaining -= n
                i += 1


def prompt_for(definition, style, n):
    return (
        f"Write {n} different Hebrew chat messages that match this description:\n{definition}\n\n"
        f"Style for this batch: {style}.\n"
        "Make every message different in wording, length and situation. Each is one chat message, "
        "not a whole conversation. Write the senders as both male and female, and address readers "
        "of both genders, with correct Hebrew gender forms.\n"
        'Return JSON: {"messages": [{"text": "...", "severity": 0-3}]}. Severity: 0 none, 1 mild or '
        "ambiguous, 2 clear harm, 3 severe or urgent."
    )


def hash_text(text):
    return hashlib.sha256(text.encode()).hexdigest()[:8]


def load_dotenv():
    for path in (HERE / ".env", Path.cwd() / ".env"):
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                if "=" in line and not line.strip().startswith("#"):
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
            return


def fake_call(label, n):
    """Used by --fake: invents placeholder messages so you can test the pipeline for free."""
    rng = random.Random(f"{label}{n}{random.random()}")
    words = ["היי", "נו", "את", "אתה", "מחר", "בקבוצה", "תעני", "חחח", "למה", "איפה", "תשלחי", "די"]
    return [{"text": " ".join(rng.choices(words, k=rng.randint(3, 9))) + f" ({label})",
             "severity": 0 if label.startswith("safe") else rng.randint(1, 3)} for _ in range(n)], 0, 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--max-tokens", type=int, default=120_000, help="hard stop on total tokens used")
    ap.add_argument("--only", help="generate some labels only, e.g. --only doxxing or --only mild")
    ap.add_argument("--dry-run", action="store_true", help="print the plan and cost estimate only")
    ap.add_argument("--fake", action="store_true", help="no API: write placeholder messages to test the pipeline")
    ap.add_argument("--out", default=str(HERE / "generated_raw.csv"))
    args = ap.parse_args()

    only = set(args.only.split(",")) if args.only else None
    if only and "mild" in only:
        only |= {k for k in TAXONOMY if k.endswith("_mild")}
    unknown = (only or set()) - set(TAXONOMY) - {"mild"}
    if unknown:
        raise SystemExit(f"Unknown --only {sorted(unknown)}. Use: {', '.join(TAXONOMY)} or mild")
    plan = [j for j in jobs() if not only or j[0] in only]
    print(f"{len(plan)} calls, about {sum(j[4] for j in plan)} messages, "
          f"estimated {len(plan) * TOKENS_PER_CALL:,} tokens with {args.model} (cap {args.max_tokens:,})")
    if args.dry_run:
        for label, subtype, _, style, n in plan:
            print(f"  {label:<24} {subtype:<22} {n:>3}  {style[:50]}")
        return

    cache_path = HERE / ("gen_cache_fake.json" if args.fake else "gen_cache.json")
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}
    client = None
    used = sum(v.get("tokens", 0) for v in cache.values())

    plan_keys = []
    for label, subtype, definition, style, n in plan:
        # The definition is part of the key, so editing a definition re-generates that label.
        key = f"{args.model}|{label}|{subtype}|{style}|{n}|{hash_text(definition)}"
        plan_keys.append(key)
        if key in cache:
            continue
        if used >= args.max_tokens:
            print(f"Stopped: {used:,} tokens used, the cap is {args.max_tokens:,}. "
                  "Re-run with a higher --max-tokens to continue; finished calls are kept.")
            break
        if args.fake:
            items, tin, tout = fake_call(label, n)
        else:
            if client is None:
                from openai import OpenAI
                load_dotenv()
                if not os.environ.get("OPENAI_API_KEY"):
                    raise SystemExit("OPENAI_API_KEY not found. Put it in a .env file next to this script.")
                client = OpenAI()
            try:
                resp = client.chat.completions.create(
                    model=args.model,
                    messages=[{"role": "system", "content": SYSTEM},
                              {"role": "user", "content": prompt_for(definition, style, n)}],
                    response_format={"type": "json_object"},
                    max_completion_tokens=4000,
                )
                tin, tout = resp.usage.prompt_tokens, resp.usage.completion_tokens
                content = resp.choices[0].message.content or "{}"
                items = json.loads(content).get("messages", [])
            except Exception as e:  # refusals, bad JSON, rate limits: log and move on
                print(f"  ! {label}/{subtype or '-'}: {type(e).__name__}: {str(e)[:120]}")
                continue
        used += tin + tout
        cache[key] = {"label": label, "subtype": subtype, "style": style, "items": items, "tokens": tin + tout}
        cache_path.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")
        flag = "" if len(items) >= n * 0.8 else "  <- fewer than asked, maybe a partial refusal"
        print(f"  {label:<24} {subtype or '-':<22} got {len(items):>2}/{n}  {used:,} tokens so far{flag}")

    rows = []
    for k in plan_keys:  
        if k not in cache:
            continue
        v = cache[k]
        for it in v["items"]:
            text = str(it.get("text", "")).strip()
            if text:
                mild = v["label"].endswith("_mild")
                base = v["label"].removesuffix("_mild")
                label = "safe" if base.startswith("safe") else LABEL_MAP.get(base, base)
                note = {"safe_hard": "hard negative", "safe_compliments": "compliment"}.get(v["label"],
                                                                                         "mild" if mild else "")
                sev = 0 if label == "safe" else 1 if mild else it.get("severity", "")
                rows.append({"lang": "he", "text": text, "label": label,
                             "severity": sev, "notes": note})
    with open(args.out, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["lang", "text", "label", "severity", "notes"])
        w.writeheader()
        w.writerows(rows)
    print(f"Saved {len(rows)} messages to {Path(args.out).name}. Tokens used in total: {used:,}")
    print("Next: python clean_generated.py")


if __name__ == "__main__":
    main()
