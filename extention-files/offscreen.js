// BlockMe model page (hidden)
// Runs the harmful-message model on the user's computer. Message text is never sent or logged.
// background.js sends { target: "offscreen", type: "BLOCKME_DETECT", body } and gets the same
// answer shape as POST /api/detect.

import * as ort from "./lib/ort.wasm.bundle.min.mjs";
import { Tokenizer } from "./lib/tokenizers.min.mjs";

// Keep these the same as detection/service/app.py and detection/train_classifier.py
const OFFENSIVE_THRESHOLD = 0.5;
const SEV3_THRESHOLD = 0.3;
const MAX_TOKENS = 128;
const SEVERITY_RANGE = {
  safe: [0, 0], harassment: [1, 3], hate: [1, 2], threat: [2, 3],
  sexual_harassment: [1, 3], grooming: [1, 3], blackmail: [2, 3],
  self_harm_encouragement: [2, 3], doxxing: [1, 3], manipulation: [1, 3],
  impersonation: [1, 3]
};

ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = chrome.runtime.getURL("lib/");

let modelPromise = null;
let queue = Promise.resolve(); // the model handles one request at a time

async function loadModel() {
  const url = (name) => chrome.runtime.getURL(`model/${name}`);
  const json = (name) => fetch(url(name)).then((r) => r.json());
  const [tokenizerJson, tokenizerConfig, labels, session] = await Promise.all([
    json("tokenizer.json"),
    json("tokenizer_config.json"),
    json("labels.json"),
    ort.InferenceSession.create(url("model.onnx"), { executionProviders: ["wasm"] })
  ]);
  console.log("BlockMe model loaded");
  return { tokenizer: new Tokenizer(tokenizerJson, tokenizerConfig), id2label: labels.id2label, session };
}

function getModel() {
  if (!modelPromise) {
    modelPromise = loadModel().catch((err) => {
      modelPromise = null; // try again on the next request
      throw err;
    });
  }
  return modelPromise;
}

function softmax(values) {
  const max = Math.max(...values);
  const exps = Array.from(values, (v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0);
  return exps.map((v) => v / sum);
}

// Severity must agree with the label (consistent_severity in train_classifier.py)
function pickSeverity(label, probs) {
  const [low, high] = SEVERITY_RANGE[label] || [1, 3];
  if (high === 3 && probs[3] >= SEV3_THRESHOLD) return 3;
  let best = low;
  for (let s = low + 1; s <= high; s += 1) {
    if (probs[s] > probs[best]) best = s;
  }
  return best;
}

async function analyze(text) {
  const { tokenizer, id2label, session } = await getModel();

  let ids = tokenizer.encode(text).ids;
  // Cut long messages but keep the closing [SEP] token, like the Python tokenizer
  if (ids.length > MAX_TOKENS) ids = [...ids.slice(0, MAX_TOKENS - 1), ids[ids.length - 1]];

  const tensor = (values) => new ort.Tensor("int64", BigInt64Array.from(values, BigInt), [1, ids.length]);
  const output = await session.run({
    input_ids: tensor(ids),
    attention_mask: tensor(ids.map(() => 1)),
    token_type_ids: tensor(ids.map(() => 0))
  });
  const labelProbs = softmax(output.label_logits.data);
  const severityProbs = softmax(output.severity_logits.data);

  const safeId = labelProbs.findIndex((_p, i) => id2label[i] === "safe");
  const score = 1 - labelProbs[safeId];
  const isOffensive = score >= OFFENSIVE_THRESHOLD;
  let id = safeId;
  if (isOffensive) {
    // the most likely harmful label, even if "safe" alone scored a little higher
    const harmful = labelProbs.map((p, i) => (i === safeId ? -1 : p));
    id = harmful.indexOf(Math.max(...harmful));
  }
  const label = id2label[id];
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    score: round(score),
    is_offensive: isOffensive,
    label,
    severity: pickSeverity(label, severityProbs),
    confidence: round(labelProbs[id])
  };
}

async function detect(body) {
  const results = [];
  for (const { id, text } of body?.messages || []) {
    results.push({ id, ...(await analyze(text)) });
  }
  return { results };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.target !== "offscreen" || message.type !== "BLOCKME_DETECT") return;
  const job = queue.then(() => detect(message.body));
  queue = job.catch(() => {});
  job
    .then((data) => sendResponse({ ok: true, status: 200, data, error: null }))
    .catch((err) => {
      console.error("BlockMe model failed:", err);
      sendResponse({ ok: false, status: 503, data: null, error: `model: ${err.message}` });
    });
  return true; // the answer comes later (async)
});
