"""Step 2: clean the generated messages.

Run:
    python clean_generated.py                  # generated_raw.csv -> train.csv + check_sample.csv
    python clean_generated.py --raw new_raw.csv --append   # add a new batch to the existing train.csv
    python clean_generated.py --score          # after you fill check_sample.csv: GPT's label accuracy,
                                               # and your fixed_label corrections are copied into train.csv

removes:
    - exact and near duplicates 
    - messages that are too short or too long to be one chat message
    - anything too similar to a message in examples.csv

"""

import argparse
import re
from difflib import SequenceMatcher
from pathlib import Path

import pandas as pd

HERE = Path(__file__).parent
NEAR_DUP = 0.85  # similarity above this counts as "the same message"


def norm(text: str) -> str:
    text = re.sub(r"[֑-ׇ]", "", str(text))  # Hebrew vowel marks
    text = re.sub(r"[^\w\s]", "", text)                # punctuation and emoji
    return re.sub(r"\s+", " ", text).strip().lower()


def similar(a: str, b: str) -> bool:
    m = SequenceMatcher(None, a, b)
    return m.real_quick_ratio() >= NEAR_DUP and m.quick_ratio() >= NEAR_DUP and m.ratio() >= NEAR_DUP


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--raw", default=str(HERE / "generated_raw.csv"))
    ap.add_argument("--test", default=str(HERE / "examples.csv"))
    ap.add_argument("--sample", type=int, default=100)
    ap.add_argument("--score", action="store_true", help="score your filled-in check_sample.csv")
    ap.add_argument("--append", action="store_true",
                    help="add the cleaned rows to the existing train.csv (keeps your earlier fixes)")
    args = ap.parse_args()

    if args.score:
        s = pd.read_csv(HERE / "check_sample.csv", dtype=str).fillna("")
        done = s[s["correct"].str.lower().isin(["y", "n"])]
        if done.empty:
            raise SystemExit("Fill the `correct` column with y or n first.")
        acc = (done["correct"].str.lower() == "y").mean()
        print(f"GPT label accuracy on {len(done)} checked messages: {acc:.0%}")
        wrong = done[done["correct"].str.lower() == "n"]
        if len(wrong):
            print("\nMistakes by GPT's label:")
            print(wrong.groupby("label").size().sort_values(ascending=False).to_string())
        fixes = s[s["fixed_label"].str.strip() != ""]
        if len(fixes):
            train = pd.read_csv(HERE / "train.csv", dtype={"notes": str}).fillna({"notes": ""})
            fix_map = dict(zip(fixes["id"].astype(int), fixes["fixed_label"].str.strip()))
            hit = train["id"].isin(fix_map)
            train.loc[hit, "label"] = train.loc[hit, "id"].map(fix_map)
            train.loc[hit & (train["label"] == "safe"), "severity"] = 0
            train.to_csv(HERE / "train.csv", index=False, encoding="utf-8")
            print(f"\nApplied {int(hit.sum())} label fixes to train.csv")
        return

    raw = pd.read_csv(args.raw, dtype={"notes": str}).fillna({"notes": ""})
    raw = raw.drop(columns=["subtype"], errors="ignore")
    start = len(raw)
    raw["key"] = raw["text"].map(norm)
    words = raw["key"].str.split().str.len()
    raw = raw[(words >= 2) & (raw["text"].str.len() <= 300)]
    after_len = len(raw)
    raw = raw.drop_duplicates("key")
    after_exact = len(raw)

    kept = []
    for _, g in raw.groupby("label"):
        seen = []
        for idx, k in zip(g.index, g["key"]):
            if not any(similar(k, s) for s in seen):
                seen.append(k)
                kept.append(idx)
    raw = raw.loc[sorted(kept)]
    after_near = len(raw)

    test_keys = [norm(t) for t in pd.read_csv(args.test)["text"]]
    leak = raw["key"].map(lambda k: any(similar(k, t) for t in test_keys))
    raw = raw[~leak]

    if args.append:
        old = pd.read_csv(HERE / "train.csv", dtype={"notes": str}).fillna({"notes": ""})
        old_keys = set(old["text"].map(norm))
        new = raw[~raw["key"].isin(old_keys)].drop(columns="key").reset_index(drop=True)
        new.insert(0, "id", range(int(old["id"].max()) + 1, int(old["id"].max()) + 1 + len(new)))
        merged = pd.concat([old, new[old.columns.intersection(new.columns)]], ignore_index=True)
        merged.to_csv(HERE / "train.csv", index=False, encoding="utf-8")
        print(f"{start} generated -> {len(new)} added to train.csv (now {len(merged)} rows)")
        print(new["label"].value_counts().to_string())
        print("\nRead a few of the new rows in train.csv, then retrain.")
        return

    train = raw.drop(columns="key").reset_index(drop=True)
    train.insert(0, "id", range(1, len(train) + 1))
    train.to_csv(HERE / "train.csv", index=False, encoding="utf-8")

    print(f"{start} generated -> {len(train)} kept")
    print(f"  {start - after_len} too short or long, {after_len - after_exact} exact duplicates, "
          f"{after_exact - after_near} near duplicates, {int(leak.sum())} too close to the test set")
    print("\nMessages per label:")
    print(train["label"].value_counts().to_string())

    sample = train.sample(min(args.sample, len(train)), random_state=42).copy()
    sample["correct"] = ""
    sample["fixed_label"] = ""
    sample[["id", "text", "label", "correct", "fixed_label"]].to_csv(
        HERE / "check_sample.csv", index=False, encoding="utf-8-sig")
    print(f"\nSaved train.csv and check_sample.csv ({len(sample)} rows for your manual check).")
    print("Next: fill check_sample.csv, run `python clean_generated.py --score`, then train_classifier.py")


if __name__ == "__main__":
    main()
