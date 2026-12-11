import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, todayISO } from '../data/db';
import { chapterById, chapters, contentStats, subjectById, subjects } from '../data/content';
import { generatePlan, saveSettings, toggleTask } from '../data/actions';
import { useApp } from '../app/store';
import { useMasteryRows, useProjections } from '../app/hooks';
import { BigNumber, Empty, MasteryBar, PageHeader, SectionHead, Stat, fmtDate, fmtMin, pct } from '../components/ui';
import { daysBetween } from '../engine/planner';
import { streak } from '../engine/analysis';
import type { PlanDay, StudySession } from '../data/types';

export function Today() {
  const { settings } = useApp();
  if (!settings.onboarded) return <Onboarding />;
  return <Dashboard />;
}

function Dashboard() {
  const { settings } = useApp();
  const today = todayISO();
  const { list, overall } = useProjections();
  const masteryRows = useMasteryRows();
  const day = useLiveQuery(() => db.plan.get(today), [today]);
  const sessions = useLiveQuery(() => db.sessions.toArray(), [], [] as StudySession[]);
  const planDays = useLiveQuery(() => db.plan.toArray(), [], [] as PlanDay[]);
  const pending = useLiveQuery(() => db.attempts.where('status').equals('awaiting_marking').count(), [], 0);

  const exams = subjects.filter((s) => settings.subjects.includes(s.id) && settings.examDates[s.id])
    .map((s) => ({ s, date: settings.examDates[s.id], days: daysBetween(today, settings.examDates[s.id]) }))
    .filter((e) => e.days >= 0).sort((a, b) => a.days - b.days);
  const next = exams[0];

  const minutesToday = sessions.filter((s) => s.date === today).reduce((a, s) => a + s.minutes, 0);
  const active = useMemo(() => {
    const set = new Set(sessions.filter((s) => s.minutes > 0).map((s) => s.date));
    for (const d of planDays) if (d.tasks.some((t) => t.done)) set.add(d.date);
    return set;
  }, [sessions, planDays]);
  const st = streak(active, today);

  const weakest = masteryRows.filter((m) => chapterById.get(m.chapterId)?.weightage).sort((a, b) => a.score - b.score).slice(0, 3);
  const due = masteryRows.filter((m) => m.nextReview <= Date.now() + 3600_000).sort((a, b) => a.nextReview - b.nextReview).slice(0, 5);
  const untouched = chapters.filter((c) => settings.subjects.includes(c.subjectId) && c.weightage > 0 && !masteryRows.some((m) => m.chapterId === c.id)).length;
  const tasks = day?.tasks ?? [];
  const doneMin = tasks.filter((t) => t.done).reduce((a, t) => a + t.estMin, 0);
  const planMin = tasks.reduce((a, t) => a + t.estMin, 0);
  const stats = contentStats();

  return (
    <div className="page">
      <PageHeader index="01" title={settings.studentName ? `Good ${greeting()}, ${settings.studentName}.` : 'Today'} kicker="Today"
        meta={<>{fmtDate(today, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}<br />{day?.phase ?? 'No plan yet'}</>} />
      <FrenchOffer />

      <div className="grid">
        <div className="c-5">
          <BigNumber label="Projected board score" value={Math.round(overall.mid)} suffix="%" bold
            sub={<>Range {Math.round(overall.low)}–{Math.round(overall.high)}% · target {settings.targetPercent}% · {pct(overall.coverage)} of syllabus measured</>} />
          <div style={{ marginTop: 16, maxWidth: 420 }}><MasteryBar score={overall.mid / 100} target={settings.targetPercent / 100} /></div>
        </div>
        <div className="c-3">
          {next ? <BigNumber label={`Days to ${next.s.name}`} value={next.days} sub={fmtDate(next.date, { weekday: 'short', day: 'numeric', month: 'short' })} />
            : <BigNumber label="Exams" value="—" />}
        </div>
        <div className="c-4">
          <div className="grid" style={{ gap: 24 }}>
            <div className="c-6"><Stat label="Streak" value={`${st}`} delta={st === 1 ? 'day' : 'days'} /></div>
            <div className="c-6"><Stat label="Studied today" value={fmtMin(minutesToday)} delta={`${fmtMin(doneMin)} of ${fmtMin(planMin)} planned`} /></div>
            <div className="c-6"><Stat label="Awaiting marking" value={pending} delta={pending ? <Link to="/tests">Get AI marks</Link> : 'all marked'} /></div>
            <div className="c-6"><Stat label="Not yet tested" value={untouched} delta="chapters" /></div>
          </div>
        </div>
      </div>

      <div className="grid section">
        <div className="c-7">
          <SectionHead index="A" title="Today's tasks" right={<Link to="/plan">Full plan</Link>} />
          {!tasks.length ? (
            <Empty>
              No tasks for today. {planDays.length ? 'Enjoy the rest day.' : <button className="btn small" onClick={() => generatePlan()}>Generate my study plan</button>}
            </Empty>
          ) : (
            <ul className="list">
              {tasks.map((t) => (
                <li key={t.id}>
                  <label className="check">
                    <input type="checkbox" checked={t.done} onChange={() => toggleTask(today, t.id)} />
                    <span style={{ flex: 1 }}>
                      <span style={{ textDecoration: t.done ? 'line-through' : undefined, color: t.done ? 'var(--ink-3)' : undefined }}>{t.title}</span>
                      <span className="xs muted" style={{ display: 'block' }}>{subjectById.get(t.subjectId)?.name} · {t.kind.replace('_', ' ')} · {t.estMin} min</span>
                    </span>
                    <TaskAction kind={t.kind} refId={t.refId} subjectId={t.subjectId} />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="c-5">
          <SectionHead index="B" title="Weakest chapters" />
          {weakest.length ? (
            <ul className="list">
              {weakest.map((m) => {
                const c = chapterById.get(m.chapterId)!;
                return (
                  <li key={m.chapterId}>
                    <div className="row between"><Link to={`/notes/${c.subjectId}/${c.id}`}>{c.title}</Link><span className="num small accent">{pct(m.score)}</span></div>
                    <div className="xs muted" style={{ margin: '4px 0 8px' }}>{subjectById.get(c.subjectId)?.name} · {+c.weightage.toFixed(1)} marks</div>
                    <MasteryBar score={m.score} />
                  </li>
                );
              })}
            </ul>
          ) : <Empty>Take a chapter test to find your weak spots.</Empty>}

          <div className="section" style={{ marginTop: 48 }}>
            <SectionHead index="C" title="Due for revision" />
            {due.length ? (
              <ul className="list">
                {due.map((m) => { const c = chapterById.get(m.chapterId)!; return (
                  <li key={m.chapterId} className="row between"><Link to={`/notes/${c.subjectId}/${c.id}`}>{c.title}</Link><span className="xs muted">box {m.box}</span></li>
                ); })}
              </ul>
            ) : <Empty>Nothing due. Spaced revision will appear here.</Empty>}
          </div>
        </div>
      </div>

      <div className="section">
        <SectionHead index="D" title="By subject" right={<Link to="/growth">Growth report</Link>} />
        <div className="grid">
          {list.map((p) => {
            const e = exams.find((x) => x.s.id === p.subjectId);
            return (
              <div key={p.subjectId} className="c-3">
                <div className="label">{subjectById.get(p.subjectId)?.name}</div>
                <div className="stat"><div className="v">{Math.round(p.mid)}<span className="small muted"> /100</span></div></div>
                <div className="xs muted" style={{ marginBottom: 8 }}>{e ? `${e.days} days · ${fmtDate(e.date)}` : ''} · {pct(p.coverage)} measured</div>
                <MasteryBar score={p.mid / 100} target={settings.targetPercent / 100} />
              </div>
            );
          })}
        </div>
      </div>
      <p className="xs muted section">{stats.questions} past-paper questions from {stats.papers} papers · {stats.notes} chapter notes loaded.</p>
    </div>
  );
}

function TaskAction({ kind, refId, subjectId }: { kind: string; refId: string; subjectId: string }) {
  const chapterId = refId.split(/[#@]/)[0];
  if ((kind === 'learn' || kind === 'revise') && chapterById.has(chapterId)) return <Link className="btn small secondary" to={`/notes/${subjectId}/${chapterId}`} onClick={(e) => e.stopPropagation()}>Open notes</Link>;
  if (kind === 'revise' && refId.startsWith('last-night')) return <Link className="btn small secondary" to={`/notes/${subjectId}/last-night`}>Open</Link>;
  if (kind === 'practice' && chapterById.has(chapterId)) return <Link className="btn small secondary" to={`/tests?chapter=${chapterId}`}>Start test</Link>;
  if (kind === 'mock') return <Link className="btn small secondary" to={`/predicted?subject=${subjectId}`}>Start</Link>;
  if (kind === 'test') return <Link className="btn small secondary" to={`/tests?mixed=${subjectId}`}>Start</Link>;
  if (kind === 'review_mistakes') return <Link className="btn small secondary" to="/analysis?tab=mine">Review</Link>;
  return null;
}

const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; };

function Onboarding() {
  const { settings } = useApp();
  const [name, setName] = useState(settings.studentName);
  const [weekday, setWeekday] = useState(settings.dailyMinutes.weekday);
  const [weekend, setWeekend] = useState(settings.dailyMinutes.weekend);
  const [subs, setSubs] = useState<string[]>(settings.subjects);
  const [busy, setBusy] = useState(false);
  return (
    <div className="page">
      <PageHeader index="00" title="Set up your 90% plan" kicker="Welcome" meta="Takes one minute" />
      <div className="grid">
        <div className="c-7 stack">
          <p className="ink2" style={{ fontSize: 20, lineHeight: '30px' }}>
            Board90 turns {contentStats().papers} past CBSE papers into notes, tests, predicted papers and a day-by-day plan to your exams.
            Every session you log and every test you take feeds the growth report.
          </p>
          <div className="field"><span className="label">Student's first name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Aarav" /></div>
          <div className="grid" style={{ gap: 16 }}>
            <div className="c-6 field"><span className="label">Study minutes, school days</span><input className="input" type="number" min={30} max={600} step={15} value={weekday} onChange={(e) => setWeekday(Number(e.target.value))} /></div>
            <div className="c-6 field"><span className="label">Study minutes, weekends</span><input className="input" type="number" min={30} max={720} step={15} value={weekend} onChange={(e) => setWeekend(Number(e.target.value))} /></div>
          </div>
          <div className="field"><span className="label">Subjects to plan for</span>
            <div className="chips">
              {subjects.map((s) => (
                <button key={s.id} className={`chip ${subs.includes(s.id) ? 'on' : ''}`} onClick={() => setSubs(subs.includes(s.id) ? subs.filter((x) => x !== s.id) : [...subs, s.id])}>{s.name}</button>
              ))}
            </div>
          </div>
          <div>
            <button className="btn" disabled={busy || !subs.length} onClick={async () => {
              setBusy(true);
              await saveSettings({ studentName: name.trim(), dailyMinutes: { weekday, weekend }, subjects: subs, onboarded: true, ...(subs.includes('french') ? { secondLanguage: 'french' as const } : {}) });
              await generatePlan();
            }}>Build my plan</button>
          </div>
        </div>
        <div className="c-5">
          <SectionHead title="Board exam dates (CBSE date sheet, 06.11.2026)" />
          <ul className="list">
            {subjects.map((s) => <li key={s.id} className="row between"><span>{s.name}</span><span className="num">{fmtDate(settings.examDates[s.id], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</span></li>)}
          </ul>
          <p className="xs muted" style={{ marginTop: 12 }}>You can change dates and hours later in Settings.</p>
        </div>
      </div>
    </div>
  );
}

/** One-time prompt for existing users: French (018) content was added after they set up the app. */
function FrenchOffer() {
  const { settings, toast } = useApp();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem('board90.frenchOffer') === 'done'; } catch { return false; } });
  if (hidden || settings.subjects.includes('french') || !subjectById.has('french')) return null;
  const close = () => { try { localStorage.setItem('board90.frenchOffer', 'done'); } catch { /* storage blocked */ } setHidden(true); };
  return (
    <div className="callout row between no-print" style={{ marginBottom: 32 }}>
      <span className="small"><strong>French (018) is now in Board90:</strong> 14 board papers (2010–2026) and 5 official sample papers with complete answers, notes for every lesson and grammar topic, tests and predicted papers. Exam: Sat 6 March 2027.</span>
      <span className="row">
        <button className="btn small" onClick={async () => { await saveSettings({ subjects: [...settings.subjects, 'french'], secondLanguage: 'french' }); await generatePlan(); toast('French added and plan rebuilt'); close(); }}>Add French</button>
        <button className="btn link small" onClick={close}>Not my subject</button>
      </span>
    </div>
  );
}
