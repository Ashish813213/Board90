import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { chapterById, questionById } from '../data/content';
import { attemptBreakdown, timeVsGuide } from '../engine/analysis';
import { lostMarks } from '../engine/scoring';
import { MISTAKE_TAGS, type Response } from '../data/types';
import { HBars } from '../components/charts';
import { Markdown } from '../components/Markdown';
import { QMeta, QuestionBody, QuestionCard, Solution } from '../components/QuestionView';
import { BigNumber, Empty, PageHeader, SectionHead, Sheet, Stat, fmtMin, pct } from '../components/ui';
import { ai } from '../lib/platform';
import { StudentAnswer } from './Marking';
import { isAuto, schemeFor } from '../engine/scoring';

const tagLabel = (t: string) => MISTAKE_TAGS.find((m) => m.id === t)?.label ?? 'Untagged';

export function Result() {
  const { attemptId = '' } = useParams();
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const paper = useLiveQuery(() => (attempt ? db.papers.get(attempt.paperId) : undefined), [attempt?.paperId]);
  const responses = useLiveQuery(() => db.responses.where('attemptId').equals(attemptId).toArray(), [attemptId], [] as Response[]);
  const [open, setOpen] = useState<Response | null>(null);
  if (!attempt || !paper) return <div className="page"><Empty>Loading…</Empty></div>;
  const b = attemptBreakdown(responses, questionById, chapterById);
  const score = attempt.score ?? 0, max = attempt.maxScore || 1;
  const totalSec = Object.values(attempt.timePerQuestion).reduce((a, x) => a + x, 0);
  const time = timeVsGuide(attempt, paper.sections);
  const order = paper.sections.flatMap((s) => s.questionIds);
  const lost = responses.filter((r) => lostMarks(r) > 0).sort((a, b2) => order.indexOf(a.questionId) - order.indexOf(b2.questionId));

  return (
    <div className="page">
      <PageHeader index="04" kicker="Result" title={paper.title}
        meta={<>{new Date(attempt.submittedAt ?? attempt.startedAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}<br />marked by {attempt.markedBy}</>} />
      <div className="grid">
        <div className="c-5"><BigNumber label="Score" value={Math.round((score / max) * 100)} suffix="%" bold sub={`${score} of ${max} marks`} /></div>
        <div className="c-7 grid" style={{ gap: 24 }}>
          <div className="c-4"><Stat label="Marks lost" value={max - score} /></div>
          <div className="c-4"><Stat label="Easy to recover" value={b.recoverableMarks} delta="silly, steps, presentation" /></div>
          <div className="c-4"><Stat label="Time used" value={fmtMin(totalSec / 60)} delta={`of ${paper.durationMin} min`} /></div>
          <div className="c-12 callout small">
            {b.recoverableMarks > 0
              ? <>Fixing only the avoidable mistakes would take this paper to <strong>{pct((score + b.recoverableMarks) / max)}</strong>.</>
              : lost.length ? 'Most marks lost were concept gaps or unanswered questions. Open each one below to see the correct answer.' : 'Full marks: excellent.'}
          </div>
        </div>
      </div>

      <div className="grid section">
        <div className="c-4">
          <SectionHead index="A" title="Marks lost by reason" />
          {b.byTag.length ? <HBars data={b.byTag.map((t) => ({ label: tagLabel(t.tag), value: Math.round(t.lost * 10) / 10 }))} accentFirst /> : <Empty>No marks lost.</Empty>}
        </div>
        <div className="c-4">
          <SectionHead index="B" title="Marks lost by chapter" />
          {b.byChapter.filter((x) => x.lost > 0).length ? <HBars data={b.byChapter.filter((x) => x.lost > 0).slice(0, 8).map((c) => ({ label: c.label, value: c.lost, sub: `${c.got}/${c.max}` }))} /> : <Empty>None.</Empty>}
        </div>
        <div className="c-4">
          <SectionHead index="C" title="Time per section" />
          <table className="data"><thead><tr><th>Section</th><th className="n">Spent</th><th className="n">Guide</th></tr></thead>
            <tbody>{time.map((t) => <tr key={t.label}><td>{t.label}</td><td className={`n ${t.guideMin && t.spentMin > t.guideMin * 1.2 ? 'accent' : ''}`}>{t.spentMin > 0 && t.spentMin < 1 ? "<1" : Math.round(t.spentMin)} min</td><td className="n muted">{t.guideMin ? `${t.guideMin} min` : '—'}</td></tr>)}</tbody>
          </table>
          <div style={{ marginTop: 16 }}>
            <SectionHead title="By question size" />
            <HBars data={b.bySection.map((s) => ({ label: s.label, value: s.max ? Math.round((s.got / s.max) * 100) : 0, sub: `${s.got}/${s.max}` }))} max={100} format={(v) => `${v}%`} />
          </div>
        </div>
      </div>

      <div className="section">
        <SectionHead index="D" title={`Where marks were lost (${lost.length} questions)`} right={<Link to="/analysis?tab=mine">All-time analysis</Link>} />
        {!lost.length ? <Empty>Nothing lost.</Empty> : (
          <ul className="list">
            {lost.map((r) => {
              const q = questionById.get(r.questionId);
              if (!q) return null;
              return (
                <li key={r.id}>
                  <div className="row between" style={{ alignItems: 'flex-start' }}>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <div className="xs muted">Q{order.indexOf(r.questionId) + 1} · {chapterById.get(q.chapterId ?? '')?.title} · {r.marksAwarded}/{r.marks}</div>
                      <Markdown inline text={q.stem.split('\n')[0].slice(0, 200)} />
                      <div className="row" style={{ marginTop: 6, gap: 6 }}>{r.mistakeTags.map((t) => <span key={t} className="tag accent">{tagLabel(t)}</span>)}</div>
                    </div>
                    <button className="btn small secondary" onClick={() => setOpen(r)}>Review</button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="section">
        <SectionHead index="E" title="Answer sheet: every question, marks and the correct answer" />
        {order.map((qid, i) => { const r = responses.find((x) => x.questionId === qid); return r ? <AnswerRow key={r.id} r={r} n={i + 1} /> : null; })}
      </div>
      <Sheet open={!!open} onClose={() => setOpen(null)} title="Review">
        {open && <ReviewPanel r={open} />}
      </Sheet>
    </div>
  );
}

export function ReviewPanel({ r }: { r: Response }) {
  const q = questionById.get(r.questionId)!;
  const live = useLiveQuery(() => db.responses.get(r.id), [r.id]) ?? r;
  const [exp, setExp] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="stack">
      <QuestionCard q={q} showSolution />
      <hr />
      <p className="small">You scored <strong>{live.marksAwarded}/{live.marks}</strong>.</p>
      <StudentAnswer r={live} />
      {live.aiFeedback && <div className="callout small"><div className="label">AI examiner</div><Markdown text={live.aiFeedback} /></div>}
      {live.mistakeTags.length > 0 && <div className="row" style={{ gap: 6 }}>{live.mistakeTags.map((t) => <span key={t} className="tag accent">{tagLabel(t)}</span>)}</div>}
      <div>
        <button className="btn secondary" disabled={busy} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const opts = live.usedAlternative && q.alternative ? q.alternative.options : q.options;
            const studentAnswer = live.typedAnswer || (live.selectedOption != null && opts ? `Chose option: ${opts[live.selectedOption]}` : '');
            setExp((await ai<{ text: string }>('explain', { stem: q.stem, marks: q.marks, modelAnswer: q.modelAnswer, studentAnswer, tags: live.mistakeTags.join(', ') })).text);
          } catch (e) { setErr((e as Error).message); }
          setBusy(false);
        }}>{busy ? 'Thinking…' : 'Explain my mistake (AI)'}</button>
        <Link className="btn link small" style={{ marginLeft: 16 }} to={`/doubts?q=${encodeURIComponent(q.id)}`}>Still confused? Ask a doubt</Link>
        {err && <p className="small accent">{err}</p>}
        {exp && <div style={{ marginTop: 16 }}><Markdown text={exp} /></div>}
      </div>
    </div>
  );
}

/** One question of the marked paper: what was asked, what was written, what the examiner gave, and the correct answer. */
function AnswerRow({ r, n }: { r: Response; n: number }) {
  const q = questionById.get(r.questionId);
  if (!q) return null;
  const alt = !!(r.usedAlternative && q.alternative);
  const got = r.marksAwarded ?? 0;
  const full = got >= r.marks;
  const pts = schemeFor(q, r.usedAlternative);
  const opts = alt ? q.alternative!.options : q.options;
  return (
    <details className="answer-row" open={!full} style={{ borderTop: '1px solid var(--rule)', padding: '16px 0' }}>
      <summary style={{ cursor: 'pointer', listStyle: 'none' }}>
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="label">Q{n}{alt ? ' (OR)' : ''}</span>
          <span className={`num ${full ? 'good' : 'accent'}`} style={{ fontWeight: 700 }}>{got} / {r.marks}</span>
        </div>
        <div className="sum-stem" style={{ marginTop: 4 }}><Markdown inline text={(alt ? q.alternative!.stem : q.stem).split('\n')[0].slice(0, 220)} /></div>
      </summary>
      <div className="stack" style={{ marginTop: 16 }}>
        <QMeta q={q} />
        <QuestionBody q={q} alt={alt} />
        {isAuto(q) ? (
          <p className="small">Your answer: <strong className={full ? 'good' : 'accent'}>{r.selectedOption == null ? 'not attempted' : <Markdown inline text={opts?.[r.selectedOption] ?? ''} />}</strong></p>
        ) : (
          <>
            <StudentAnswer r={r} />
            {!r.typedAnswer?.trim() && !r.answerImages?.length && <p className="small accent">No answer submitted.</p>}
            {pts.length > 0 && (
              <div>
                <div className="label" style={{ marginBottom: 6 }}>Marks given, step by step</div>
                <ul className="list">
                  {pts.map((p, i) => (
                    <li key={i} className="point" style={{ display: 'grid', gridTemplateColumns: '24px minmax(0,1fr) 48px', gap: 8 }}>
                      <span className={r.awardedPoints.includes(i) ? 'good' : 'accent'} aria-label={r.awardedPoints.includes(i) ? 'earned' : 'missed'}>{r.awardedPoints.includes(i) ? '✓' : '✗'}</span>
                      <Markdown inline text={p.text} />
                      <span className="num right small">{p.marks}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {r.aiFeedback?.trim() && <div className="callout small"><div className="label">AI examiner</div><Markdown text={r.aiFeedback} /></div>}
          </>
        )}
        {r.mistakeTags.length > 0 && !full && <div className="row" style={{ gap: 6 }}>{r.mistakeTags.map((t) => <span key={t} className="tag accent">{tagLabel(t)}</span>)}</div>}
        <div style={{ borderLeft: '3px solid var(--rule-strong)', paddingLeft: 16 }}>
          <div className="label" style={{ marginBottom: 8 }}>Correct answer</div>
          <Solution q={q} alt={alt} />
          <Link className="btn link small no-print" style={{ marginTop: 8, display: 'inline-block' }} to={`/doubts?q=${encodeURIComponent(q.id)}`}>Ask a doubt about this question</Link>
        </div>
      </div>
    </details>
  );
}
