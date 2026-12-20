"""Step 3: fine-tune a free Hebrew model on train.csv and test it on examples.csv.

One model answers two questions about each message:
    label - kind of harm (safe, harassment, threat, ...)
    severity - 0-3 (0 = safe, 3 = urgent; see taxonomy.md)

"""

import argparse
import json
import os
import random
from pathlib import Path

import pandas as pd
import torch
from torch import nn
from torch.utils.data import DataLoader
from transformers import AutoModel, AutoTokenizer

HERE = Path(__file__).parent
SEVERITIES = [0, 1, 2, 3]
SEVERITY_WEIGHT = 0.5   # how much the severity loss counts next to the label loss
IGNORE = -100           # rows with no severity don't train the severity head


SEVERITY_RANGE = {
    "safe": (0, 0), "harassment": (1, 3), "hate": (1, 2), "threat": (2, 3),
    "sexual_harassment": (1, 3), "grooming": (1, 3), "blackmail": (2, 3),
    "self_harm_encouragement": (2, 3), "doxxing": (1, 3), "manipulation": (1, 3),
    "impersonation": (1, 3),
}


class SafetyModel(nn.Module):
    """A Hebrew BERT encoder with two heads: one for the label, one for severity."""

    def __init__(self, encoder, n_labels):
        super().__init__()
        self.encoder = encoder
        hidden = encoder.config.hidden_size
        self.dropout = nn.Dropout(0.1)
        self.label_head = nn.Linear(hidden, n_labels)
        self.severity_head = nn.Linear(hidden, len(SEVERITIES))

    def forward(self, input_ids, attention_mask, token_type_ids=None):
        out = self.encoder(input_ids=input_ids, attention_mask=attention_mask, token_type_ids=token_type_ids)
        cls = self.dropout(out.last_hidden_state[:, 0])   # the [CLS] token summarizes the message
        return self.label_head(cls), self.severity_head(cls)

    def save(self, out, tok, id2label):
        out.mkdir(parents=True, exist_ok=True)
        self.encoder.save_pretrained(out)
        tok.save_pretrained(out)
        torch.save({"label_head": self.label_head.state_dict(),
                    "severity_head": self.severity_head.state_dict()}, out / "heads.pt")
        (out / "labels.json").write_text(json.dumps(
            {"id2label": {str(i): l for i, l in id2label.items()}, "severities": SEVERITIES},
            ensure_ascii=False, indent=1), encoding="utf-8")


def load_trained(out):
    out = Path(out)
    if not (out / "heads.pt").exists():
        raise SystemExit(f"{out}/ has no heads.pt: it was trained before severity was added, "
                         "or not trained yet. Train it again with: python train_classifier.py --out " + str(out))
    meta = json.loads((out / "labels.json").read_text(encoding="utf-8"))
    id2label = {int(i): l for i, l in meta["id2label"].items()}
    model = SafetyModel(AutoModel.from_pretrained(out, add_pooling_layer=False), len(id2label))
    heads = torch.load(out / "heads.pt", map_location="cpu")
    model.label_head.load_state_dict(heads["label_head"])
    model.severity_head.load_state_dict(heads["severity_head"])
    return model.eval(), AutoTokenizer.from_pretrained(out), id2label


def load_base_encoder(name):
    """Load a pretrained Hebrew BERT, and refuse to continue if its weights did not actually load
    (that would mean training from a blank model)."""
    enc, info = AutoModel.from_pretrained(name, output_loading_info=True, add_pooling_layer=False)
    missing = [k for k in info["missing_keys"] if "pooler" not in k]
    if missing:
        print(f"{len(missing)} pretrained weights did not load; trying the raw checkpoint format")
        state = raw_checkpoint(name)
        if state is not None:
            try:
                res = enc.load_state_dict(state, strict=False)
                missing = [k for k in res.missing_keys if "pooler" not in k]
            except RuntimeError as e:  # shapes don't match this architecture
                print(f"Raw checkpoint does not fit: {str(e)[:150]}")
    if missing:
        raise SystemExit(
            f"Stopped: {len(missing)} pretrained weights of {name} could not be loaded "
            f"(e.g. {missing[0]}), so training would start from a blank model. "
            "Use --model dicta-il/dictabert instead.")
    print(f"Loaded pretrained weights from {name}")
    return enc


