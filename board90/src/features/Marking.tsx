import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { questionById } from '../data/content';
import { aiGradeResponse, aiMarkAttempt, finalizeAttempt, markWritten, updateResponse } from '../data/actions';
import { isAuto, pointsToMarks, schemeFor } from '../engine/scoring';
import { MISTAKE_TAGS, type Response } from '../data/types';
import { Markdown } from '../components/Markdown';
import { QMeta, QuestionBody, Solution } from '../components/QuestionView';
import { Empty, PageHeader } from '../components/ui';
import { useApp } from '../app/store';

/** Students never mark themselves: the AI examiner marks every answer. Parents can still mark by hand (?by=parent). */
export function Marking() {
  const [params] = useSearchParams();
  return params.get('by') === 'parent' ? <ManualMarking /> : <AIMarking />;
}

function AIMarking() {
  const { attemptId = '' } = useParams();
  const nav = useNavigate();
  const { toast } = useApp();
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const [prog, setProg] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [err, setErr] = useState<string | null>(null);
  const [run, setRun] = useState(0);
  const started = useRef(-1);

  useEffect(() => {
    if (!attempt || started.current === run) return;
    if (attempt.status === 'marked') { nav(`/result/${attemptId}`, { replace: true }); return; }
    if (attempt.status !== 'awaiting_marking') return;
    started.current = run;
    setErr(null);
    aiMarkAttempt(attemptId, (done, total) => setProg({ done, total }))
      .then(() => { toast('Marked by the AI examiner'); nav(`/result/${attemptId}`, { replace: true }); })
      .catch((e) => setErr((e as Error).message));
  }, [attempt, attemptId, run, nav, toast]);

  if (!attempt) return <div className="page"><Empty>Loading…</Empty></div>;
  const pctDone = prog.total ? Math.round((prog.done / prog.total) * 100) : 0;
  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <PageHeader index="04" kicker="AI examiner" title={attempt.title} meta={<>Marked against the<br />CBSE marking scheme</>} />
      {!err ? (
        <div className="stack">
          <p className="ink2">The AI examiner is reading your answers and marking each one step by step, the way a CBSE examiner would. This takes about 10–30 seconds per answer.</p>
          <div style={{ height: 6, background: 'var(--rule)' }}><div style={{ height: 6, width: `${pctDone}%`, background: 'var(--ink)', transition: 'width .3s' }} /></div>
          <p className="small muted num">{prog.done} of {prog.total} written answers marked</p>
        </div>
      ) : (
        <div className="stack">
          <div className="callout"><div className="label">Marking stopped</div>{err}</div>
          <p className="small ink2">Answers already marked are saved. Check the internet connection{/key|configured|Settings/i.test(err) ? ' and add the OpenAI key in Settings' : ''}, then try again.</p>
          <div className="row">
            <button className="btn" onClick={() => setRun((x) => x + 1)}>Try again</button>
            <Link className="btn secondary" to="/settings">Settings</Link>
          </div>
        </div>
      )}
    </div>
  );
}

