// 나이트로그 · 브라우저 YOLOv8 판정 워커 (설치 없음, 화면 스레드와 분리해 버벅임 방지)
// 모델: Ultralytics YOLOv8 (AGPL-3.0) → ONNX fp16, onnxruntime-web(MIT)로 실행. 기물(의자·테이블·벤치)만 돌려준다.
const ORT_VER = '1.31.1';
importScripts(`https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/ort.all.min.js`);
ort.env.wasm.wasmPaths = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ORT_VER}/dist/`;
ort.env.wasm.numThreads = Math.min(4, (self.navigator && navigator.hardwareConcurrency) || 2);

const KEEP = { 56: 'chair', 60: 'dining table', 13: 'bench' }; // 사람(0)은 버린다
let sess = null, S = 640, backend = '';

async function load(url, size, ep) {
  S = size || 640;
  const tries = [];
  if (ep !== 'wasm' && self.navigator && navigator.gpu) tries.push(['webgpu']);
  tries.push(['wasm']);
  let lastErr;
  for (const ep of tries) {
    try { sess = await ort.InferenceSession.create(url, { executionProviders: ep, graphOptimizationLevel: 'all' }); backend = ep[0]; return backend; }
    catch (e) { lastErr = e; }
  }
  throw lastErr;
}

function iou(a, b) {
  const x1 = Math.max(a[0], b[0]), y1 = Math.max(a[1], b[1]), x2 = Math.min(a[0] + a[2], b[0] + b[2]), y2 = Math.min(a[1] + a[3], b[1] + b[3]);
  const i = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
  return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-6);
}

async function detect(img, minScore) {
  // img: ImageData (letterbox 전 원본 크기 w×h). 레터박스로 S×S에 맞춘다.
  const w = img.width, h = img.height, r = Math.min(S / w, S / h);
  const nw = Math.round(w * r), nh = Math.round(h * r), px = (S - nw) >> 1, py = (S - nh) >> 1;
  const cv = new OffscreenCanvas(S, S), cx = cv.getContext('2d', { willReadFrequently: true });
  cx.fillStyle = 'rgb(114,114,114)'; cx.fillRect(0, 0, S, S);
  const src = new OffscreenCanvas(w, h); src.getContext('2d').putImageData(img, 0, 0);
  cx.drawImage(src, 0, 0, w, h, px, py, nw, nh);
  const d = cx.getImageData(0, 0, S, S).data, N = S * S, f = new Float32Array(3 * N);
  for (let i = 0; i < N; i++) { f[i] = d[i * 4] / 255; f[N + i] = d[i * 4 + 1] / 255; f[2 * N + i] = d[i * 4 + 2] / 255; }
  const t0 = performance.now();
  const out = await sess.run({ [sess.inputNames[0]]: new ort.Tensor('float32', f, [1, 3, S, S]) });
  const ms = performance.now() - t0;
  const o = out[sess.outputNames[0]], data = o.data, A = o.dims[2]; // [1, 84, A]
  const cand = [];
  for (let j = 0; j < A; j++) {
    let best = -1, bc = -1;
    for (const c in KEEP) { const s = data[(4 + +c) * A + j]; if (s > best) { best = s; bc = +c; } }
    if (best < minScore) continue;
    const cxv = data[j], cyv = data[A + j], bw = data[2 * A + j], bh = data[3 * A + j];
    cand.push({ bbox: [(cxv - bw / 2 - px) / r, (cyv - bh / 2 - py) / r, bw / r, bh / r], score: best, class: KEEP[bc] });
  }
  cand.sort((a, b) => b.score - a.score);
  const keep = [];
  for (const c of cand) { if (keep.every(k => k.class !== c.class || iou(k.bbox, c.bbox) < 0.45)) keep.push(c); if (keep.length >= 100) break; }
  return { preds: keep, ms };
}

onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === 'load') postMessage({ type: 'loaded', backend: await load(m.url, m.size, m.ep) });
    else if (m.type === 'detect') { const r = await detect(m.img, m.minScore ?? 0.25); postMessage({ type: 'result', id: m.id, ...r }); }
  } catch (e) { postMessage({ type: 'error', id: m.id, error: String(e && e.message || e) }); }
};
