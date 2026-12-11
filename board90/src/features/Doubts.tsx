import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { chapterById, questions, subjectById, subjects } from '../data/content';
import { askDoubt, answerThread, createThread, deleteThread, seedFromChapter, seedFromQuestion, type DoubtSeed } from '../data/doubts';
import type { DoubtMessage, DoubtMode, DoubtThread } from '../data/types';
import { similarQuestions } from '../engine/similar';
import { sourceLabel } from '../engine/generator';
import { Markdown } from '../components/Markdown';
import { QuestionCard } from '../components/QuestionView';
import { Empty, PageHeader, Seg, fmtDate } from '../components/ui';
import { photoToDataURL } from '../lib/image';
import { MAX_VOICE_SEC, useVoice } from '../lib/voice';
import { useApp } from '../app/store';

const EXAMPLES = [
  'Why is the angle in a semicircle 90°?',
  'Explain Ohm’s law with one numerical',
  'Difference between federalism and decentralisation',
  'How do I write a formal letter of complaint?',
];

export function Doubts() {
  const [params, setParams] = useSearchParams();
  const activeId = params.get('t');
  const threads = useLiveQuery(() => db.doubts.orderBy('updatedAt').reverse().toArray(), [], [] as DoubtThread[]);
  const active = useLiveQuery(() => (activeId ? db.doubts.get(activeId) : undefined), [activeId]);
  const [seed, setSeed] = useState<DoubtSeed | null>(null);
  const [showList, setShowList] = useState(false);

  // Opened from a question (?q=) or a chapter (?chapter=): keep it as context for the next new doubt.
  useEffect(() => {
    const q = params.get('q'), ch = params.get('chapter');
    if (!q && !ch) return;
    setSeed(q ? seedFromQuestion(q) : seedFromChapter(ch!));
    const next = new URLSearchParams(params);
    next.delete('q'); next.delete('chapter'); next.delete('t');
    setParams(next, { replace: true });
  }, [params, setParams]);

  const open = (id: string | null) => { setShowList(false); const n = new URLSearchParams(); if (id) n.set('t', id); setParams(n, { replace: !id }); };

  return (
    <div className="page doubts-page">
      <PageHeader index="11" kicker="Doubt solver" title="Ask a doubt"
        meta={<>Type it, snap a photo,<br />or just say it</>} />
      <div className={`doubt-layout ${showList ? 'list-open' : ''}`}>
        <aside className="doubt-list" aria-label="Your doubts">
          <button className="btn" style={{ width: '100%' }} onClick={() => { setSeed(null); open(null); }}>New doubt</button>
          {threads.length === 0 ? <p className="small muted" style={{ marginTop: 16 }}>Your doubts are saved here so you can revise them later.</p> : (
            <ul className="list" style={{ marginTop: 16 }}>
              {threads.map((t) => (
                <li key={t.id} className={`doubt-item ${t.id === activeId ? 'on' : ''}`}>
                  <button className="btn link" style={{ textDecoration: 'none', textAlign: 'left', width: '100%', display: 'block' }} onClick={() => open(t.id)}>
                    <span className="t" style={{ fontWeight: 600, lineHeight: '20px' }}>{t.title}</span>
                    <span className="xs muted">{[t.chapterId ? chapterById.get(t.chapterId)?.title : t.subjectId ? subjectById.get(t.subjectId)?.name : null, fmtDate(new Date(t.updatedAt).toISOString().slice(0, 10))].filter(Boolean).join(' · ')}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <section className="doubt-main">
          <div className="row between doubt-mobile-bar">
            <button className="btn link small" onClick={() => setShowList(!showList)}>{showList ? 'Close list' : `All doubts (${threads.length})`}</button>
            {activeId && <button className="btn link small" onClick={() => { setSeed(null); open(null); }}>New doubt</button>}
          </div>
          {activeId && active === undefined ? <Empty>Loading…</Empty> : (
            <Conversation key={activeId ?? 'new'} thread={active ?? null} seed={activeId ? null : seed} clearSeed={() => setSeed(null)} onCreated={(id) => open(id)} />
          )}
        </section>
      </div>
    </div>
  );
}

function Conversation({ thread, seed, clearSeed, onCreated }: { thread: DoubtThread | null; seed: DoubtSeed | null; clearSeed: () => void; onCreated: (id: string) => void }) {
  const { toast } = useApp();
  const [text, setText] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [viaVoice, setViaVoice] = useState(false);
  const [mode, setMode] = useState<DoubtMode>('full');
  const [subject, setSubject] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const voice = useVoice((t) => { setText((cur) => (cur.trim() ? `${cur.trim()} ${t}` : t)); setViaVoice(true); });
  const msgs = thread?.messages ?? [];
  // The answer may still be on its way after this view was re-opened (pending is stored on the thread).
  const working = busy || (!!thread?.pending && Date.now() - thread.updatedAt < 120_000);
  const unanswered = !working && msgs.length > 0 && msgs[msgs.length - 1].role === 'user';

  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' }); }, [msgs.length, working]);

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      const next = [...images];
      for (const f of [...files].slice(0, 4 - images.length)) next.push(await photoToDataURL(f, 1600, 0.78));
      setImages(next);
    } catch (e) { setErr((e as Error).message); }
  };

  const send = async (override?: string) => {
    const body = (override ?? text).trim();
    if ((!body && !images.length) || working) return;
    setBusy(true); setErr(null);
    const imgs = override ? [] : images;
    const voiceFlag = override ? false : viaVoice;
    if (!override) { setText(''); setImages([]); setViaVoice(false); }
    try {
      let id = thread?.id;
      if (!id) { id = await createThread(seed, { text: body, images: imgs.length }); clearSeed(); onCreated(id); }
      const reply = await askDoubt(id, { text: body, images: imgs, viaVoice: voiceFlag, mode, subject: subject ? subjectById.get(subject)?.name : undefined });
      if (reply?.error) toast('The tutor could not answer. Check the internet and tap Retry.');
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  const retry = async () => {
    if (!thread || working) return;
    setBusy(true); setErr(null);
    await answerThread(thread.id, mode, subject ? subjectById.get(subject)?.name : undefined);
    setBusy(false);
  };

  return (
    <div className="doubt-conv">
      {msgs.length === 0 && (
        <div className="stack">
          {seed && (
            <div className="callout row between" style={{ flexWrap: 'nowrap' }}>
              <span className="small"><strong>About:</strong> {seed.title}. Your question will be answered with this in mind.</span>
              <button className="btn link xs" onClick={clearSeed}>Remove</button>
            </div>
          )}
          <div className="grid doubt-ways">
            <div className="c-4"><div className="label">Type it</div><p className="small ink2">Ask in English, Hindi or Hinglish. Any subject, any chapter.</p></div>
            <div className="c-4"><div className="label">Snap a photo</div><p className="small ink2">A textbook question, a worksheet, or your own working. The tutor finds the mistake.</p></div>
            <div className="c-4"><div className="label">Say it</div><p className="small ink2">Tap Voice, speak your doubt, check the words, then send.</p></div>
          </div>
          <div className="chips">{EXAMPLES.map((x) => <button key={x} className="chip" onClick={() => setText(x)}>{x}</button>)}</div>
        </div>
      )}

      {thread && msgs.length > 0 && (
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="xs muted">{thread.context ? `About: ${thread.context.split('\n')[0].slice(0, 120)}` : `Asked ${new Date(thread.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}`}</span>
          <button className="btn link xs" onClick={async () => { if (confirm('Delete this doubt?')) { await deleteThread(thread.id); onCreated(''); } }}>Delete</button>
        </div>
      )}
      {msgs.map((m, i) => (
        <Message key={m.id} m={m} prevUser={msgs.slice(0, i).reverse().find((x) => x.role === 'user')} last={i === msgs.length - 1}
          onFollow={(q) => send(q)} onRetry={retry} busy={working} />
      ))}
      {unanswered && <div className="callout"><p className="small">This doubt has no answer yet.</p><button className="btn small" onClick={retry}>Get the answer</button></div>}
      {working && <div className="doubt-msg tutor"><div className="label">Tutor</div><p className="small muted pulse">Thinking it through…</p></div>}
      <div ref={endRef} />

      <div className="doubt-composer no-print">
        {images.length > 0 && (
          <div className="row" style={{ gap: 8 }}>
            {images.map((src, i) => (
              <div key={i} style={{ position: 'relative' }}>
                <img src={src} alt={`Attached photo ${i + 1}`} style={{ height: 72, border: '1px solid var(--rule)', display: 'block' }} />
                <button className="btn link xs" onClick={() => setImages(images.filter((_, j) => j !== i))}>Remove</button>
              </div>
            ))}
          </div>
        )}
        {voice.state === 'recording' ? (
          <div className="row between rec-bar">
            <span className="row" style={{ gap: 8 }}><span className="rec-dot" aria-hidden /> Listening… <span className="num">{Math.floor(voice.secs / 60)}:{String(voice.secs % 60).padStart(2, '0')}</span><span className="xs muted">/ {MAX_VOICE_SEC / 60}:00</span></span>
            <span className="row"><button className="btn small" onClick={voice.stop}>Done</button><button className="btn small secondary" onClick={voice.cancel}>Cancel</button></span>
          </div>
        ) : (
          <textarea className="input" rows={3} value={text} disabled={voice.state === 'transcribing'}
            placeholder={voice.state === 'transcribing' ? 'Turning your voice into text…' : 'Type your doubt, or use Photo or Voice…'}
            onChange={(e) => { setText(e.target.value); if (!e.target.value) setViaVoice(false); }}
            onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); send(); } }} />
        )}
        {(voice.error || err) && <p className="small accent">{voice.error || err}</p>}
        <div className="row between">
          <div className="row" style={{ gap: 8 }}>
            <label className="btn secondary small" style={{ cursor: 'pointer' }} aria-disabled={images.length >= 4}>
              Photo<input key={`c${images.length}`} type="file" accept="image/*" capture="environment" hidden disabled={images.length >= 4} onChange={(e) => addPhotos(e.target.files)} />
            </label>
            <label className="btn secondary small" style={{ cursor: 'pointer' }}>
              Gallery<input key={`g${images.length}`} type="file" accept="image/*" multiple hidden disabled={images.length >= 4} onChange={(e) => addPhotos(e.target.files)} />
            </label>
            {voice.live ? (
              <button className="btn secondary small" disabled={voice.state !== 'idle'} onClick={voice.start}>{voice.state === 'transcribing' ? 'Listening…' : 'Voice'}</button>
            ) : (
              <label className="btn secondary small" style={{ cursor: 'pointer' }} title="Opens the phone's voice recorder">
                {voice.state === 'transcribing' ? 'Listening…' : 'Voice'}<input type="file" accept="audio/*" capture hidden onChange={(e) => voice.fromFile(e.target.files?.[0])} />
              </label>
            )}
          </div>
          <div className="row" style={{ gap: 8 }}>
            <select className="input doubt-subject" aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
              <option value="">Any subject</option>
              {subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
            <Seg options={[{ id: 'full', label: 'Explain' }, { id: 'hint', label: 'Hint only' }]} value={mode} onChange={setMode} />
            <button className="btn" disabled={working || voice.state !== 'idle' || (!text.trim() && !images.length)} onClick={() => send()}>Send</button>
          </div>
        </div>
        <p className="xs muted help">Needs internet. Hint only gives the next step, so you can try it yourself first. Desktop: Ctrl + Enter sends.</p>
      </div>
    </div>
  );
}

function Message({ m, prevUser, last, onFollow, onRetry, busy }: { m: DoubtMessage; prevUser?: DoubtMessage; last: boolean; onFollow: (q: string) => void; onRetry: () => void; busy: boolean }) {
  if (m.role === 'user') {
    return (
      <div className="doubt-msg you">
        <div className="label">You{m.viaVoice ? ' · voice' : ''}{m.mode === 'hint' ? ' · hint only' : ''}</div>
        {m.text && <p style={{ whiteSpace: 'pre-wrap' }}>{m.text}</p>}
        {m.images?.length ? <div className="row" style={{ gap: 8, marginTop: 8 }}>{m.images.map((src, i) => <img key={i} src={src} alt={`Your photo ${i + 1}`} className="doubt-photo" />)}</div> : null}
      </div>
    );
  }
  if (m.error) {
    return (
      <div className="doubt-msg tutor">
        <div className="callout"><div className="label">Could not answer</div><p className="small">{m.error}</p>
          {last && <button className="btn small" disabled={busy} onClick={onRetry}>Retry</button>}</div>
      </div>
    );
  }
  const ch = m.chapterId ? chapterById.get(m.chapterId) : null;
  return (
    <div className="doubt-msg tutor">
      <div className="label">Tutor</div>
      <Markdown text={m.text} />
      {(ch || (last && m.followUps?.length)) && (
        <div className="stack" style={{ marginTop: 12 }}>
          {ch && <div className="row" style={{ gap: 12 }}><span className="xs muted">{ch.title}</span><Link className="btn link small" to={`/notes/${ch.subjectId}/${ch.id}`}>Open notes</Link><Link className="btn link small" to={`/tests?chapter=${ch.id}`}>Practise this chapter</Link></div>}
          {last && m.followUps?.length ? <div className="chips">{m.followUps.map((f) => <button key={f} className="chip" disabled={busy} onClick={() => onFollow(f)}><Markdown inline text={f} /></button>)}</div> : null}
        </div>
      )}
      {ch && <SimilarBoardQuestions text={`${prevUser?.text ?? ''} ${m.text}`} chapterId={ch.id} />}
    </div>
  );
}

function SimilarBoardQuestions({ text, chapterId }: { text: string; chapterId: string }) {
  const list = useMemo(() => similarQuestions(text, questions, chapterId, 3), [text, chapterId]);
  if (!list.length) return null;
  return (
    <details className="similar">
      <summary className="small">Similar board questions ({list.length})</summary>
      <div className="stack" style={{ marginTop: 12 }}>
        {list.map((q) => <details key={q.id} className="similar-q"><summary className="small"><Markdown inline text={`${sourceLabel(q)} · ${q.marks} marks: ${q.stem.split('\n')[0].slice(0, 140)}`} /></summary><div style={{ marginTop: 8 }}><QuestionCard q={q} showSolution /></div></details>)}
      </div>
    </details>
  );
}
