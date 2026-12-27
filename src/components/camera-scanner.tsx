"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/panel";
import { buttonClasses } from "@/components/pill-button";
import { createFrameDecoder } from "@/lib/barcode-decode";
import { type CameraProblem, cameraProblem, cameraSupport } from "@/lib/camera";
import type { Lang } from "@/lib/language";
import { createScanGate } from "@/lib/scan-gate";

// An optional camera scanner for phones and tablets: a button that opens a full-screen window with the live
// camera, a frame to aim with, a torch switch where the camera has one, a beep and a flash when a code is read,
// and a box to type the code when the camera can't be used. Each code read is handed to `onCode`, which says
// whether the screen used it (added the product) or not.

const text = {
  th: {
    open: "สแกนด้วยกล้อง (Scan with camera)",
    title: "สแกนบาร์โค้ด / QR (Scan barcode / QR)",
    close: "ปิด (Close)",
    aim: "ให้บาร์โค้ดหรือ QR อยู่ในกรอบ แล้วถือให้นิ่ง (Keep the barcode or QR code inside the frame and hold steady)",
    starting: "กำลังเปิดกล้อง… (Starting camera…)",
    torchOn: "เปิดไฟฉาย (Flash on)",
    torchOff: "ปิดไฟฉาย (Flash off)",
    keep: "สแกนต่อเนื่อง ไม่ปิดหน้าต่างหลังสแกน (Keep scanning: don't close after each scan)",
    used: (code: string) => `✓ สแกนแล้ว (Scanned) ${code}`,
    notUsed: (code: string) => `ไม่พบสินค้านี้ หรือมีหลายรายการ ดูที่ช่องค้นหา (Not found, or several match: see the search box) ${code}`,
    manual: "หรือกรอกบาร์โค้ด / SKU เอง (Or type the barcode / SKU)",
    manualPlaceholder: "บาร์โค้ดหรือ SKU (Barcode or SKU)",
    manualSubmit: "ค้นหา (Search)",
    problems: {
      insecure: "กล้องใช้ได้เฉพาะหน้าเว็บที่เป็น HTTPS เท่านั้น กรุณาเปิดระบบผ่านที่อยู่ https:// หรือกรอกบาร์โค้ดด้านล่าง (The camera only works on a secure https:// page. Open the system through its https:// address, or type the barcode below)",
      unsupported: "เบราว์เซอร์นี้ไม่รองรับการใช้กล้อง กรุณาใช้ Safari หรือ Chrome รุ่นใหม่ หรือกรอกบาร์โค้ดด้านล่าง (This browser can't use the camera. Use a current Safari or Chrome, or type the barcode below)",
      denied: "ไม่ได้รับอนุญาตให้ใช้กล้อง กรุณาอนุญาตกล้องในการตั้งค่าของเบราว์เซอร์สำหรับเว็บไซต์นี้ แล้วลองใหม่ หรือกรอกบาร์โค้ดด้านล่าง (Camera permission was denied. Allow the camera for this site in the browser settings and try again, or type the barcode below)",
      nocamera: "ไม่พบกล้องในอุปกรณ์นี้ กรุณากรอกบาร์โค้ดด้านล่าง (No camera was found on this device. Type the barcode below)",
      busy: "กล้องกำลังถูกใช้งานอยู่ กรุณาปิดแอปหรือแท็บอื่นที่ใช้กล้อง แล้วลองใหม่ (The camera is in use. Close the other app or tab that uses it and try again)",
      error: "เปิดกล้องไม่สำเร็จ กรุณาลองใหม่ หรือกรอกบาร์โค้ดด้านล่าง (The camera could not be started. Try again, or type the barcode below)",
    },
  },
  ja: {
    open: "カメラでスキャン (Scan with camera)",
    title: "バーコード / QRをスキャン (Scan barcode / QR)",
    close: "閉じる (Close)",
    aim: "バーコードまたはQRコードを枠の中に入れて、動かさないでください (Keep the barcode or QR code inside the frame and hold steady)",
    starting: "カメラを起動中… (Starting camera…)",
    torchOn: "ライトをつける (Flash on)",
    torchOff: "ライトを消す (Flash off)",
    keep: "連続スキャン：スキャン後に閉じない (Keep scanning: don't close after each scan)",
    used: (code: string) => `✓ スキャンしました (Scanned) ${code}`,
    notUsed: (code: string) => `商品が見つからないか、複数該当します。検索欄を確認してください (Not found, or several match: see the search box) ${code}`,
    manual: "またはバーコード / SKUを入力 (Or type the barcode / SKU)",
    manualPlaceholder: "バーコードまたはSKU (Barcode or SKU)",
    manualSubmit: "検索 (Search)",
    problems: {
      insecure: "カメラはHTTPSのページでのみ使用できます。https:// のアドレスで開くか、下にバーコードを入力してください (The camera only works on a secure https:// page. Open the system through its https:// address, or type the barcode below)",
      unsupported: "このブラウザではカメラを使用できません。最新のSafariまたはChromeを使うか、下にバーコードを入力してください (This browser can't use the camera. Use a current Safari or Chrome, or type the barcode below)",
      denied: "カメラの使用が許可されていません。ブラウザの設定でこのサイトのカメラを許可してからやり直すか、下にバーコードを入力してください (Camera permission was denied. Allow the camera for this site in the browser settings and try again, or type the barcode below)",
      nocamera: "この端末にカメラが見つかりません。下にバーコードを入力してください (No camera was found on this device. Type the barcode below)",
      busy: "カメラは使用中です。カメラを使っている他のアプリやタブを閉じてから、もう一度お試しください (The camera is in use. Close the other app or tab that uses it and try again)",
      error: "カメラを起動できませんでした。もう一度お試しいただくか、下にバーコードを入力してください (The camera could not be started. Try again, or type the barcode below)",
    },
  },
} as const;

