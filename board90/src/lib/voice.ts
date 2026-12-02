import { useCallback, useEffect, useRef, useState } from 'react';
import { ai } from './platform';

export const MAX_VOICE_SEC = 120;

/** Live mic recording needs a secure page (https, localhost, the Android/desktop app). Plain-http LAN falls back to the phone's recorder. */
export const canRecordLive = () =>
  typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

const blobToDataURL = (b: Blob) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('Could not read the recording'));
  r.readAsDataURL(b);
});

export async function transcribe(blob: Blob): Promise<string> {
  if (blob.size < 1200) throw new Error('That recording was empty. Hold the phone close and try again.');
  const audio = await blobToDataURL(blob);
  const { text } = await ai<{ text: string }>('transcribe', { audio });
  if (!text) throw new Error('Could not hear any words. Try again a little louder.');
  return text;
}

type State = 'idle' | 'recording' | 'transcribing';

/** Record -> stop -> transcribe. `onText` receives the words so the student can check them before sending. */
export function useVoice(onText: (text: string) => void) {
  const [state, setState] = useState<State>('idle');
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const timer = useRef<number | null>(null);
  const cb = useRef(onText);
  cb.current = onText;

  const cleanup = () => {
    if (timer.current) window.clearInterval(timer.current);
    timer.current = null;
    rec.current?.stream.getTracks().forEach((t) => t.stop());
    rec.current = null;
  };
  useEffect(() => () => { if (rec.current?.state === 'recording') rec.current.stop(); cleanup(); }, []);

  const handleBlob = useCallback(async (blob: Blob) => {
    setState('transcribing');
    try { cb.current(await transcribe(blob)); } catch (e) { setError((e as Error).message); }
    setState('idle');
  }, []);

  const start = useCallback(async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported(m));
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
      r.onstop = () => {
        const type = (r.mimeType || mime || 'audio/webm').split(';')[0];
        cleanup();
        handleBlob(new Blob(chunks, { type }));
      };
      rec.current = r;
      r.start(500);
      setSecs(0);
      setState('recording');
      const t0 = Date.now();
      timer.current = window.setInterval(() => {
        const s = Math.floor((Date.now() - t0) / 1000);
        setSecs(s);
        if (s >= MAX_VOICE_SEC && rec.current?.state === 'recording') rec.current.stop();
      }, 250);
    } catch (e) {
      cleanup();
      const name = (e as Error).name;
      setError(name === 'NotAllowedError' ? 'Microphone permission was blocked. Allow it for Board90 in the phone settings, then try again.'
        : name === 'NotFoundError' ? 'No microphone found on this device.' : `Could not start recording: ${(e as Error).message}`);
      setState('idle');
    }
  }, [handleBlob]);

  const stop = useCallback(() => { if (rec.current?.state === 'recording') rec.current.stop(); }, []);
  const cancel = useCallback(() => {
    if (rec.current) { rec.current.onstop = null; if (rec.current.state === 'recording') rec.current.stop(); }
    cleanup();
    setState('idle');
  }, []);
  /** Fallback: a recording file from the phone's recorder app. */
  const fromFile = useCallback(async (f: File | undefined) => {
    if (!f) return;
    setError(null);
    await handleBlob(f);
  }, [handleBlob]);

  return { state, secs, error, start, stop, cancel, fromFile, live: canRecordLive() };
}