def raw_checkpoint(name):
    try:
        if os.path.isdir(name):
            files = [os.path.join(name, f) for f in os.listdir(name)]
        else:
            from huggingface_hub import hf_hub_download, list_repo_files
            files = [hf_hub_download(name, f) for f in list_repo_files(name)
                     if f.endswith((".bin", ".pt", ".pth"))]
        for path in files:
            if not path.endswith((".bin", ".pt", ".pth")):
                continue
            ckpt = torch.load(path, map_location="cpu", weights_only=False)
            sd = ckpt.get("model", ckpt) if isinstance(ckpt, dict) else None
            if not isinstance(sd, dict) or not sd:
                continue
            sd = {k.removeprefix("module.").removeprefix("bert."): v for k, v in sd.items() if torch.is_tensor(v)}
            # Keep only the encoder; drop the old classifier / language-model heads.
            return {k: v for k, v in sd.items() if not k.startswith(("classifier", "cls."))}
    except Exception as e:
        print(f"Could not read the raw checkpoint: {type(e).__name__}: {e}")
    return None


def pick_device():
    if torch.cuda.is_available():
        return "cuda"
    if torch.backends.mps.is_available():
        return "mps"
    return "cpu"


def severity_column(df):
    """Severity as int 0-3, or IGNORE where missing/invalid."""
    if "severity" not in df:
        return [IGNORE] * len(df)
    s = pd.to_numeric(df["severity"], errors="coerce")
    return [int(v) if v == v and int(v) in SEVERITIES else IGNORE for v in s]


def clamp_to_taxonomy(df):
    """Move training severities into each label's allowed range. Returns the fixed df and how
    many rows changed."""
    sev = severity_column(df)
    fixed = []
    for lbl, v in zip(df["label"], sev):
        lo, hi = SEVERITY_RANGE.get(lbl, (0, 3))
        fixed.append(v if v == IGNORE else min(max(v, lo), hi))
    changed = sum(a != b for a, b in zip(sev, fixed))
    return df.assign(severity=fixed), changed


def severity_weights(sev):
    """Rare severity levels count more in the loss (1/sqrt of frequency), so the model doesn't
    learn to answer 2 for everything."""
    counts = torch.tensor([max(1, sum(v == k for v in sev)) for k in SEVERITIES], dtype=torch.float)
    w = counts.pow(-0.5)
    return w / w.mean()


def batches(df, tok, label2id, max_len, batch_size, shuffle):
    sev = severity_column(df)

    def collate(rows):
        enc = tok([r[0] for r in rows], padding=True, truncation=True, max_length=max_len,
                  return_tensors="pt")
        enc["labels"] = torch.tensor([label2id[r[1]] for r in rows])
        enc["severity"] = torch.tensor([r[2] for r in rows])
        return enc
    return DataLoader(list(zip(df["text"], df["label"], sev)), batch_size=batch_size,
                      shuffle=shuffle, collate_fn=collate)


def model_inputs(b):
    return {k: v for k, v in b.items() if k in ("input_ids", "attention_mask", "token_type_ids")}


def consistent_severity(label, sev_probs, sev3_threshold=None):
    """Severity must agree with the label: pick the most likely level inside the label's range
    from taxonomy.md (safe -> 0, threat -> 2 or 3, ...)."""
    lo, hi = SEVERITY_RANGE.get(label, (0 if label == "safe" else 1, 0 if label == "safe" else 3))
    if sev3_threshold is not None and lo <= 3 <= hi and sev_probs[3] >= sev3_threshold:
        return 3
    allowed = range(lo, hi + 1)
    return max(allowed, key=lambda k: sev_probs[k])