// The same code read again within this many milliseconds is the same scan.
const DEBOUNCE_MS = 1200;
// After a code the screen used, the window closes this many milliseconds later (long enough to see the green flash).
const CLOSE_MS = 700;
// How often a frame is read.
const FRAME_MS = 120;

type AudioContextClass = typeof AudioContext;
const newAudio = (): AudioContext | null => {
  const Context: AudioContextClass | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioContextClass }).webkitAudioContext;
  try {
    return Context ? new Context() : null;
  } catch {
    return null;
  }
};

// A short high beep for a code the screen used, a lower one when it didn't.
function beep(audio: AudioContext | null, used: boolean) {
  if (!audio) return;
  try {
    void audio.resume();
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = used ? 1200 : 320;
    gain.gain.value = 0.08;
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start();
    oscillator.stop(audio.currentTime + (used ? 0.12 : 0.25));
  } catch {
    // No sound is fine: the flash still shows.
  }
}

// `single`: one scan per opening (the window always closes after a used code and has no Keep scanning box), for
// filling a form field.
export function CameraScanButton({ lang, onCode, single = false }: { lang: Lang; onCode: (code: string) => Promise<boolean>; single?: boolean }) {
  const t = text[lang];
  const [open, setOpen] = useState(false);
  const [audio, setAudio] = useState<AudioContext | null>(null);
  const opener = useRef<HTMLButtonElement>(null);

  function show() {
    // Made inside the tap, which is the only moment iPhones and iPads let a page make sound.
    setAudio(newAudio());
    setOpen(true);
  }
  function hide() {
    setOpen(false);
    void audio?.close().catch(() => {});
    setAudio(null);
    opener.current?.focus();
  }

  return (
    <>
      <button type="button" ref={opener} onClick={show} aria-label={t.open} title={t.open} className={buttonClasses("search", single ? "!h-10 !w-10 !p-0" : "!h-10 !px-3 !text-sm")}>
        <Icon name="scan" className={single ? "size-5" : "size-4"} />
        {!single ? <span className="hidden sm:inline">{t.open}</span> : null}
      </button>
      {open ? createPortal(<ScannerDialog lang={lang} audio={audio} onCode={onCode} onClose={hide} single={single} />, document.body) : null}
    </>
  );
}

