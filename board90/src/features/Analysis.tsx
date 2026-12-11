import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { chapterById, chaptersOf, questionById, questionsOf, subjectById, subjects } from '../data/content';
import { attemptBreakdown, mostRepeated, overdue, trendMatrix } from '../engine/analysis';
import { MISTAKE_TAGS, TYPE_LABEL, type QType, type Response } from '../data/types';
import { useApp } from '../app/store';
import { HBars, heatStyle } from '../components/charts';
import { Markdown } from '../components/Markdown';
import { QuestionCard } from '../components/QuestionView';
import { Empty, PageHeader, SectionHead, Seg, Sheet } from '../components/ui';
import { ReviewPanel } from './Result';

const tagLabel = (t: string) => MISTAKE_TAGS.find((m) => m.id === t)?.label ?? 'Untagged';

export function Analysis() {
  const { settings } = useApp();
  const [params] = useSearchParams();
  const [tab, setTab] = useState<'trends' | 'mine'>(params.get('tab') === 'mine' ? 'mine' : 'trends');
  const avail = subjects.filter((s) => settings.subjects.includes(s.id));
  const [sid, setSid] = useState(avail[0]?.id ?? 'maths');
  return (
    <div className="page">
      <PageHeader index="06" title="Paper analysis" meta={<>Trends across past board papers<br />and your own attempts</>} />
      <div className="row between no-print" style={{ marginBottom: 32 }}>
        <Seg options={[{ id: 'trends', label: 'Board trends' }, { id: 'mine', label: 'My attempts' }]} value={tab} onChange={setTab} />
        <Seg options={avail.map((s) => ({ id: s.id, label: s.name.replace(' & Literature', '').replace('Mathematics Standard', 'Maths') }))} value={sid} onChange={setSid} />
      </div>
      {tab === 'trends' ? <Trends sid={sid} /> : <Mine sid={sid} />}
    </div>
  );
}