@torch.no_grad()
def predict(model, loader, device, id2label, sev3_threshold=None):
    model.eval()
    labels, conf, sevs, label_probs, sev_probs = [], [], [], [], []
    for b in loader:
        b = {k: v.to(device) for k, v in b.items()}
        lo, so = model(**model_inputs(b))
        lp, sp = lo.softmax(-1).cpu(), so.softmax(-1).cpu()
        for l_row, s_row in zip(lp.tolist(), sp.tolist()):
            lbl = id2label[max(range(len(l_row)), key=l_row.__getitem__)]
            labels.append(lbl)
            conf.append(round(max(l_row), 3))
            sevs.append(consistent_severity(lbl, s_row, sev3_threshold))
            label_probs.append(l_row)
            sev_probs.append(s_row)
    return labels, conf, sevs, label_probs, sev_probs


def prf(y_true, y_pred, positive):
    tp = sum(t == positive and p == positive for t, p in zip(y_true, y_pred))
    fp = sum(t != positive and p == positive for t, p in zip(y_true, y_pred))
    fn = sum(t == positive and p != positive for t, p in zip(y_true, y_pred))
    pr = tp / (tp + fp) if tp + fp else 0.0
    rc = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * pr * rc / (pr + rc) if pr + rc else 0.0
    return round(pr, 2), round(rc, 2), round(f1, 2), tp + fn


def report(y_true, y_pred, labels):
    rows = {lbl: dict(zip(["precision", "recall", "f1", "n"], prf(y_true, y_pred, lbl))) for lbl in labels}
    table = pd.DataFrame(rows).T
    macro_f1 = table.loc[table["n"] > 0, "f1"].mean()
    acc = sum(t == p for t, p in zip(y_true, y_pred)) / len(y_true)
    bt = ["harmful" if t != "safe" else "safe" for t in y_true]
    bp = ["harmful" if p != "safe" else "safe" for p in y_pred]
    binary = dict(zip(["precision", "recall", "f1", "n"], prf(bt, bp, "harmful")))
    return table, round(acc, 3), round(float(macro_f1), 3), binary


def severity_report(true_sev, pred_sev):
    pairs = [(t, p) for t, p in zip(true_sev, pred_sev) if t != IGNORE]
    if not pairs:
        return None
    exact = sum(t == p for t, p in pairs) / len(pairs)
    within = sum(abs(t - p) <= 1 for t, p in pairs) / len(pairs)
    threes = [p for t, p in pairs if t == 3]
    rec3 = sum(p == 3 for p in threes) / len(threes) if threes else None
    confusion = pd.crosstab(pd.Series([t for t, _ in pairs], name="true"),
                            pd.Series([p for _, p in pairs], name="pred"))
    return {"exact": round(exact, 3), "within_1": round(within, 3),
            "recall_3": None if rec3 is None else round(rec3, 3), "n": len(pairs), "confusion": confusion}


def print_severity(sr):
    if sr is None:
        print("severity: no severity column, skipped")
        return
    r3 = "n/a" if sr["recall_3"] is None else sr["recall_3"]
    print(f"severity: exact {sr['exact']}   within 1 {sr['within_1']}   severity-3 recall {r3}   (n={sr['n']})")
    print("severity confusion (rows = true, columns = predicted):")
    print(sr["confusion"].to_string())


def sweep_sev3(df, pred, sev_probs):
    true = severity_column(df)
    if not any(t == 3 for t in true):
        return
    print("\n--sev3-threshold sweep (urgent = severity 3):")
    print("threshold  urgent_recall  urgent_precision  urgent_alerts")
    for th in [None, 0.5, 0.4, 0.3, 0.2, 0.1]:
        ps = [consistent_severity(l, sp, th) for l, sp in zip(pred, sev_probs)]
        pairs = [(t, p) for t, p in zip(true, ps) if t != IGNORE]
        tp = sum(t == 3 and p == 3 for t, p in pairs)
        alerts = sum(p == 3 for _, p in pairs)
        n3 = sum(t == 3 for t, _ in pairs)
        prec = tp / alerts if alerts else 0.0
        print(f"{'none' if th is None else th:<10} {tp / n3:<14.2f} {prec:<17.2f} {alerts}")