/** Parent fallback: step-wise marking against the CBSE marking scheme + mistake tagging (keys 1–8). */
function ManualMarking() {
  const { attemptId = '' } = useParams();
  const by = 'parent' as const;
  const nav = useNavigate();
  const { toast } = useApp();
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const paper = useLiveQuery(() => (attempt ? db.papers.get(attempt.paperId) : undefined), [attempt?.paperId]);
  const responses = useLiveQuery(() => db.responses.where('attemptId').equals(attemptId).toArray(), [attemptId], [] as Response[]);
  const [focus, setFocus] = useState<string | null>(null);
  const order = paper?.sections.flatMap((s) => s.questionIds) ?? [];
  const sorted = order.map((id) => responses.find((r) => r.questionId === id)).filter(Boolean) as Response[];
  const written = sorted.filter((r) => { const q = questionById.get(r.questionId); return q && !isAuto(q); });
  const wrongObjective = sorted.filter((r) => { const q = questionById.get(r.questionId); return q && isAuto(q) && (r.marksAwarded ?? 0) < r.marks; });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!focus || (e.target as HTMLElement)?.tagName === 'TEXTAREA') return;
      const n = Number(e.key);
      if (n >= 1 && n <= 8) {
        const r = responses.find((x) => x.id === focus);
        if (!r) return;
        const t = MISTAKE_TAGS[n - 1].id;
        updateResponse(r.id, { mistakeTags: r.mistakeTags.includes(t) ? r.mistakeTags.filter((x) => x !== t) : [...r.mistakeTags, t] });
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [focus, responses]);

  if (!attempt || !paper) return <div className="page"><Empty>Loading…</Empty></div>;
  const running = responses.reduce((a, r) => a + (r.marksAwarded ?? 0), 0);
  const max = responses.reduce((a, r) => a + r.marks, 0);
  const unmarked = written.filter((r) => r.marksAwarded == null).length;

  return (
    <div className="page" style={{ maxWidth: 1100 }}>
      <PageHeader index="04" kicker="Marking · parent" title={paper.title}
        meta={<><span className="num" style={{ fontSize: 31, fontWeight: 700, color: 'var(--ink)' }}>{running}/{max}</span><br />{unmarked} written answers left to mark</>} />
      <p className="ink2" style={{ maxWidth: '68ch' }}>
        Tick each value point the answer actually contains, exactly as a CBSE examiner would. Then tag why marks were lost.
        Tags are what turn mistakes into a plan. Select a question and press <span className="kbd">1</span>–<span className="kbd">8</span> to tag.
      </p>

      {written.map((r, i) => <MarkItem key={r.id} r={r} n={order.indexOf(r.questionId) + 1} focused={focus === r.id} onFocus={() => setFocus(r.id)} first={i === 0} />)}

      {wrongObjective.length > 0 && (
        <div className="section">
          <div className="section-head"><div className="label">Objective questions you got wrong: tag the reason</div></div>
          {wrongObjective.map((r) => {
            const q = questionById.get(r.questionId)!;
            const opts = r.usedAlternative && q.alternative ? q.alternative.options : q.options!;
            const correct = r.usedAlternative && q.alternative ? q.alternative.correctOption : q.correctOption;
            return (
              <div key={r.id} className="stack" style={{ borderTop: '1px solid var(--rule)', padding: '16px 0' }} onClick={() => setFocus(r.id)}>
                <div className="row between"><span className="label">Q{order.indexOf(r.questionId) + 1}</span><QMeta q={q} /></div>
                <QuestionBody q={q} alt={r.usedAlternative} />
                <p className="small">Your answer: <strong className="accent">{r.selectedOption == null ? 'not attempted' : <Markdown inline text={opts[r.selectedOption] ?? ''} />}</strong> · Correct: <strong className="good"><Markdown inline text={opts[correct ?? 0] ?? ''} /></strong></p>
                <TagPicker r={r} />
              </div>
            );
          })}
        </div>
      )}

      <div className="row section" style={{ borderTop: '2px solid var(--rule-strong)', paddingTop: 24 }}>
        <button className="btn" onClick={async () => {
          if (unmarked && !confirm(`${unmarked} answers are unmarked and will get 0. Finish anyway?`)) return;
          await finalizeAttempt(attemptId, by);
          toast('Marks saved. Mastery and plan inputs updated.');
          nav(`/result/${attemptId}`);
        }}>Finish marking</button>
        <span className="small muted">You can come back later; marks are saved as you go.</span>
      </div>
    </div>
  );
}

