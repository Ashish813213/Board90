import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportBackup, importBackup, todayISO } from '../data/db';
import { subjectById } from '../data/content';
import { saveSettings } from '../data/actions';
import { useApp } from '../app/store';
import { useProjections } from '../app/hooks';
import { Empty, PageHeader, SectionHead, Stat, fmtMin, pct } from '../components/ui';
import { openFile, saveFile, sha256 } from '../lib/platform';
import type { Attempt, StudySession } from '../data/types';
import { DAY } from '../engine/mastery';

export function Parent() {
  const { settings, parentUnlocked, setParentUnlocked, toast } = useApp();
  const [pin, setPin] = useState('');
  const [err, setErr] = useState('');

  if (!parentUnlocked) {
    const creating = !settings.parentPin;
    return (
      <div className="page">
        <PageHeader index="09" title="Parent" meta="PIN protected" />
        <div style={{ maxWidth: 360 }} className="stack">
          <p className="ink2">{creating ? 'Create a 4–6 digit PIN so only a parent can mark answers and change the plan.' : 'Enter the parent PIN.'}</p>
          <input className="input" type="password" inputMode="numeric" autoComplete="off" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} aria-label="PIN"
            onKeyDown={(e) => e.key === 'Enter' && document.getElementById('pin-go')?.click()} />
          {err && <p className="small accent">{err}</p>}
          <div><button id="pin-go" className="btn" disabled={pin.length < 4} onClick={async () => {
            const h = await sha256(`board90:${pin}`);
            if (creating) { await saveSettings({ parentPin: h }); setParentUnlocked(true); toast('Parent PIN set'); }
            else if (h === settings.parentPin) setParentUnlocked(true);
            else setErr('Wrong PIN');
            setPin('');
          }}>{creating ? 'Set PIN' : 'Unlock'}</button></div>
        </div>
      </div>
    );
  }
  return <ParentHome />;
}

function ParentHome() {
  const { settings, setParentUnlocked, toast } = useApp();
  const pending = useLiveQuery(() => db.attempts.where('status').equals('awaiting_marking').toArray(), [], [] as Attempt[]);
  const sessions = useLiveQuery(() => db.sessions.where('start').above(Date.now() - 7 * DAY).toArray(), [], [] as StudySession[]);
  const recent = useLiveQuery(() => db.attempts.where('status').equals('marked').reverse().sortBy('submittedAt'), [], [] as Attempt[]);
  const { list, overall } = useProjections();
  const [dm, setDm] = useState(settings.dailyMinutes);
  const week = sessions.reduce((a, s) => a + s.minutes, 0);

  return (
    <div className="page">
      <PageHeader index="09" title="Parent" meta={<><button className="btn link" onClick={() => setParentUnlocked(false)}>Lock</button></>} />
      <div className="grid">
        <div className="c-3"><Stat label="Projected" value={`${Math.round(overall.mid)}%`} delta={`target ${settings.targetPercent}%`} /></div>
        <div className="c-3"><Stat label="Studied, last 7 days" value={fmtMin(week)} delta={`${fmtMin(week / 7)} per day`} /></div>
        <div className="c-3"><Stat label="Awaiting your marking" value={pending.length} /></div>
        <div className="c-3"><Stat label="Weakest subject" value={list.length ? (subjectById.get([...list].sort((a, b) => a.mid - b.mid)[0].subjectId)?.name.split(' ')[0] ?? '—') : '—'} /></div>
      </div>
      <div className="grid section">
        <div className="c-7">
          <SectionHead index="A" title="Mark written answers" />
          {pending.length ? <ul className="list">{pending.map((a) => (
            <li key={a.id} className="row between"><span><strong>{a.title}</strong><span className="xs muted" style={{ display: 'block' }}>submitted {new Date(a.submittedAt ?? a.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
              <Link className="btn small secondary" to={`/mark/${a.id}?by=parent`}>Mark by hand</Link></li>
          ))}</ul> : <Empty>Nothing to mark.</Empty>}
          <div className="section" style={{ marginTop: 48 }}>
            <SectionHead index="B" title="Recent results" right={<Link to="/growth">Weekly report</Link>} />
            {recent.length ? <ul className="list">{recent.slice(0, 8).map((a) => (
              <li key={a.id} className="row between"><Link to={`/result/${a.id}`}>{a.title}</Link><span className="num">{a.score}/{a.maxScore} · <strong>{pct((a.score ?? 0) / (a.maxScore || 1))}</strong></span></li>
            ))}</ul> : <Empty>No results yet.</Empty>}
          </div>
        </div>
        <div className="c-5">
          <SectionHead index="C" title="Daily study time" />
          <div className="grid" style={{ gap: 12 }}>
            <div className="c-6 field"><span className="label">School days (min)</span><input className="input" type="number" min={30} max={600} step={15} value={dm.weekday} onChange={(e) => setDm({ ...dm, weekday: Number(e.target.value) })} /></div>
            <div className="c-6 field"><span className="label">Weekends (min)</span><input className="input" type="number" min={30} max={720} step={15} value={dm.weekend} onChange={(e) => setDm({ ...dm, weekend: Number(e.target.value) })} /></div>
          </div>
          <div style={{ marginTop: 12 }}><button className="btn small" onClick={async () => { await saveSettings({ dailyMinutes: dm }); toast('Saved. Re-plan from the Study plan screen to apply.'); }}>Save hours</button></div>
          <p className="xs muted" style={{ marginTop: 8 }}>Exam dates, subjects and theme are in <Link to="/settings">Settings</Link>.</p>
          <div className="section" style={{ marginTop: 48 }}>
            <SectionHead index="D" title="Backup" />
            <div className="row">
              <button className="btn small" onClick={async () => { await saveFile(`board90-backup-${todayISO()}.json`, await exportBackup()); toast('Backup saved'); }}>Export backup</button>
              <button className="btn small secondary" onClick={async () => {
                const t = await openFile(); if (!t) return;
                if (!confirm('Restoring replaces all current progress on this device. Continue?')) return;
                try { await importBackup(t); toast('Backup restored'); } catch (e) { toast((e as Error).message); }
              }}>Restore backup</button>
            </div>
            <p className="xs muted" style={{ marginTop: 8 }}>Progress is stored on this device only. Export weekly to keep a copy, or to move between the desktop app and the browser.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