def train(args):
    random.seed(args.seed)
    torch.manual_seed(args.seed)
    device = pick_device()
    full = pd.read_csv(args.train, dtype={"notes": str}).fillna({"notes": ""})
    test = pd.read_csv(args.test, dtype={"notes": str}).fillna({"notes": ""})
    labels = sorted(set(full["label"]) | set(test["label"]))
    label2id = {l: i for i, l in enumerate(labels)}
    id2label = {i: l for l, i in label2id.items()}

    full, clamped = clamp_to_taxonomy(full)
    if clamped:
        print(f"{clamped} training severities were outside their label's range in taxonomy.md and were moved into it")
    val = full.groupby("label", group_keys=False).sample(frac=0.1, random_state=args.seed)
    tr = full.drop(val.index)
    no_sev = sum(s == IGNORE for s in severity_column(full))
    print(f"device={device}  train={len(tr)}  validation={len(val)}  test={len(test)}  labels={len(labels)}"
          + (f"  (rows without severity: {no_sev})" if no_sev else ""))

    tok = AutoTokenizer.from_pretrained(args.model)
    model = SafetyModel(load_base_encoder(args.model), len(labels)).to(device)

    tr_dl = batches(tr, tok, label2id, args.max_len, args.batch_size, True)
    val_dl = batches(val, tok, label2id, args.max_len, args.batch_size, False)
    test_dl = batches(test, tok, label2id, args.max_len, args.batch_size, False)

    ce = nn.CrossEntropyLoss(ignore_index=IGNORE)
    sev_w = severity_weights(severity_column(tr))
    print("severity loss weights (0-3): " + "  ".join(f"{w:.2f}" for w in sev_w.tolist()))
    ce_sev = nn.CrossEntropyLoss(ignore_index=IGNORE, weight=sev_w.to(device))
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.01)
    total = len(tr_dl) * args.epochs
    sched = torch.optim.lr_scheduler.LambdaLR(opt, lambda s: min(1.0, (s + 1) / (0.1 * total + 1)) * max(0.0, 1 - s / total))

    best_f1, out = -1.0, Path(args.out)
    for epoch in range(1, args.epochs + 1):
        model.train()
        loss_sum = 0.0
        for b in tr_dl:
            b = {k: v.to(device) for k, v in b.items()}
            label_logits, sev_logits = model(**model_inputs(b))
            loss = ce(label_logits, b["labels"])
            if (b["severity"] != IGNORE).any():
                loss = loss + SEVERITY_WEIGHT * ce_sev(sev_logits, b["severity"])
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step(); sched.step(); opt.zero_grad()
            loss_sum += loss.item()
        vl, _, vs, _, _ = predict(model, val_dl, device, id2label)
        _, vacc, vf1, _ = report(list(val["label"]), vl, labels)
        vsr = severity_report(severity_column(val), vs)
        sev_txt = f"  severity exact {vsr['exact']}" if vsr else ""
        print(f"epoch {epoch}: train loss {loss_sum / len(tr_dl):.3f}  validation accuracy {vacc}  macro F1 {vf1}{sev_txt}")
        if vf1 > best_f1:   # the label stays the main goal, so the best epoch is chosen by label F1
            best_f1 = vf1
            model.save(out, tok, id2label)
    print(f"Best validation macro F1 {best_f1}; model saved to {out}/")

    # Final test on the hand-checked set, with the best saved model.
    model, _, _ = load_trained(out)
    model.to(device)
    pred, conf, pred_sev, _, _ = predict(model, test_dl, device, id2label, args.sev3_threshold)
    table, acc, macro_f1, binary = report(list(test["label"]), pred, labels)
    sr = severity_report(severity_column(test), pred_sev)
    print(f"\n== TEST on {args.test} ==")
    print(f"accuracy {acc}   macro F1 {macro_f1}")
    print(f"harmful vs safe: precision {binary['precision']}  recall {binary['recall']}  F1 {binary['f1']}"
          "   <- compare with baseline_moderation.py")
    print(table.sort_values("f1").to_string())
    print()
    print_severity(sr)

    test = test.assign(pred=pred, confidence=conf, pred_severity=pred_sev)
    test.to_csv(out / "test_predictions.csv", index=False, encoding="utf-8-sig")
    errors = test[test["label"] != test["pred"]]
    print(f"\n{len(errors)} label mistakes (all in {out}/test_predictions.csv). First 10:")
    for _, r in errors.head(10).iterrows():
        print(f"  true={r['label']:<24} pred={r['pred']:<24} {r['text'][:60]}")
    sev_json = None if sr is None else {k: v for k, v in sr.items() if k != "confusion"}
    (out / "metrics.json").write_text(json.dumps(
        {"base_model": args.model, "test_accuracy": acc, "test_macro_f1": macro_f1,
         "test_binary": binary, "test_severity": sev_json,
         "per_label": table.to_dict(orient="index")}, indent=1), encoding="utf-8")