function MarkItem({ r, n, focused, onFocus, first }: { r: Response; n: number; focused: boolean; onFocus: () => void; first: boolean }) {
  const q = questionById.get(r.questionId)!;
  const pts = schemeFor(q, r.usedAlternative);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const awarded = r.awardedPoints;
  const marks = pointsToMarks(pts, awarded, q.marks);
  const toggle = (i: number) => markWritten(r, awarded.includes(i) ? awarded.filter((x) => x !== i) : [...awarded, i], r.mistakeTags);
  return (
    <section className="section" style={{ marginTop: first ? 40 : 56, outline: focused ? '1px solid var(--rule)' : undefined, outlineOffset: 12 }} onClick={onFocus}>
      <div className="qhead"><span className="label">Q{n}{r.usedAlternative ? ' (OR)' : ''}</span><QMeta q={q} /></div>
      <QuestionBody q={q} alt={r.usedAlternative} />
      <StudentAnswer r={r} />
      <div className="grid" style={{ marginTop: 24 }}>
        <div className="c-7">
          <div className="label" style={{ marginBottom: 8 }}>Marking scheme: tick what the answer contains</div>
          <ul className="list">
            {pts.map((p, i) => (
              <li key={i}>
                <label className="check point" style={{ gridTemplateColumns: '24px minmax(0,1fr) 48px' }}>
                  <input type="checkbox" checked={awarded.includes(i)} onChange={() => toggle(i)} />
                  <Markdown inline text={p.text} />
                  <span className="num right small">{p.marks}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="row between" style={{ marginTop: 12 }}>
            <div className="row">
              <button className="btn small secondary" onClick={() => markWritten(r, pts.map((_, i) => i), [])}>Full marks</button>
              <button className="btn small secondary" onClick={() => markWritten(r, [], r.mistakeTags.length ? r.mistakeTags : ['not_attempted'])}>Zero</button>
              {(r.typedAnswer?.trim() || r.answerImages?.length) && <button className="btn small secondary" disabled={busy} onClick={async () => {
                setBusy(true); setErr(null);
                try { await aiGradeResponse(r); } catch (e) { setErr((e as Error).message); }
                setBusy(false);
              }}>{busy ? 'Checking…' : 'Check with AI'}</button>}
            </div>
            <span className="num" style={{ fontWeight: 700 }}>{r.marksAwarded == null ? '—' : marks} / {q.marks}</span>
          </div>
          {err && <p className="small accent">{err}</p>}
          {r.aiFeedback && <div className="callout small" style={{ marginTop: 12 }}><div className="label">AI examiner</div><Markdown text={r.aiFeedback} /></div>}
          {r.marksAwarded != null && r.marksAwarded < q.marks && <div style={{ marginTop: 16 }}><TagPicker r={r} /></div>}
        </div>
        <div className="c-5">
          <button className="btn link small" onClick={() => setShow(!show)}>{show ? 'Hide' : 'Show'} model answer</button>
          {show && <div style={{ marginTop: 12 }}><Solution q={q} alt={r.usedAlternative} /></div>}
        </div>
      </div>
    </section>
  );
}

export function TagPicker({ r }: { r: Response }) {
  return (
    <div>
      <div className="label" style={{ marginBottom: 6 }}>Why were marks lost?</div>
      <div className="chips">
        {MISTAKE_TAGS.map((t, i) => (
          <button key={t.id} className={`chip ${r.mistakeTags.includes(t.id) ? 'on' : ''}`}
            onClick={(e) => { e.stopPropagation(); updateResponse(r.id, { mistakeTags: r.mistakeTags.includes(t.id) ? r.mistakeTags.filter((x) => x !== t.id) : [...r.mistakeTags, t.id] }); }}>
            {i + 1} {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What the student submitted: typed text and/or photos of the paper answer. */
export function StudentAnswer({ r }: { r: Response }) {
  if (!r.typedAnswer?.trim() && !r.answerImages?.length) return null;
  return (
    <div className="callout" style={{ margin: '16px 0' }}>
      <div className="label">Your answer</div>
      {r.typedAnswer?.trim() && <Markdown text={r.typedAnswer} />}
      {!!r.answerImages?.length && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {r.answerImages.map((src, i) => <img key={i} src={src} alt={`Answer photo ${i + 1}`} style={{ maxHeight: 320, maxWidth: '100%', border: '1px solid var(--rule)' }} />)}
        </div>
      )}
    </div>
  );
}
