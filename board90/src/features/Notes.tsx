import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { chapterById, chaptersOf, notes, questions, subjectById, subjects } from '../data/content';
import { useApp } from '../app/store';
import { useMastery } from '../app/hooks';
import { logSession } from '../data/actions';
import { Markdown } from '../components/Markdown';
import { Empty, MasteryBar, PageHeader, SectionHead, Seg, pct } from '../components/ui';
import { ai, printPage } from '../lib/platform';

export function NotesIndex() {
  const { settings } = useApp();
  const mastery = useMastery();
  const avail = subjects.filter((s) => settings.subjects.includes(s.id));
  const [sid, setSid] = useState(avail[0]?.id ?? 'maths');
  const subj = subjectById.get(sid)!;
  const chs = chaptersOf(sid);
  const units = [...new Set(chs.map((c) => c.unit))];
  return (
    <div className="page">
      <PageHeader index="02" title="Notes" meta={<>{chs.filter((c) => notes.has(c.id)).length} of {chs.length} chapters ready<br /><Link to={`/notes/${sid}/last-night`}>Last-night mode</Link></>} />
      <div className="row between no-print" style={{ marginBottom: 32 }}>
        <Seg options={avail.map((s) => ({ id: s.id, label: s.name.replace(' & Literature', '').replace('Mathematics Standard', 'Maths') }))} value={sid} onChange={setSid} />
        <span className="small muted">{subj.code} · {subj.units.reduce((a, u) => a + u.marks, 0)} marks theory</span>
      </div>
      {units.map((u, ui) => {
        const unit = subj.units.find((x) => x.name === u);
        return (
          <div key={u} className="section" style={{ marginTop: ui ? 48 : 0 }}>
            <SectionHead index={String(ui + 1).padStart(2, '0')} title={u} right={<span className="num">{unit?.marks} marks</span>} />
            <ul className="list">
              {chs.filter((c) => c.unit === u).map((c) => {
                const n = questions.filter((q) => q.chapterId === c.id).length;
                return (
                  <li key={c.id}>
                    <Link className="toc-row" to={`/notes/${sid}/${c.id}`}>
                      <span className="n">{String(c.number).padStart(2, '0')}</span>
                      <span><span className="t" style={{ fontWeight: 600 }}>{c.title}</span><span className="xs muted" style={{ display: 'block' }}>{n} past questions{notes.has(c.id) ? '' : ' · notes pending'}</span></span>
                      <span className="num small right">{pct(mastery.get(c.id))}</span>
                      <span className="bar"><MasteryBar score={mastery.get(c.id)} /></span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

export function ChapterNote() {
  const { subjectId = '', chapterId = '' } = useParams();
  const ch = chapterById.get(chapterId);
  const note = notes.get(chapterId);
  const mastery = useMastery();
  const opened = useRef(Date.now());
  const [askOpen, setAskOpen] = useState(false);

  // log reading time automatically (>= 2 min) when leaving the page
  useEffect(() => {
    opened.current = Date.now();
    return () => {
      const min = Math.round((Date.now() - opened.current) / 60000);
      if (min >= 2 && ch) void logSession({ subjectId: ch.subjectId, chapterId: ch.id, minutes: Math.min(min, 120), activity: `Notes: ${ch.title}` });
    };
  }, [chapterId, ch]);

  if (!ch) return <div className="page"><Empty>Chapter not found.</Empty></div>;
  const pyqs = questions.filter((q) => q.chapterId === ch.id);
  const years = [...new Set(pyqs.map((q) => q.source.year).filter(Boolean))].sort().reverse();
  return (
    <div className="page">
      <PageHeader index="02" kicker={`Notes · ${subjectById.get(subjectId)?.name}`} title={ch.title}
        meta={<>{ch.unit} · {+ch.weightage.toFixed(1)} marks<br />Mastery {pct(mastery.get(ch.id))} · asked in {years.length} papers</>} />
      {ch.note && <div className="callout" style={{ marginBottom: 32 }}>{ch.note}</div>}
      <div className="row no-print" style={{ marginBottom: 40 }}>
        <Link className="btn" to={`/tests?chapter=${ch.id}`}>Take chapter test</Link>
        <Link className="btn secondary" to={`/bank?chapter=${ch.id}`}>{pyqs.length} past questions</Link>
        <Link className="btn secondary" to={`/doubts?chapter=${ch.id}`}>Ask a doubt</Link>
        <button className="btn link" onClick={() => setAskOpen((v) => !v)}>Quick question</button>
        <button className="btn link" onClick={() => printPage(`${ch.title}.pdf`)}>Print</button>
      </div>
      {askOpen && <AskTutor context={`${ch.title} (${subjectById.get(subjectId)?.name})\n${note?.sections.find((s) => s.kind === 'concept')?.body.slice(0, 3000) ?? ''}`} />}
      {!note ? <Empty>No notes yet for this chapter. Run <code>npm run notes</code> to generate them from the past papers.</Empty> : (
        <div className="note-layout">
          <nav className="note-index no-print" aria-label="Sections">
            <div className="label">In this chapter</div>
            {note.sections.map((s, i) => <a key={i} href={`#/notes/${subjectId}/${chapterId}`} onClick={(e) => { e.preventDefault(); document.getElementById(`sec-${i}`)?.scrollIntoView({ behavior: 'smooth' }); }}>{String(i + 1).padStart(2, '0')} {s.title}</a>)}
          </nav>
          <article>
            {note.sections.map((s, i) => (
              <section key={i} id={`sec-${i}`} className="section" style={{ marginTop: i ? 56 : 0 }}>
                <SectionHead index={String(i + 1).padStart(2, '0')} title={s.title} />
                <Markdown className={s.kind === 'formula' || s.kind === 'pyq_hotlist' ? 'small-md' : 'note-body'} text={s.body} />
              </section>
            ))}
          </article>
        </div>
      )}
    </div>
  );
}

export function AskTutor({ context }: { context: string }) {
  const [q, setQ] = useState('');
  const [a, setA] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="callout no-print" style={{ marginBottom: 40 }}>
      <div className="label" style={{ marginBottom: 8 }}>Ask the tutor (AI)</div>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Why is the angle in a semicircle 90°?"
          onKeyDown={(e) => e.key === 'Enter' && q.trim() && document.getElementById('ask-btn')?.click()} />
        <button id="ask-btn" className="btn" disabled={busy || !q.trim()} onClick={async () => {
          setBusy(true); setErr(null);
          try { setA((await ai<{ text: string }>('tutor', { context, question: q })).text); } catch (e) { setErr((e as Error).message); }
          setBusy(false);
        }}>{busy ? 'Thinking…' : 'Ask'}</button>
      </div>
      {err && <p className="small accent" style={{ marginTop: 8 }}>{err}</p>}
      {a && <div style={{ marginTop: 16 }}><Markdown text={a} /></div>}
    </div>
  );
}

export function LastNight() {
  const { subjectId = '' } = useParams();
  const subj = subjectById.get(subjectId);
  const chs = chaptersOf(subjectId);
  return (
    <div className="page last-night">
      <PageHeader index="02" kicker="Last-night revision" title={subj?.name ?? ''} meta={<><button className="btn link no-print" onClick={() => printPage(`${subj?.name}-last-night.pdf`)}>Print</button></>} />
      <div style={{ maxWidth: 'var(--measure)' }}>
        {chs.map((c, i) => {
          const s = notes.get(c.id)?.sections.find((x) => x.kind === 'last_night');
          return (
            <section key={c.id} className="section" style={{ marginTop: i ? 56 : 0 }}>
              <SectionHead index={String(i + 1).padStart(2, '0')} title={c.title} right={`${+c.weightage.toFixed(1)} marks`} />
              {s ? <Markdown text={s.body} /> : <p className="muted">Notes pending.</p>}
            </section>
          );
        })}
      </div>
    </div>
  );
}