def predict_text(args):
    model, tok, id2label = load_trained(args.out)

    def show(text):
        with torch.no_grad():
            enc = tok(text, return_tensors="pt", truncation=True, max_length=args.max_len)
            lo, so = model(**model_inputs(enc))
        lp, sp = lo.softmax(-1)[0], so.softmax(-1)[0]
        top = lp.topk(min(3, len(lp)))
        best = id2label[int(top.indices[0])]
        sev = consistent_severity(best, sp.tolist(), args.sev3_threshold)
        print(f"  severity {sev}/3")
        for score, i in zip(top.values.tolist(), top.indices.tolist()):
            print(f"  {id2label[i]:<24} {score:.2f}")

    if args.predict:
        show(args.predict)
        return
    print("Type a message and press Enter (empty line to quit).")
    while True:
        text = input("> ").strip()
        if not text:
            break
        show(text)


def evaluate_file(args):
    device = pick_device()
    model, tok, id2label = load_trained(args.out)
    model.to(device)
    labels = sorted(id2label.values())
    label2id = {l: i for i, l in id2label.items()}
    df = pd.read_csv(args.eval, dtype={"notes": str}).fillna({"notes": ""})
    unknown = sorted(set(df["label"]) - set(labels))
    if unknown:
        raise SystemExit(f"Unknown labels in {args.eval}: {unknown}. Use: {labels}")
    pred, conf, pred_sev, _, sev_probs = predict(
        model, batches(df, tok, label2id, args.max_len, args.batch_size, False), device, id2label,
        args.sev3_threshold)
    table, acc, macro_f1, binary = report(list(df["label"]), pred, labels)
    print(f"== {args.eval}: {len(df)} messages ==")
    print(f"accuracy {acc}   macro F1 {macro_f1}")
    print(f"harmful vs safe: precision {binary['precision']}  recall {binary['recall']}  F1 {binary['f1']}")
    print(table[table["n"] > 0].sort_values("f1").to_string())
    print()
    print_severity(severity_report(severity_column(df), pred_sev))
    sweep_sev3(df, pred, sev_probs)
    df = df.assign(pred=pred, confidence=conf, pred_severity=pred_sev)
    out = Path(args.eval).with_name(Path(args.eval).stem + "_predictions.csv")
    df.to_csv(out, index=False, encoding="utf-8-sig")
    print(f"Saved {out.name}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="dicta-il/dictabert")
    ap.add_argument("--train", default=str(HERE / "train.csv"))
    ap.add_argument("--test", default=str(HERE / "examples.csv"))
    ap.add_argument("--out", default=str(HERE / "model_out"))
    ap.add_argument("--epochs", type=int, default=4)
    ap.add_argument("--batch-size", type=int, default=16)
    ap.add_argument("--lr", type=float, default=3e-5)
    ap.add_argument("--max-len", type=int, default=96)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--sev3-threshold", type=float, default=0.3,
                    help="call severity 3 when P(3) >= this. 0.3 was chosen on fresh_test.csv "
                         "(urgent recall 0.43 -> 0.57). Use 1.0 to turn it off")
    ap.add_argument("--predict", help="classify one message with the trained model")
    ap.add_argument("--interactive", action="store_true", help="type messages and see predictions")
    ap.add_argument("--eval", help="score a labeled CSV with the trained model (no training)")
    args = ap.parse_args()
    if args.eval:
        evaluate_file(args)
    elif args.predict or args.interactive:
        predict_text(args)
    else:
        train(args)


if __name__ == "__main__":
    main()