function Trends({ sid }: { sid: string }) {
  const [range, setRange] = useState<'recent' | 'all'>('recent');
  const [open, setOpen] = useState<string | null>(null);
  // Board-trend analysis uses real board papers only (official sample papers have no exam year).
  const pool = useMemo(() => questionsOf(sid).filter((q) => q.inSyllabus && q.source.kind !== 'sqp' && (range === 'all' || (q.source.year ?? 0) >= 2018)), [sid, range]);
  const chs = chaptersOf(sid);
  const m = useMemo(() => trendMatrix(pool, chs), [pool, chs]);
  const od = overdue(m).slice(0, 8);
  const rep = mostRepeated(pool, 12);
  const max = Math.max(1, ...m.rows.flatMap((r) => r.byYear));
  const subj = subjectById.get(sid)!;
  const unitActual = subj.units.map((u) => {
    const rows = m.rows.filter((r) => r.chapter.unit === u.name);
    return { label: u.name, value: Math.round(rows.reduce((a, r) => a + r.avg, 0) * 10) / 10, sub: `blueprint ${u.marks}` };
  });
  const typeMix = useMemo(() => {
    const c = new Map<string, number>();
    for (const q of pool) c.set(q.type, (c.get(q.type) ?? 0) + q.marks);
    const years = new Set(pool.map((q) => q.source.year)).size || 1;
    return [...c.entries()].map(([t, v]) => ({ label: TYPE_LABEL[t as QType] ?? t, value: Math.round((v / years) * 10) / 10 })).sort((a, b) => b.value - a.value);
  }, [pool]);
  const competency = pool.length ? pool.filter((q) => q.competency).reduce((a, q) => a + q.marks, 0) / pool.reduce((a, q) => a + q.marks, 0) : 0;

  return (
    <>
      <div className="section">
        <SectionHead index="A" title="Marks per chapter per year" right={<Seg options={[{ id: 'recent', label: 'Since 2018' }, { id: 'all', label: 'All years' }]} value={range} onChange={setRange} />} />
        <div className="scroll-x">
          <table className="data">
            <thead><tr><th>Chapter</th>{m.years.map((y) => <th key={y} className="n">{y}</th>)}<th className="n">Avg</th></tr></thead>
            <tbody>
              {m.rows.map((r) => (
                <tr key={r.chapter.id}>
                  <td className="small" style={{ minWidth: 200 }}>{r.chapter.title}</td>
                  {r.byYear.map((v, i) => <td key={i} className="heat" style={heatStyle(v, max)}>{v || ''}</td>)}
                  <td className="n" style={{ fontWeight: 600 }}>{r.avg.toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="xs muted" style={{ marginTop: 8 }}>Darker = more marks. 2022 was a split term exam (40 marks); papers up to 2017 were 90 marks, so compare shares, not absolutes.</p>
      </div>
      <div className="grid section">
        <div className="c-4">
          <SectionHead index="B" title="Average marks by unit" />
          <HBars data={unitActual} />
        </div>
        <div className="c-4">
          <SectionHead index="C" title="Overdue: likely to return" />
          {od.length ? <ul className="list">{od.map((r) => (
            <li key={r.chapter.id} className="row between"><span>{r.chapter.title}<span className="xs muted" style={{ display: 'block' }}>avg {r.avg.toFixed(1)} marks · last asked {r.last}</span></span><span className="tag accent">{r.gap} yr gap</span></li>
          ))}</ul> : <Empty>Every chapter appeared in the latest paper.</Empty>}
        </div>
        <div className="c-4">
          <SectionHead index="D" title="Marks per paper by question type" />
          <HBars data={typeMix} />
          <p className="small" style={{ marginTop: 16 }}><strong>{Math.round(competency * 100)}%</strong> <span className="muted">of marks were competency / application based.</span></p>
        </div>
      </div>
      <div className="section">
        <SectionHead index="E" title="Most repeated questions" />
        {rep.length ? <ul className="list">{rep.map((q) => (
          <li key={q.id} className="row between" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 260 }}><Markdown inline text={q.stem.split('\n')[0].slice(0, 220)} /><div className="xs muted">{chapterById.get(q.chapterId ?? '')?.title} · {q.marks} marks</div></div>
            <span className="row"><span className="tag accent">{q.repeatCount} years</span><button className="btn small secondary" onClick={() => setOpen(q.id)}>View</button></span>
          </li>
        ))}</ul> : <Empty>No exact repeats detected.</Empty>}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Question">{open && <QuestionCard q={questionById.get(open)!} showSolution />}</Sheet>
    </>
  );
}

function Mine({ sid }: { sid: string }) {
  const responses = useLiveQuery(() => db.responses.where('subjectId').equals(sid).filter((r) => r.marksAwarded != null).toArray(), [sid], [] as Response[]);
  const [open, setOpen] = useState<Response | null>(null);
  const b = useMemo(() => attemptBreakdown(responses, questionById, chapterById), [responses]);
  if (!responses.length) return <Empty>No marked answers in this subject yet. Take a test to build your personal analysis.</Empty>;
  const max = responses.reduce((a, r) => a + r.marks, 0), got = responses.reduce((a, r) => a + (r.marksAwarded ?? 0), 0);
  return (
    <>
      <p className="ink2" style={{ fontSize: 20, lineHeight: '30px', maxWidth: '60ch' }}>
        Across {responses.length} answered questions you scored <strong>{Math.round((got / max) * 100)}%</strong>.
        {b.recoverableMarks > 0 && <> <strong className="accent">{b.recoverableMarks}</strong> lost marks were avoidable (silly errors, missing steps, presentation, misreading).</>}
      </p>
      <div className="grid section">
        <div className="c-4"><SectionHead index="A" title="Lost marks by reason" />{b.byTag.length ? <HBars data={b.byTag.map((t) => ({ label: tagLabel(t.tag), value: Math.round(t.lost * 10) / 10 }))} accentFirst /> : <Empty>None.</Empty>}</div>
        <div className="c-4"><SectionHead index="B" title="Accuracy by question type" /><HBars data={b.byType.map((t) => ({ label: TYPE_LABEL[t.key as QType] ?? t.key, value: Math.round((t.got / t.max) * 100), sub: `${t.got}/${t.max}` }))} max={100} format={(v) => `${v}%`} /></div>
        <div className="c-4"><SectionHead index="C" title="Most marks lost by chapter" /><HBars data={b.byChapter.filter((c) => c.lost > 0).slice(0, 8).map((c) => ({ label: c.label, value: c.lost, sub: `${Math.round((c.got / c.max) * 100)}%` }))} /></div>
      </div>
      <div className="section">
        <SectionHead index="D" title="Marks that were easy to recover" />
        {b.recoverable.length ? <ul className="list">{b.recoverable.slice(0, 20).map(({ r, q, lost }) => q && (
          <li key={r.id} className="row between" style={{ alignItems: 'flex-start' }}>
            <div style={{ flex: 1, minWidth: 260 }}><Markdown inline text={q.stem.split('\n')[0].slice(0, 180)} /><div className="row" style={{ gap: 6, marginTop: 4 }}>{r.mistakeTags.map((t) => <span key={t} className="tag">{tagLabel(t)}</span>)}</div></div>
            <span className="row"><span className="num accent">−{lost}</span><button className="btn small secondary" onClick={() => setOpen(r)}>Review</button></span>
          </li>
        ))}</ul> : <Empty>No avoidable losses tagged yet.</Empty>}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Review">{open && <ReviewPanel r={open} />}</Sheet>
    </>
  );
}