function ScannerDialog({ lang, audio, onCode, onClose, single }: { lang: Lang; audio: AudioContext | null; onCode: (code: string) => Promise<boolean>; onClose: () => void; single: boolean }) {
  const t = text[lang];
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const onCodeRef = useRef(onCode);
  const onCloseRef = useRef(onClose);
  const keepRef = useRef(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [support] = useState(() => cameraSupport({ isSecureContext: window.isSecureContext, getUserMedia: navigator.mediaDevices?.getUserMedia }));
  const [problem, setProblem] = useState<CameraProblem | null>(null);
  const [ready, setReady] = useState(false);
  const [torch, setTorch] = useState<{ supported: boolean; on: boolean }>({ supported: false, on: false });
  const [last, setLast] = useState<{ code: string; used: boolean } | null>(null);
  const [flash, setFlash] = useState(false);
  const [typed, setTyped] = useState("");
  // Off: the window closes after a scan so the cart or list behind it is visible. On: it stays for the next scan.
  const [keep, setKeep] = useState(false);

  useEffect(() => {
    onCodeRef.current = onCode;
    onCloseRef.current = onClose;
    keepRef.current = keep && !single;
  });

  // Esc closes, and the page behind doesn't scroll while the window is open.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  useEffect(() => {
    if (support !== "ok") return;
    let stopped = false;
    // Set once the window is about to close, so no further code is read meanwhile.
    let finished = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const gate = createScanGate(DEBOUNCE_MS);

    async function handle(code: string) {
      let used = false;
      try {
        used = await onCodeRef.current(code);
      } catch {
        used = false;
      }
      if (stopped) return;
      beep(audio, used);
      navigator.vibrate?.(used ? 60 : [40, 60, 40]);
      setLast({ code, used });
      setFlash(true);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlash(false), DEBOUNCE_MS);
      if (used && !keepRef.current) {
        finished = true;
        closeTimer.current = setTimeout(() => onCloseRef.current(), CLOSE_MS);
      }
    }

    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        });
      } catch (error) {
        if (!stopped) setProblem(cameraProblem(error));
        return;
      }
      const video = videoRef.current;
      if (stopped || !video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        // Autoplay is allowed for a muted inline video; if it isn't, frames simply don't come.
      }
      const track = stream.getVideoTracks()[0];
      trackRef.current = track ?? null;
      const capabilities = (track?.getCapabilities?.() ?? {}) as { torch?: boolean };
      if (stopped) return;
      setTorch({ supported: capabilities.torch === true, on: false });
      setReady(true);

      let decoder;
      try {
        decoder = await createFrameDecoder();
      } catch {
        if (!stopped) setProblem("error");
        return;
      }
      const tick = async () => {
        if (stopped || finished) return;
        try {
          const code = await decoder.detect(video);
          if (code && gate.accept(code, Date.now())) await handle(code);
        } catch {
          // A frame that can't be read is skipped.
        }
        if (!stopped && !finished) timer = setTimeout(tick, FRAME_MS);
      };
      void tick();
    }
    void start();

    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      if (flashTimer.current) clearTimeout(flashTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      stream?.getTracks().forEach((track) => track.stop());
      trackRef.current = null;
    };
  }, [support, audio]);

  async function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = !torch.on;
    try {
      await track.applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] });
      setTorch({ supported: true, on: next });
    } catch {
      setTorch({ supported: false, on: false });
    }
  }

  async function submitTyped(event: React.FormEvent) {
    event.preventDefault();
    // The window is rendered outside the page but React still passes events up to the form that opened it.
    event.stopPropagation();
    const code = typed.trim();
    if (!code) return;
    // The typed code is looked up like a scanned one; the window closes so the result is on the screen.
    onClose();
    await onCodeRef.current(code);
  }

  const shownProblem: CameraProblem | null = support !== "ok" ? support : problem;

  return (
    <div role="dialog" aria-modal="true" aria-label={t.title} data-testid="scanner-dialog" className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4">
      <div className="flex max-h-full w-full max-w-lg flex-col overflow-y-auto rounded-t-2xl bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-bold">{t.title}</h2>
          <button type="button" onClick={onClose} autoFocus className={buttonClasses("ghost", "!h-9 !px-3 !text-sm")}>{t.close}</button>
        </div>

        {shownProblem ? (
          <p role="alert" data-testid="scanner-problem" data-problem={shownProblem} className="m-4 rounded-xl bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-900">
            {t.problems[shownProblem]}
          </p>
        ) : (
          <>
            <div className="relative aspect-[4/3] overflow-hidden bg-black">
              <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className={`relative h-2/5 w-4/5 rounded-xl border-2 shadow-[0_0_0_9999px_rgba(0,0,0,0.45)] transition-colors ${flash ? (last?.used ? "border-emerald-400 bg-emerald-400/25" : "border-amber-400 bg-amber-400/25") : "border-white/90"}`}
                  data-testid="scanner-guide"
                >
                  <span className="absolute inset-x-2 top-1/2 h-0.5 -translate-y-1/2 animate-pulse rounded bg-red-500/80" />
                </div>
              </div>
              {!ready ? <p className="absolute inset-x-0 bottom-3 text-center text-sm font-semibold text-white">{t.starting}</p> : null}
            </div>
            <div className="space-y-2 px-4 pt-3">
              <p className="text-xs text-slate-600">{t.aim}</p>
              {single ? null : (
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-700">
                  <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} className="size-4" />
                  {t.keep}
                </label>
              )}
              {torch.supported ? (
                <button type="button" onClick={toggleTorch} aria-pressed={torch.on} className={buttonClasses(torch.on ? "primary" : "ghost", "!h-9 !px-3 !text-sm")}>
                  {torch.on ? t.torchOff : t.torchOn}
                </button>
              ) : null}
            </div>
          </>
        )}

        <p role="status" data-testid="scanner-status" className={`mx-4 mt-3 min-h-5 text-sm font-semibold ${last?.used ? "text-emerald-700" : "text-amber-800"}`}>
          {last ? (last.used ? t.used(last.code) : t.notUsed(last.code)) : ""}
        </p>

        <form onSubmit={submitTyped} className="space-y-1 p-4">
          <label htmlFor="scanner-manual" className="block text-xs font-semibold text-slate-600">{t.manual}</label>
          <div className="flex gap-2">
            <input
              id="scanner-manual"
              type="text"
              value={typed}
              maxLength={100}
              autoComplete="off"
              placeholder={t.manualPlaceholder}
              onChange={(event) => setTyped(event.target.value)}
              className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-white px-3 outline-none focus:border-accent focus:ring-4 focus:ring-accent/15"
            />
            <button type="submit" disabled={typed.trim() === ""} className={buttonClasses("search", "!h-10 !px-4 !text-sm")}>{t.manualSubmit}</button>
          </div>
        </form>
      </div>
    </div>
  );
}
