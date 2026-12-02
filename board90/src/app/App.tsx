import { useEffect, useMemo, useState } from 'react';
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AppProvider, useApp } from './store';
import { chapters, subjects } from '../data/content';
import { exportBackup, importBackup } from '../data/db';
import { openFile, printPage, saveFile } from '../lib/platform';
import { Today } from '../features/Today';
import { NotesIndex, ChapterNote, LastNight } from '../features/Notes';
import { Bank } from '../features/Bank';
import { Tests } from '../features/Tests';
import { Exam } from '../features/Exam';
import { Marking } from '../features/Marking';
import { Result } from '../features/Result';
import { PrintPaper } from '../features/PrintPaper';
import { Predicted } from '../features/Predicted';
import { Analysis } from '../features/Analysis';
import { Growth } from '../features/Growth';
import { Plan } from '../features/Plan';
import { Parent } from '../features/Parent';
import { SettingsPage } from '../features/Settings';
import { StudyTimer } from '../features/StudyTimer';
import { Doubts } from '../features/Doubts';

export const NAV = [
  { to: '/', idx: '01', label: 'Today' },
  { to: '/notes', idx: '02', label: 'Notes' },
  { to: '/bank', idx: '03', label: 'Question bank' },
  { to: '/tests', idx: '04', label: 'Tests' },
  { to: '/predicted', idx: '05', label: 'Predicted papers' },
  { to: '/analysis', idx: '06', label: 'Paper analysis' },
  { to: '/growth', idx: '07', label: 'Growth & reports' },
  { to: '/plan', idx: '08', label: 'Study plan' },
  { to: '/parent', idx: '09', label: 'Parent' },
  { to: '/settings', idx: '10', label: 'Settings' },
  { to: '/doubts', idx: '11', label: 'Ask a doubt' },
];

function Shell() {
  const [open, setOpen] = useState(false);
  const [palette, setPalette] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();
  const { toast } = useApp();
  const exam = loc.pathname.startsWith('/exam/') || loc.pathname.startsWith('/print/');
  useEffect(() => setOpen(false), [loc.pathname]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((p) => !p); }
    };
    window.addEventListener('keydown', h);
    window.board90?.onMenu(async (ch) => {
      if (ch === 'print') printPage();
      if (ch === 'backup') { await saveFile(`board90-backup-${new Date().toISOString().slice(0, 10)}.json`, await exportBackup()); toast('Backup saved'); }
      if (ch === 'restore') { const t = await openFile(); if (t) { await importBackup(t); toast('Backup restored'); } }
    });
    return () => window.removeEventListener('keydown', h);
  }, [toast]);

  return (
    <div className="shell" style={exam ? { gridTemplateColumns: '1fr' } : undefined}>
      {!exam && (
        <>
          <div className="topbar no-print">
            <a className="brand" href="#/">Board<span>90</span></a>
            <button className="btn secondary small" onClick={() => setOpen(true)} aria-expanded={open}>Menu</button>
          </div>
          {open && <div className="scrim" onClick={() => setOpen(false)} />}
          <aside className={`rail no-print ${open ? 'open' : ''}`} aria-label="Main navigation">
            <a className="brand" href="#/">Board<span>90</span></a>
            <nav className="nav">
              {NAV.map((n) => (
                <NavLink key={n.to} to={n.to} end={n.to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
                  <span className="idx">{n.idx}</span><span>{n.label}</span>
                </NavLink>
              ))}
            </nav>
            <StudyTimer />
            <div className="rail-foot">
              <button className="btn link xs" onClick={() => setPalette(true)} style={{ alignSelf: 'flex-start' }}>Search <span className="kbd">Ctrl K</span></button>
              <span>CBSE Class X · 2027</span>
            </div>
          </aside>
        </>
      )}
      <main className="main" id="main">
        <Routes>
          <Route path="/" element={<Today />} />
          <Route path="/notes" element={<NotesIndex />} />
          <Route path="/notes/:subjectId/last-night" element={<LastNight />} />
          <Route path="/notes/:subjectId/:chapterId" element={<ChapterNote />} />
          <Route path="/bank" element={<Bank />} />
          <Route path="/tests" element={<Tests />} />
          <Route path="/exam/:attemptId" element={<Exam />} />
          <Route path="/mark/:attemptId" element={<Marking />} />
          <Route path="/result/:attemptId" element={<Result />} />
          <Route path="/print/:paperId" element={<PrintPaper />} />
          <Route path="/predicted" element={<Predicted />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/growth" element={<Growth />} />
          <Route path="/plan" element={<Plan />} />
          <Route path="/parent" element={<Parent />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/doubts" element={<Doubts />} />
          <Route path="*" element={<Today />} />
        </Routes>
      </main>
      {!exam && !loc.pathname.startsWith('/doubts') && !loc.pathname.startsWith('/mark/') && (
        <NavLink to="/doubts" className="fab no-print" aria-label="Ask a doubt">Ask a doubt</NavLink>
      )}
      {palette && <Palette onClose={() => setPalette(false)} go={(to) => { setPalette(false); nav(to); }} />}
    </div>
  );
}

function Palette({ onClose, go }: { onClose: () => void; go: (to: string) => void }) {
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const items = useMemo(() => {
    const base = [
      ...NAV.map((n) => ({ label: `${n.idx} ${n.label}`, to: n.to, kind: 'Go to' })),
      ...chapters.filter((c) => c.weightage > 0).map((c) => ({ label: c.title, to: `/notes/${c.subjectId}/${c.id}`, kind: subjects.find((s) => s.id === c.subjectId)?.name ?? '' })),
    ];
    const s = q.toLowerCase().trim();
    return (s ? base.filter((i) => i.label.toLowerCase().includes(s)) : base).slice(0, 12);
  }, [q]);
  return (
    <>
      <div className="sheet-scrim" onClick={onClose} />
      <div role="dialog" aria-label="Search" className="fade" style={{ position: 'fixed', top: '12vh', left: '50%', transform: 'translateX(-50%)', width: 'min(640px, calc(100vw - 32px))', background: 'var(--paper)', border: '1px solid var(--rule-strong)', zIndex: 52, padding: 16 }}>
        <input autoFocus className="input" placeholder="Jump to a screen or chapter…" value={q}
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
            if (e.key === 'Enter' && items[sel]) go(items[sel].to);
          }} />
        <ul className="list" style={{ marginTop: 12 }}>
          {items.map((i, k) => (
            <li key={i.to + i.label} style={{ padding: '8px 0', background: k === sel ? 'var(--surface)' : undefined }}>
              <button className="btn link" style={{ textDecoration: 'none', width: '100%', justifyContent: 'space-between' }} onClick={() => go(i.to)}>
                <span>{i.label}</span><span className="xs muted">{i.kind}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <HashRouter><Shell /></HashRouter>
    </AppProvider>
  );
}
