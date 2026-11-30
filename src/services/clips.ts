// Local-only clips: record a game canvas with MediaRecorder (max 30 s), then Download or Share.
type ClipState = { recorder: MediaRecorder; chunks: Blob[]; startedAt: number; timer: number; resolve?: (blob: Blob | null) => void };
let state: ClipState | null = null;
export const maxClipMs = 30_000;

function pickType() {
  const types = ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"];
  return types.find(type => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(type)) ?? "";
}
export function clipsSupported() { return typeof MediaRecorder !== "undefined" && typeof HTMLCanvasElement !== "undefined" && "captureStream" in HTMLCanvasElement.prototype; }
export function isRecording() { return state !== null; }
export function recordingMs() { return state ? Date.now() - state.startedAt : 0; }

export function start(canvas: HTMLCanvasElement, fps = 30) {
  if (!clipsSupported() || state) return false;
  return startStream(canvas.captureStream(fps));
}
// Classic duels are DOM, not canvas: ask the browser to capture this tab (it shows its own picker).
export function tabCaptureSupported() { return typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getDisplayMedia); }
export async function startTab() {
  if (state || !tabCaptureSupported()) return false;
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false, preferCurrentTab: true, selfBrowserSurface: "include" } as DisplayMediaStreamOptions);
    return startStream(stream);
  } catch { return false; }
}
function startStream(stream: MediaStream) {
  stream.getVideoTracks()[0]?.addEventListener("ended", () => void stop());
  const mimeType = pickType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 4_000_000 } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  const current: ClipState = { recorder, chunks, startedAt: Date.now(), timer: window.setTimeout(() => void stop(), maxClipMs) };
  recorder.onstop = () => {
    stream.getTracks().forEach(track => track.stop());
    const blob = chunks.length ? new Blob(chunks, { type: recorder.mimeType || "video/webm" }) : null;
    current.resolve?.(blob);
    window.dispatchEvent(new CustomEvent("hn:clip-ready", { detail: blob }));
  };
  recorder.start(500);
  state = current;
  return true;
}
export function stop(): Promise<Blob | null> {
  const current = state;
  if (!current) return Promise.resolve(null);
  state = null;
  window.clearTimeout(current.timer);
  return new Promise(resolve => { current.resolve = resolve; if (current.recorder.state !== "inactive") current.recorder.stop(); else resolve(null); });
}
export function clipName(blob: Blob) { return `high-noon-clip-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${blob.type.includes("mp4") ? "mp4" : "webm"}`; }
export function download(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: clipName(blob) });
  document.body.append(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export async function share(blob: Blob) {
  const file = new File([blob], clipName(blob), { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "High Noon Showdown clip", text: "Caught on the street at gobbagoosh.com" }); return true; } catch { return false; }
  }
  download(blob);
  return false;
}

declare global { interface Window { hnClips: { start: typeof start; startTab: typeof startTab; stop: typeof stop; download: typeof download; share: typeof share; isRecording: typeof isRecording; supported: typeof clipsSupported } } }
window.hnClips = { start, startTab, stop, download, share, isRecording, supported: clipsSupported };
