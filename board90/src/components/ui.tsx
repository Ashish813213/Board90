import { useEffect, type ReactNode } from 'react';
import { masteryBand } from '../engine/mastery';

export function PageHeader({ index, title, meta, kicker }: { index: string; title: ReactNode; meta?: ReactNode; kicker?: string }) {
  return (
    <header className="page-header fade">
      <div>
        <div className="label">{index} — {kicker ?? (typeof title === 'string' ? title : '')}</div>
        <h1>{title}</h1>
      </div>
      {meta && <div className="meta">{meta}</div>}
    </header>
  );
}

export function SectionHead({ index, title, right }: { index?: string; title: string; right?: ReactNode }) {
  return (
    <div className="section-head">
      <div className="label">{index ? `${index} · ` : ''}{title}</div>
      {right && <div className="small">{right}</div>}
    </div>
  );
}

export function BigNumber({ value, label, suffix, bold, sub }: { value: ReactNode; label: string; suffix?: string; bold?: boolean; sub?: ReactNode }) {
  return (
    <div>
      <div className="label">{label}</div>
      <div className={`big ${bold ? 'bold' : ''}`}>{value}{suffix && <sup>{suffix}</sup>}</div>
      {sub && <div className="small muted" style={{ marginTop: 8 }}>{sub}</div>}
    </div>
  );
}

export function Stat({ label, value, delta }: { label: string; value: ReactNode; delta?: ReactNode }) {
  return (
    <div className="stat">
      <div className="label">{label}</div>
      <div className="v">{value}</div>
      {delta !== undefined && <div className="d">{delta}</div>}
    </div>
  );
}

export function MasteryBar({ score, target }: { score?: number; target?: number }) {
  const band = masteryBand(score);
  return (
    <div className={`mbar ${band}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={score === undefined ? undefined : Math.round(score * 100)} aria-label="Mastery">
      {score !== undefined && <i style={{ width: `${Math.round(score * 100)}%` }} />}
      {target !== undefined && <span className="target" style={{ left: `${target * 100}%` }} />}
    </div>
  );
}

export const pct = (x: number | undefined | null, digits = 0) => (x === undefined || x === null ? '—' : `${(x * 100).toFixed(digits)}%`);

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Chips<T extends string>({ options, value, onChange, multi }: {
  options: { id: T; label: string }[]; value: T | T[]; onChange: (v: any) => void; multi?: boolean;
}) {
  const on = (id: T) => (Array.isArray(value) ? value.includes(id) : value === id);
  return (
    <div className="chips">
      {options.map((o) => (
        <button key={o.id} type="button" className={`chip ${on(o.id) ? 'on' : ''}`} aria-pressed={on(o.id)}
          onClick={() => {
            if (multi && Array.isArray(value)) onChange(on(o.id) ? value.filter((v) => v !== o.id) : [...value, o.id]);
            else onChange(o.id);
          }}>{o.label}</button>
      ))}
    </div>
  );
}

export function Seg<T extends string>({ options, value, onChange }: { options: { id: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="seg" role="tablist">
      {options.map((o) => <button key={o.id} role="tab" aria-selected={value === o.id} className={value === o.id ? 'on' : ''} onClick={() => onChange(o.id)}>{o.label}</button>)}
    </div>
  );
}

export function Sheet({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: string }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <aside className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="row between" style={{ marginBottom: 24 }}>
          <div className="label">{title}</div>
          <button className="btn link" onClick={onClose}>Close <span className="kbd">Esc</span></button>
        </div>
        {children}
      </aside>
    </>
  );
}

export const fmtMin = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h ${String(Math.round(m % 60)).padStart(2, '0')}m` : `${Math.round(m)}m`);
export const fmtDate = (iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' }) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', opts);
