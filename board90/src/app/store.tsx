import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, defaultSettings, getSettings } from '../data/db';
import type { Settings } from '../data/types';
import { logSession } from '../data/actions';

interface Timer { running: boolean; subjectId: string; chapterId?: string; activity: string; startedAt: number }
interface Ctx {
  settings: Settings;
  toast: (msg: string) => void;
  timer: Timer | null;
  startTimer: (t: Omit<Timer, 'running' | 'startedAt'>) => void;
  stopTimer: () => Promise<number>;
  parentUnlocked: boolean;
  setParentUnlocked: (v: boolean) => void;
}

const AppCtx = createContext<Ctx | null>(null);
const TIMER_KEY = 'board90.timer';

export function AppProvider({ children }: { children: ReactNode }) {
  const stored = useLiveQuery(() => db.settings.get('settings'), []);
  const base = defaultSettings();
  const settings: Settings = { ...base, ...(stored ?? {}), examDates: { ...base.examDates, ...(stored?.examDates ?? {}) } };
  useEffect(() => { void getSettings(); }, []);
  const [msg, setMsg] = useState<string | null>(null);
  const [parentUnlocked, setParentUnlocked] = useState(false);
  const tRef = useRef<number>();
  const [timer, setTimer] = useState<Timer | null>(() => {
    try { const raw = localStorage.getItem(TIMER_KEY); return raw ? JSON.parse(raw) : null; } catch { return null; }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'system') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', settings.theme);
  }, [settings.theme]);

  const toast = useCallback((m: string) => {
    setMsg(m);
    window.clearTimeout(tRef.current);
    tRef.current = window.setTimeout(() => setMsg(null), 3500);
  }, []);

  const persist = (t: Timer | null) => {
    setTimer(t);
    try { t ? localStorage.setItem(TIMER_KEY, JSON.stringify(t)) : localStorage.removeItem(TIMER_KEY); } catch { /* storage unavailable */ }
  };
  const startTimer = (t: Omit<Timer, 'running' | 'startedAt'>) => persist({ ...t, running: true, startedAt: Date.now() });
  const stopTimer = async () => {
    if (!timer) return 0;
    const minutes = Math.min(300, Math.round((Date.now() - timer.startedAt) / 60000));
    if (minutes >= 1) await logSession({ subjectId: timer.subjectId, chapterId: timer.chapterId, minutes, activity: timer.activity, start: timer.startedAt });
    persist(null);
    return minutes;
  };

  return (
    <AppCtx.Provider value={{ settings, toast, timer, startTimer, stopTimer, parentUnlocked, setParentUnlocked }}>
      {children}
      {msg && <div className="toast" role="status">{msg}</div>}
    </AppCtx.Provider>
  );
}

export function useApp() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
}

export const useDB = db;
