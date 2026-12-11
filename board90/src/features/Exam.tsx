import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { questionById } from '../data/content';
import { addTime, submitAttempt, updateResponse } from '../data/actions';
import { isAuto } from '../engine/scoring';
import { Markdown } from '../components/Markdown';
import { QMeta, QuestionBody } from '../components/QuestionView';
import { Empty } from '../components/ui';
import type { Response } from '../data/types';
import { photoToDataURL } from '../lib/image';

export function Exam() {
  const { attemptId = '' } = useParams();
  const nav = useNavigate();
  const attempt = useLiveQuery(() => db.attempts.get(attemptId), [attemptId]);
  const paper = useLiveQuery(() => (attempt ? db.papers.get(attempt.paperId) : undefined), [attempt?.paperId]);
  const responses = useLiveQuery(() => db.responses.where('attemptId').equals(attemptId).toArray(), [attemptId], [] as Response[]);
  const order = useMemo(() => paper?.sections.flatMap((s) => s.questionIds.map((id) => ({ id, section: s.label }))) ?? [], [paper]);
  const [idx, setIdx] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [confirm, setConfirm] = useState(false);
  const seen = useRef({ id: '', since: Date.now() });

  useEffect(() => { const i = window.setInterval(() => setNow(Date.now()), 1000); return () => window.clearInterval(i); }, []);

  const flushTime = useCallback(async () => {
    const { id, since } = seen.current;
    if (!id) return;
    const sec = Math.round((Date.now() - since) / 1000);
    seen.current.since = Date.now();
    if (sec > 0) await addTime(attemptId, id, sec);
  }, [attemptId]);

  const cur = order[idx];
  useEffect(() => {
    void flushTime().then(() => { seen.current = { id: cur?.id ?? '', since: Date.now() }; });
  }, [cur?.id, flushTime]);
  useEffect(() => { const i = window.setInterval(flushTime, 15000); return () => { window.clearInterval(i); void flushTime(); }; }, [flushTime]);

  const r = responses.find((x) => x.questionId === cur?.id);
  const q = cur ? questionById.get(cur.id) : undefined;
  const alt = !!r?.usedAlternative;
  const opts = alt && q?.alternative ? q.alternative.options : q?.options ?? null;

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'TEXTAREA' || (e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') setIdx((i) => Math.min(order.length - 1, i + 1));
      if (e.key === 'ArrowLeft') setIdx((i) => Math.max(0, i - 1));
      if (!r) return;
      if (e.key.toLowerCase() === 'f') updateResponse(r.id, { flagged: !r.flagged });
      const k = 'abcd'.indexOf(e.key.toLowerCase());
      if (k >= 0 && opts && k < opts.length) updateResponse(r.id, { selectedOption: k });
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [order.length, r, opts]);

  if (!attempt || !paper) return <div className="page"><Empty>Loading test…</Empty></div>;
  if (attempt.status !== 'in_progress') return <Navigate to={attempt.status === 'marked' ? `/result/${attemptId}` : `/mark/${attemptId}`} replace />;
  if (!q || !r) return <div className="page"><Empty>This test has no questions.</Empty></div>;

  const elapsed = Math.floor((now - attempt.startedAt) / 1000);
  const left = paper.durationMin * 60 - elapsed;
  const abs = Math.abs(left);
  const clock = `${left < 0 ? '+' : ''}${Math.floor(abs / 3600)}:${String(Math.floor((abs % 3600) / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  const answered = (x: Response) => x.selectedOption != null || !!x.typedAnswer?.trim() || x.awardedPoints.length > 0 || !!x.answerImages?.length || x.markedDone;
  const sec = paper.sections.find((s) => s.label === cur.section);
  const secSpent = sec ? sec.questionIds.reduce((t, id) => t + (attempt.timePerQuestion[id] ?? 0), 0) / 60 : 0;
  const totalMarks = order.reduce((a, o) => a + (questionById.get(o.id)?.marks ?? 0), 0);

  return (
    <div className="page" style={{ maxWidth: 1360 }}>
      <div className="row between" style={{ borderBottom: '2px solid var(--rule-strong)', paddingBottom: 12, marginBottom: 32 }}>
        <div><div className="label">04 — Exam mode</div><h2 style={{ marginTop: 4 }}>{paper.title}</h2></div>
        <div className="small muted right">{order.length} questions · {totalMarks} marks · {paper.durationMin} min</div>
      </div>
      <div className="exam">
        <div>
          <div className="qhead">
            <span className="label">Section {cur.section} · Question {idx + 1} of {order.length}</span>
            <QMeta q={q} />
          </div>
          {q.alternative && (
            <div className="row" style={{ marginBottom: 16 }}>
              <span className="small muted">This question has an internal choice.</span>
              <button className="btn small secondary" onClick={() => updateResponse(r.id, { usedAlternative: !alt, selectedOption: null })}>{alt ? 'Switch to first question' : 'Attempt the OR question'}</button>
            </div>
          )}
          <div style={{ fontSize: 18, lineHeight: '29px' }}><QuestionBody q={q} alt={alt} /></div>
          {opts && opts.length > 0 && isAuto({ ...q, options: opts, correctOption: alt ? q.alternative?.correctOption ?? null : q.correctOption }) ? (
            <div style={{ marginTop: 24 }} role="radiogroup">
              {opts.map((o, i) => (
                <button key={i} role="radio" aria-checked={r.selectedOption === i} className={`opt ${r.selectedOption === i ? 'on' : ''}`} onClick={() => updateResponse(r.id, { selectedOption: r.selectedOption === i ? null : i })}>
                  <span className="k">{String.fromCharCode(65 + i)}</span><Markdown inline text={o} />
                </button>
              ))}
              <p className="xs muted" style={{ marginTop: 8 }}>Keys: <span className="kbd">A</span>–<span className="kbd">D</span> choose · <span className="kbd">F</span> flag · <span className="kbd">←</span><span className="kbd">→</span> move</p>
            </div>
          ) : (
            <div style={{ marginTop: 24 }} className="stack">
              <div className="callout small">Write this answer on paper as you would in the board exam (steps, units, diagrams), then take a photo of it, or type it below. The AI examiner marks it against the CBSE marking scheme when you submit.</div>
              <AnswerPhotos r={r} />
              <label className="field"><span className="label">Or type your answer</span>
                <AnswerText key={r.id} r={r} />
              </label>
            </div>
          )}
          <div className="row between" style={{ marginTop: 40, borderTop: '1px solid var(--rule)', paddingTop: 16 }}>
            <button className="btn secondary" disabled={idx === 0} onClick={() => setIdx(idx - 1)}>Previous</button>
            <button className={`btn ${r.flagged ? '' : 'secondary'}`} onClick={() => updateResponse(r.id, { flagged: !r.flagged })}>{r.flagged ? 'Flagged for review' : 'Mark for review'}</button>
            {idx < order.length - 1 ? <button className="btn" onClick={() => setIdx(idx + 1)}>Next</button> : <button className="btn" onClick={() => setConfirm(true)}>Finish</button>}
          </div>
        </div>
        <aside className="exam-side">
          <div>
            <div className="label">{left >= 0 ? 'Time left' : 'Over time'}</div>
            <div className={`timer ${left < 600 ? 'low' : ''}`}>{clock}</div>
          </div>
          {sec?.guideMin ? <div className="small"><span className="label">Section {sec.label} pace</span><br />{Math.round(secSpent)} of ~{sec.guideMin} min</div> : null}
          <div>
            <div className="label" style={{ marginBottom: 8 }}>Questions</div>
            <div className="qnav">
              {order.map((o, i) => {
                const rr = responses.find((x) => x.questionId === o.id);
                return <button key={o.id} aria-label={`Question ${i + 1}`} className={`${rr && answered(rr) ? 'answered' : ''} ${rr?.flagged ? 'flagged' : ''} ${i === idx ? 'current' : ''}`} onClick={() => setIdx(i)}>{i + 1}</button>;
              })}
            </div>
            <p className="xs muted" style={{ marginTop: 8 }}>{responses.filter(answered).length} answered · {responses.filter((x) => x.flagged).length} flagged</p>
          </div>
          {!confirm ? <button className="btn secondary" onClick={() => setConfirm(true)}>Submit test</button> : (
            <div className="callout stack">
              <span className="small">Submit now? {responses.filter((x) => !answered(x)).length} unanswered. The AI examiner will mark it straight away (needs internet).</span>
              <div className="row">
                <button className="btn small" onClick={async () => { await flushTime(); seen.current.id = ''; const needs = await submitAttempt(attemptId); nav(needs ? `/mark/${attemptId}` : `/result/${attemptId}`); }}>Submit</button>
                <button className="btn small secondary" onClick={() => setConfirm(false)}>Keep going</button>
              </div>
            </div>
          )}
          <button className="btn link xs" style={{ alignSelf: 'flex-start' }} onClick={() => nav('/tests')}>Pause and leave (timer keeps running)</button>
        </aside>
      </div>
    </div>
  );
}

/** Photos of a handwritten answer (camera on the phone, file picker on the computer). Up to 4 per question. */
export function AnswerPhotos({ r }: { r: Response }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const imgs = r.answerImages ?? [];
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setErr(null);
    try {
      const next = [...imgs];
      for (const f of [...files].slice(0, 4 - imgs.length)) next.push(await photoToDataURL(f));
      await updateResponse(r.id, { answerImages: next, markedDone: true });
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="row">
        {imgs.length < 4 && (
          <>
            <label className="btn secondary small" style={{ cursor: 'pointer' }}>
              {busy ? 'Adding…' : imgs.length ? 'Add another photo' : 'Take photo of answer'}
              <input key={`c${imgs.length}`} type="file" accept="image/*" capture="environment" hidden onChange={(e) => add(e.target.files)} />
            </label>
            <label className="btn link small" style={{ cursor: 'pointer' }}>
              From gallery
              <input key={`g${imgs.length}`} type="file" accept="image/*" multiple hidden onChange={(e) => add(e.target.files)} />
            </label>
          </>
        )}
        <span className="xs muted">{imgs.length ? `${imgs.length} photo${imgs.length > 1 ? 's' : ''} attached` : 'Keep the page flat, in good light, one question per photo.'}</span>
      </div>
      {err && <p className="small accent">{err}</p>}
      {imgs.length > 0 && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {imgs.map((src, i) => (
            <div key={i} style={{ position: 'relative' }}>
              <img src={src} alt={`Answer photo ${i + 1}`} style={{ height: 96, border: '1px solid var(--rule)', display: 'block' }} />
              <button className="btn link xs" onClick={() => updateResponse(r.id, { answerImages: imgs.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** The answer box keeps its own text and saves every change in the background. Binding it to the
 *  database value made fast typing (and phone keyboards that insert whole words) drop or scramble text. */
function AnswerText({ r }: { r: Response }) {
  const [text, setText] = useState(r.typedAnswer ?? '');
  return (
    <textarea className="input" value={text} placeholder="Type key steps or the full answer…"
      onChange={(e) => { setText(e.target.value); updateResponse(r.id, { typedAnswer: e.target.value }); }} />
  );
}
