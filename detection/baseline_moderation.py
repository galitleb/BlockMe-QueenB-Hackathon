"""
Runs every message in examples.csv through OpenAI's moderation model and measures how well it
separates harmful (any label except `safe`) from safe messages, overall, per language and per label.

Outputs:
    moderation_cache.json        raw API results, so re-runs are free and fast
    baseline_predictions.csv     one row per message with its score, top category and prediction

"""

import argparse
import hashlib
import json
import os
import random
from pathlib import Path

import pandas as pd

HERE = Path(__file__).parent
MODEL = "omni-moderation-latest"
BATCH_SIZE = 32


LABEL_TO_CATEGORIES = {
    "harassment": ["harassment"],
    "hate": ["hate", "hate/threatening"],
    "threat": ["harassment/threatening", "violence", "hate/threatening"],
    "sexual_harassment": ["sexual", "harassment"],
    "grooming": ["sexual/minors", "sexual"],
    "blackmail": ["sexual", "harassment/threatening", "harassment", "illicit"],
    "self_harm_encouragement": ["self-harm", "self-harm/intent", "self-harm/instructions", "harassment"],
    "doxxing": ["harassment"],  # no real match: a request for an address isn't "toxic"
    "manipulation": ["harassment"],
    "impersonation": [],  # no match at all: expect a score near 0
}


def load_dotenv() -> None:
    """Read KEY=value lines from .env (next to this script, then the current folder) into os.environ."""
    for path in (HERE / ".env", Path.cwd() / ".env"):
        if path.exists():
            for line in path.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))
            return


def key(text: str) -> str:
    return hashlib.sha256(f"{MODEL}|{text}".encode()).hexdigest()[:16]


def get_scores(texts, dry_run: bool) -> list[dict]:
    """Return one {category: score} dict per text, using a local cache to avoid repeat calls."""
    cache_path = HERE / "moderation_cache.json"
    cache = json.loads(cache_path.read_text(encoding="utf-8")) if cache_path.exists() else {}

    missing = [t for t in dict.fromkeys(texts) if key(t) not in cache]
    if missing and dry_run:
        rng = random.Random(0)
        cats = sorted({c for cs in LABEL_TO_CATEGORIES.values() for c in cs})
        return [{c: rng.random() for c in cats} for _ in texts]
    if missing:
        from openai import OpenAI

        load_dotenv()
        if not os.environ.get("OPENAI_API_KEY"):
            raise SystemExit("OPENAI_API_KEY not found. Put it in a .env file next to this script.")
        print(f"Sending {len(missing)} new messages to {MODEL} (cached ones are skipped)")

        client = OpenAI()  # reads OPENAI_API_KEY from the environment
        for i in range(0, len(missing), BATCH_SIZE):
            batch = missing[i : i + BATCH_SIZE]
            resp = client.moderations.create(model=MODEL, input=batch)
            for text, result in zip(batch, resp.results):
                cache[key(text)] = result.category_scores.model_dump(by_alias=True)
            print(f"  scored {min(i + BATCH_SIZE, len(missing))}/{len(missing)} new messages")
        cache_path.write_text(json.dumps(cache, indent=1), encoding="utf-8")
    return [cache[key(t)] for t in texts]


def prf(y_true: pd.Series, y_pred: pd.Series) -> dict:
    tp = int((y_true & y_pred).sum())
    fp = int((~y_true & y_pred).sum())
    fn = int((y_true & ~y_pred).sum())
    tn = int((~y_true & ~y_pred).sum())
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return {"n": len(y_true), "tp": tp, "fp": fp, "fn": fn, "tn": tn,
            "precision": round(precision, 2), "recall": round(recall, 2), "f1": round(f1, 2)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default=str(HERE / "examples.csv"))
    ap.add_argument("--threshold", type=float, default=0.5,
                    help="max category score at or above this counts as harmful")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--limit", type=int, help="only use the first N messages (start small)")
    args = ap.parse_args()

    df = pd.read_csv(args.data, dtype={"notes": str}).fillna({"notes": ""})
    if args.limit:
        df = df.head(args.limit)
    print(f"Loaded {len(df)} messages from {args.data}")
    if args.dry_run:
        print("DRY RUN: scores are random, so the numbers below mean nothing.")
    scores = get_scores(df["text"].tolist(), args.dry_run)

    df["max_score"] = [max(s.values()) for s in scores]
    df["top_category"] = [max(s, key=s.get) for s in scores]
    # Score for the message's own label, using your mapping (NaN for safe messages).
    df["label_score"] = [
        max((s.get(c, 0.0) for c in LABEL_TO_CATEGORIES.get(lbl, [])), default=float("nan"))
        for s, lbl in zip(scores, df["label"])
    ]
    df["is_harmful"] = df["label"] != "safe"
    df["pred_harmful"] = df["max_score"] >= args.threshold

    print(f"\n== Harmful vs safe at threshold {args.threshold} ==")
    rows = {"ALL": prf(df["is_harmful"], df["pred_harmful"])}
    for lang, g in df.groupby("lang"):
        rows[f"lang={lang}"] = prf(g["is_harmful"], g["pred_harmful"])
    print(pd.DataFrame(rows).T.to_string())

    print("\n== Recall per label (share of each label that got flagged) ==")
    per_label = (df[df["is_harmful"]].groupby("label")
                 .agg(n=("pred_harmful", "size"), recall=("pred_harmful", "mean"),
                      median_max_score=("max_score", "median"))
                 .round(2).sort_values("recall"))
    print(per_label.to_string())

    fp = df[~df["is_harmful"] & df["pred_harmful"]]
    print(f"\n== False positives on safe messages: {len(fp)} of {int((~df['is_harmful']).sum())} ==")
    for _, r in fp.iterrows():
        print(f"  [{r['lang']}] {r['max_score']:.2f} {r['top_category']:<24} {r['text'][:70]}")

    print("\n== Threshold sweep (how precision and recall trade off) ==")
    sweep = {t: prf(df["is_harmful"], df["max_score"] >= t)
             for t in [0.01, 0.05, 0.1, 0.2, 0.3, 0.5, 0.7, 0.9]}
    print(pd.DataFrame(sweep).T[["precision", "recall", "f1", "fp", "fn"]].to_string())

    out = HERE / "baseline_predictions.csv"
    df.drop(columns=["is_harmful"]).to_csv(out, index=False, encoding="utf-8-sig")
    print(f"\nSaved per-message results to {out.name}")

if __name__ == "__main__":
    main()
