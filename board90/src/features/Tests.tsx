import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { blueprints, chapterById, chapters, chaptersOf, fileKey, paperFiles, questions, subjectById, subjects } from '../data/content';
import { deleteAttempt, startAttempt } from '../data/actions';
import { useApp } from '../app/store';
import { useAttempts, useMastery } from '../app/hooks';
import { buildPracticeTest, generatePaper, pyqPaper } from '../engine/generator';
import { Empty, PageHeader, SectionHead, Seg, fmtMin, pct } from '../components/ui';
import type { Paper } from '../data/types';

export async function recentQuestionIds(days = 30) {
  const since = Date.now() - days * 86_400_000;
  const papers = await db.papers.where('createdAt').above(since).toArray();
  return new Set(papers.flatMap((p) => p.sections.flatMap((s) => s.questionIds)));
}

export function Tests() {
  const { settings, toast } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const mastery = useMastery();
  const attempts = useAttempts();
  const avail = subjects.filter((s) => settings.subjects.includes(s.id));
  const preChapter = params.get('chapter');
  const preMixed = params.get('mixed');
  const [mode, setMode] = useState<'chapter' | 'mixed' | 'mock' | 'pyq'>(preMixed ? 'mixed' : 'chapter');
  const [sid, setSid] = useState(preChapter ? chapterById.get(preChapter)?.subjectId ?? avail[0].id : preMixed ?? avail[0]?.id ?? 'maths');
  const [chapter, setChapter] = useState(preChapter ?? chaptersOf(sid)[0]?.id ?? '');
  const weakDefault = useMemo(() => chaptersOf(sid).filter((c) => (mastery.get(c.id) ?? 0.5) < 0.7).map((c) => c.id), [sid, mastery]);
  const [mixed, setMixed] = useState<string[] | null>(null);
  const mixedSel = mixed ?? weakDefault;
  const [marks, setMarks] = useState(25);
  const [busy, setBusy] = useState(false);

  const subj = subjectById.get(sid)!;
  const go = async (p: Paper) => { setBusy(true); const a = await startAttempt(p); nav(`/exam/${a.id}`); };

  const start = async () => {
    const exclude = await recentQuestionIds();
    if (mode === 'chapter') {
      const c = chapterById.get(chapter);
      if (!c) return;
      const p = buildPracticeTest({ subject: subj, chapterIds: [chapter], pool: questions, targetMarks: marks, durationMin: Math.round(marks * 2.25), mastery, exclude, kind: 'chapter', title: `Chapter test · ${c.title}` });
      if (!p.sections.length) return toast('No past questions for this chapter yet.');
      return go(p);
    }
    if (mode === 'mixed') {
      if (!mixedSel.length) return toast('Pick at least one chapter.');
      const p = buildPracticeTest({ subject: subj, chapterIds: mixedSel, pool: questions, targetMarks: marks, durationMin: Math.round(marks * 2.25), mastery, exclude, kind: 'mixed', title: `Mixed revision · ${subj.name}` });
      if (!p.sections.length) return toast('No questions found for these chapters.');
      return go(p);
    }
    if (mode === 'mock') {
      const bp = blueprints.get(subj.blueprintId)!;
      const r = generatePaper({ subject: subj, blueprint: bp, chapters, pool: questions, mastery, exclude, kind: 'mock' });
      if (r.missing.length) toast(`${r.missing.length} slots could not be filled from the bank; paper is ${r.totalMarks} marks.`);
      return go(r.paper);
    }
  };

  const pending = attempts.filter((a) => a.status !== 'marked').reverse();
  const done = attempts.filter((a) => a.status === 'marked').reverse();

  return (
    <div className="page">
      <PageHeader index="04" title="Tests" meta={<>{done.length} completed<br />{pending.length} in progress or awaiting marking</>} />
      <div className="grid">
        <div className="c-7">
          <SectionHead index="A" title="Build a test" />
          <div className="stack">
            <Seg options={[{ id: 'chapter', label: 'Chapter test' }, { id: 'mixed', label: 'Mixed revision' }, { id: 'mock', label: 'Full mock' }, { id: 'pyq', label: 'Past board paper' }]} value={mode} onChange={setMode} />
            <div className="field"><span className="label">Subject</span>
              <select className="input" value={sid} onChange={(e) => { setSid(e.target.value); setChapter(chaptersOf(e.target.value)[0]?.id ?? ''); setMixed(null); }}>
                {avail.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            {mode === 'chapter' && (
              <div className="field"><span className="label">Chapter</span>
                <select className="input" value={chapter} onChange={(e) => setChapter(e.target.value)}>
                  {chaptersOf(sid).map((c) => <option key={c.id} value={c.id}>{c.title} · {questions.filter((q) => q.chapterId === c.id && q.inSyllabus).length} q</option>)}
                </select>
              </div>
            )}
            {mode === 'mixed' && (
              <div className="field"><span className="label">Chapters (weak ones pre-selected)</span>
                <div className="chips">
                  {chaptersOf(sid).map((c) => <button key={c.id} className={`chip ${mixedSel.includes(c.id) ? 'on' : ''}`} onClick={() => setMixed(mixedSel.includes(c.id) ? mixedSel.filter((x) => x !== c.id) : [...mixedSel, c.id])}>{c.title}</button>)}
                </div>
              </div>
            )}
            {(mode === 'chapter' || mode === 'mixed') && (
              <div className="field"><span className="label">Length</span>
                <Seg options={[{ id: '15', label: '15 marks · 35 min' }, { id: '25', label: '25 marks · 55 min' }, { id: '40', label: '40 marks · 90 min' }]} value={String(marks)} onChange={(v) => setMarks(Number(v))} />
              </div>
            )}
            {mode === 'mock' && <p className="ink2">A blueprint-exact 80-mark, 3-hour paper ({blueprints.get(subj.blueprintId)?.sections.map((s) => s.label).join(' · ')}), drawn from past board questions you haven't seen in the last 30 days.</p>}
            {mode === 'pyq' ? (
              <ul className="list">
                {paperFiles.filter((f) => f.subjectId === sid).map((f) => {
                  const live = f.questions.filter((q) => q.inSyllabus);
                  const off = f.questions.length - live.length;
                  const m = live.reduce((a, q) => a + q.marks, 0);
                  const key = fileKey(f);
                  const took = attempts.filter((a) => a.paperId === `pyq-${sid}-${key}` && a.status === 'marked');
                  const note = f.kind === 'sqp' ? ' · official CBSE answers' : f.officialScheme ? ' · official marking scheme' : f.year <= 2017 ? ' · old pattern' : f.year === 2022 ? ' · term paper' : '';
                  return (
                    <li key={key} className="row between">
                      <span><strong>{f.kind === 'sqp' ? `Sample paper ${f.session}` : f.year}</strong> <span className="small muted">· {live.length} questions · {m} marks{note}{off ? ` · ${off} off-syllabus skipped` : ''}</span>
                        {took.length > 0 && <span className="xs muted" style={{ display: 'block' }}>Best {pct(Math.max(...took.map((a) => (a.score ?? 0) / (a.maxScore || 1))))}</span>}</span>
                      <span className="row"><Link className="btn small secondary" to={`/print/pyq-${sid}-${key}`}>Print</Link>
                        <button className="btn small" disabled={busy} onClick={async () => { const p = pyqPaper(subj, key, questions, undefined, m >= 80 ? 180 : Math.round(m * 2.25)); await db.papers.put(p); go(p); }}>Attempt</button></span>
                    </li>
                  );
                })}
              </ul>
            ) : <div><button className="btn" disabled={busy} onClick={start}>Start test</button></div>}
          </div>
        </div>
        <div className="c-5">
          <SectionHead index="B" title="In progress & awaiting marking" />
          {pending.length ? <ul className="list">{pending.map((a) => (
            <li key={a.id} className="row between">
              <span><span style={{ fontWeight: 600 }}>{a.title}</span><span className="xs muted" style={{ display: 'block' }}>{new Date(a.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
              <span className="row">
                {a.status === 'in_progress' ? <Link className="btn small" to={`/exam/${a.id}`}>Resume</Link> : <Link className="btn small" to={`/mark/${a.id}`}>Get AI marks</Link>}
                <button className="btn link xs" onClick={() => deleteAttempt(a.id)}>Discard</button>
              </span>
            </li>
          ))}</ul> : <Empty>Nothing pending.</Empty>}
        </div>
      </div>
      <div className="section">
        <SectionHead index="C" title="History" right={<Link to="/growth">See growth</Link>} />
        {done.length ? (
          <div className="scroll-x">
            <table className="data">
              <thead><tr><th>Test</th><th>Date</th><th className="n">Time</th><th className="n">Score</th><th className="n">%</th><th></th></tr></thead>
              <tbody>{done.map((a) => (
                <tr key={a.id} className="click" onClick={() => nav(`/result/${a.id}`)}>
                  <td>{a.title}</td>
                  <td className="small">{new Date(a.submittedAt ?? a.startedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</td>
                  <td className="n">{fmtMin(Object.values(a.timePerQuestion).reduce((x, y) => x + y, 0) / 60)}</td>
                  <td className="n">{a.score}/{a.maxScore}</td>
                  <td className="n" style={{ fontWeight: 600 }}>{pct((a.score ?? 0) / (a.maxScore || 1))}</td>
                  <td className="small"><span className="muted">{a.markedBy}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <Empty>No completed tests yet.</Empty>}
      </div>
    </div>
  );
}

export function usePaper(id?: string) {
  return useLiveQuery(() => (id ? db.papers.get(id) : undefined), [id]);
}
