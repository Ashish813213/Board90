import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, exportBackup, todayISO } from '../data/db';
import { chapterById, chapters, chaptersOf, questionById, subjectById, subjects } from '../data/content';
import { logSession } from '../data/actions';
import { useApp } from '../app/store';
import { isFullPaper, useAttempts, useMasteryRows, useProjections } from '../app/hooks';
import { masteryAt, minutesByDay, planAdherence, streak, toCSV, weeklyReport } from '../engine/analysis';
import { projectSubject, overall } from '../engine/projection';
import { DAY } from '../engine/mastery';
import { lostMarks } from '../engine/scoring';
import { MISTAKE_TAGS, TYPE_LABEL, type PlanDay, type QType, type Response, type StudySession } from '../data/types';
import { DayBars, HBars, LineChart, heatStyle } from '../components/charts';
import { BigNumber, Empty, PageHeader, SectionHead, Seg, Stat, fmtDate, fmtMin, pct } from '../components/ui';
import { printPage, saveFile } from '../lib/platform';

const tagLabel = (t: string) => MISTAKE_TAGS.find((m) => m.id === t)?.label ?? t;
const short = (n: string) => n.replace(' & Literature', '').replace('Mathematics Standard', 'Maths');

export function Growth() {
  const [tab, setTab] = useState<'overview' | 'weekly' | 'log' | 'export'>('overview');
  return (
    <div className="page">
      <PageHeader index="07" title="Growth & reports" meta={<>Progress tracking<br />{fmtDate(todayISO(), { day: 'numeric', month: 'long', year: 'numeric' })}</>} />
      <div className="no-print" style={{ marginBottom: 40 }}>
        <Seg options={[{ id: 'overview', label: 'Overview' }, { id: 'weekly', label: 'Weekly report' }, { id: 'log', label: 'Study log' }, { id: 'export', label: 'Export' }]} value={tab} onChange={setTab} />
      </div>
      {tab === 'overview' && <Overview />}
      {tab === 'weekly' && <Weekly />}
      {tab === 'log' && <StudyLog />}
      {tab === 'export' && <ExportTab />}
    </div>
  );
}

function useAllResponses() {
  return useLiveQuery(() => db.responses.filter((r) => r.marksAwarded != null).toArray(), [], [] as Response[]);
}

function Overview() {
  const { settings } = useApp();
  const { list, overall: ov } = useProjections();
  const attempts = useAttempts();
  const responses = useAllResponses();
  const masteryRows = useMasteryRows();
  const subs = subjects.filter((s) => settings.subjects.includes(s.id));

  // Mock % over time
  const mockSeries = subs.map((s) => ({
    label: short(s.name),
    points: attempts.filter((a) => a.subjectId === s.id && a.status === 'marked' && a.maxScore && (isFullPaper(a) || a.maxScore >= 15))
      .map((a) => ({ x: a.submittedAt ?? a.startedAt, y: ((a.score ?? 0) / (a.maxScore || 1)) * 100, tip: `${a.title}: ${a.score}/${a.maxScore}` })),
  })).filter((s) => s.points.length);

  // Projected overall % trajectory, weekly for the last 10 weeks
  const trajectory = useMemo(() => {
    if (!responses.length) return [];
    const first = Math.min(...responses.map((r) => r.at));
    const pts: { x: number; y: number }[] = [];
    const now = Date.now();
    for (let t = Math.max(first + DAY, now - 70 * DAY); t <= now + 1; t += 7 * DAY) {
      const m = masteryAt(responses, t);
      const proj = subs.map((s) => projectSubject(s, chapters, m,
        attempts.filter((a) => a.subjectId === s.id && isFullPaper(a) && a.status === 'marked' && (a.submittedAt ?? 0) <= t && (a.maxScore ?? 0) >= 60).map((a) => ((a.score ?? 0) / (a.maxScore || 1)) * 100),
        settings.internalMarks));
      pts.push({ x: t, y: overall(proj).mid });
    }
    if (pts.length && pts[pts.length - 1].x < now - DAY) pts.push({ x: now, y: ov.mid });
    return pts;
  }, [responses, attempts, subs, settings.internalMarks, ov.mid]);

  const byType = useMemo(() => {
    const m = new Map<string, { got: number; max: number }>();
    for (const r of responses) { const e = m.get(r.type) ?? { got: 0, max: 0 }; e.got += r.marksAwarded ?? 0; e.max += r.marks; m.set(r.type, e); }
    return [...m.entries()].map(([t, v]) => ({ label: TYPE_LABEL[t as QType] ?? t, value: Math.round((v.got / v.max) * 100), sub: `${v.got}/${v.max}` }));
  }, [responses]);

  // Mistake trend: lost marks per tag per week (last 8 weeks)
  const weeks = useMemo(() => {
    const now = Date.now();
    return Array.from({ length: 8 }, (_, i) => { const end = now - (7 - i) * 7 * DAY; return { start: end - 7 * DAY, end }; });
  }, []);
  const tagTrend = MISTAKE_TAGS.map((t) => ({
    tag: t, cells: weeks.map((w) => responses.filter((r) => r.at > w.start && r.at <= w.end && r.mistakeTags.includes(t.id)).reduce((a, r) => a + lostMarks(r) / r.mistakeTags.length, 0)),
  })).filter((r) => r.cells.some((c) => c > 0));
  const tagMax = Math.max(1, ...tagTrend.flatMap((r) => r.cells));
  const mastery = new Map(masteryRows.map((m) => [m.chapterId, m]));

  return (
    <>
      <div className="grid">
        <div className="c-4"><BigNumber label="Projected overall" value={Math.round(ov.mid)} suffix="%" bold sub={`range ${Math.round(ov.low)}–${Math.round(ov.high)}% · target ${settings.targetPercent}%`} /></div>
        <div className="c-8">
          <table className="data">
            <thead><tr><th>Subject</th><th className="n">Low</th><th className="n">Projected</th><th className="n">High</th><th className="n">Measured</th><th className="n">Mocks</th><th className="n">Gap to {settings.targetPercent}</th></tr></thead>
            <tbody>{list.map((p) => (
              <tr key={p.subjectId}>
                <td>{subjectById.get(p.subjectId)?.name}</td>
                <td className="n muted">{Math.round(p.low)}</td>
                <td className="n" style={{ fontWeight: 700 }}>{Math.round(p.mid)}</td>
                <td className="n muted">{Math.round(p.high)}</td>
                <td className="n">{pct(p.coverage)}</td>
                <td className="n">{p.mocksUsed}</td>
                <td className={`n ${p.mid >= settings.targetPercent ? 'good' : 'accent'}`}>{p.mid >= settings.targetPercent ? 'on track' : `−${Math.round(settings.targetPercent - p.mid)}`}</td>
              </tr>
            ))}</tbody>
          </table>
          <p className="xs muted" style={{ marginTop: 8 }}>Projection = Σ unit weightage × your unit mastery (untested units assume 55%), blended 50/50 with your last 3 full mocks once you have 2, plus {settings.internalMarks}/20 internal marks.</p>
        </div>
      </div>

      <div className="grid section">
        <div className="c-6">
          <SectionHead index="A" title="Projected overall, week by week" />
          {trajectory.length >= 2 ? <LineChart series={[{ label: 'Projected', points: trajectory }]} target={settings.targetPercent} xFormat={(x) => new Date(x).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} yFormat={(v) => `${v}%`} />
            : <Empty>Builds up as you take tests over the coming weeks.</Empty>}
        </div>
        <div className="c-6">
          <SectionHead index="B" title="Test scores over time" />
          {mockSeries.length ? <LineChart series={mockSeries} target={settings.targetPercent} xFormat={(x) => new Date(x).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} yFormat={(v) => `${Math.round(v)}%`} />
            : <Empty>No marked tests yet.</Empty>}
        </div>
      </div>

      <div className="section">
        <SectionHead index="C" title="Mastery map" right={<span className="xs muted">% of marks scored, recency-weighted · blank = not tested</span>} />
        <div className="grid">
          {subs.map((s) => (
            <div key={s.id} className="c-3">
              <div className="label" style={{ marginBottom: 8 }}>{s.name}</div>
              <table className="data"><tbody>
                {chaptersOf(s.id).map((c) => { const m = mastery.get(c.id); return (
                  <tr key={c.id}><td className="xs" style={{ padding: '5px 6px' }}>{c.title}</td><td className="heat" style={m ? heatStyle(1 - m.score + 0.05, 1) : {}}>{m ? Math.round(m.score * 100) : ''}</td></tr>
                ); })}
              </tbody></table>
            </div>
          ))}
        </div>
        <p className="xs muted" style={{ marginTop: 8 }}>Darker red = weaker. Aim to turn every cell pale before the final-revision week.</p>
      </div>

      <div className="grid section">
        <div className="c-5"><SectionHead index="D" title="Accuracy by question type" />{byType.length ? <HBars data={byType} max={100} format={(v) => `${v}%`} /> : <Empty>No data yet.</Empty>}</div>
        <div className="c-7">
          <SectionHead index="E" title="Marks lost by mistake type, last 8 weeks" />
          {tagTrend.length ? (
            <div className="scroll-x"><table className="data">
              <thead><tr><th>Reason</th>{weeks.map((w, i) => <th key={i} className="n">{new Date(w.end).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</th>)}</tr></thead>
              <tbody>{tagTrend.map((r) => <tr key={r.tag.id}><td className="small">{r.tag.label}</td>{r.cells.map((c, i) => <td key={i} className="heat" style={heatStyle(c, tagMax)}>{c ? Math.round(c * 10) / 10 : ''}</td>)}</tr>)}</tbody>
            </table></div>
          ) : <Empty>Tag lost marks after each test to see whether silly mistakes are going down.</Empty>}
        </div>
      </div>
    </>
  );
}

function Weekly() {
  const [offset, setOffset] = useState(0);
  const sessions = useLiveQuery(() => db.sessions.toArray(), [], [] as StudySession[]);
  const responses = useAllResponses();
  const attempts = useAttempts();
  const plan = useLiveQuery(() => db.plan.toArray(), [], [] as PlanDay[]);
  const { settings } = useApp();
  const { list, overall: ov } = useProjections();
  const to = todayISO(new Date(Date.now() - offset * 7 * DAY));
  const rep = useMemo(() => weeklyReport({ to, sessions, responses, attempts, plan, chapters, tagLabel }), [to, sessions, responses, attempts, plan]);
  const perSubject = subjects.filter((s) => settings.subjects.includes(s.id)).map((s) => ({
    label: s.name, value: sessions.filter((x) => x.subjectId === s.id && x.date >= rep.from && x.date <= rep.to).reduce((a, x) => a + x.minutes, 0),
  }));
  return (
    <>
      <div className="row between no-print" style={{ marginBottom: 24 }}>
        <div className="row">
          <button className="btn small secondary" onClick={() => setOffset(offset + 1)}>← Previous week</button>
          <button className="btn small secondary" disabled={!offset} onClick={() => setOffset(Math.max(0, offset - 1))}>Next week →</button>
        </div>
        <button className="btn" onClick={() => printPage(`Board90-weekly-report-${rep.to}.pdf`)}>Print / Save PDF</button>
      </div>
      <div className="label">Weekly report · {settings.studentName || 'Student'}</div>
      <h2 style={{ margin: '8px 0 24px' }}>{fmtDate(rep.from, { day: 'numeric', month: 'long' })} – {fmtDate(rep.to, { day: 'numeric', month: 'long', year: 'numeric' })}</h2>
      <div className="grid">
        <div className="c-3"><Stat label="Study time" value={fmtMin(rep.minutes)} delta={rep.prevMinutes ? `${rep.minutes >= rep.prevMinutes ? '+' : '−'}${fmtMin(Math.abs(rep.minutes - rep.prevMinutes))} vs last week` : undefined} /></div>
        <div className="c-3"><Stat label="Plan completed" value={rep.tasksPlanned ? pct(rep.tasksDone / rep.tasksPlanned) : '—'} delta={`${rep.tasksDone} of ${rep.tasksPlanned} tasks`} /></div>
        <div className="c-3"><Stat label="Accuracy" value={pct(rep.accuracy)} delta={`${rep.questions} questions`} /></div>
        <div className="c-3"><Stat label="Projected now" value={`${Math.round(ov.mid)}%`} delta={`target ${settings.targetPercent}%`} /></div>
      </div>
      <div className="grid section">
        <div className="c-7">
          <SectionHead index="A" title="Summary" />
          <div className="serif" style={{ fontSize: 19, lineHeight: '31px' }}>{rep.sentences.map((s, i) => <p key={i}>{s}</p>)}</div>
        </div>
        <div className="c-5">
          <SectionHead index="B" title="Time by subject" />
          <HBars data={perSubject} format={(v) => fmtMin(v)} />
          <div style={{ marginTop: 32 }}>
            <SectionHead index="C" title="Projected by subject" />
            <HBars data={list.map((p) => ({ label: subjectById.get(p.subjectId)?.name ?? '', value: Math.round(p.mid) }))} max={100} format={(v) => `${v}%`} />
          </div>
        </div>
      </div>
      <div className="grid section">
        <div className="c-4"><SectionHead index="D" title="Improved" />{rep.risers.length ? <ul className="list">{rep.risers.map((r) => <li key={r.chapter.id} className="row between small"><span>{r.chapter.title}</span><span className="num good">{pct(r.from)} → {pct(r.to)}</span></li>)}</ul> : <Empty>—</Empty>}</div>
        <div className="c-4"><SectionHead index="E" title="Slipped" />{rep.fallers.length ? <ul className="list">{rep.fallers.map((r) => <li key={r.chapter.id} className="row between small"><span>{r.chapter.title}</span><span className="num accent">{pct(r.from)} → {pct(r.to)}</span></li>)}</ul> : <Empty>—</Empty>}</div>
        <div className="c-4"><SectionHead index="F" title="Focus next week" />{rep.weakest.length ? <ul className="list">{rep.weakest.map((w) => <li key={w.chapter.id} className="row between small"><span>{w.chapter.title}</span><span className="num">{pct(w.score)}</span></li>)}</ul> : <Empty>Take more tests.</Empty>}</div>
      </div>
      {rep.mocks.length > 0 && <div className="section"><SectionHead index="G" title="Full papers this week" /><ul className="list">{rep.mocks.map((m, i) => <li key={i} className="row between"><span>{m.title}</span><span className="num" style={{ fontWeight: 700 }}>{Math.round(m.pct)}%</span></li>)}</ul></div>}
    </>
  );
}

function StudyLog() {
  const { settings, toast } = useApp();
  const sessions = useLiveQuery(() => db.sessions.orderBy('start').reverse().toArray(), [], [] as StudySession[]);
  const plan = useLiveQuery(() => db.plan.toArray(), [], [] as PlanDay[]);
  const today = todayISO();
  const from = todayISO(new Date(Date.now() - 27 * DAY));
  const byDay = minutesByDay(sessions, from, today);
  const days = Array.from({ length: 28 }, (_, i) => todayISO(new Date(Date.now() - (27 - i) * DAY)));
  const data = days.map((d) => ({ label: fmtDate(d, { day: 'numeric' }), value: Object.values(byDay.get(d) ?? {}).reduce((a, b) => a + b, 0), today: d === today }));
  const total28 = data.reduce((a, d) => a + d.value, 0);
  const active = new Set(sessions.map((s) => s.date));
  const adh = planAdherence(plan, from, today);
  const subs = subjects.filter((s) => settings.subjects.includes(s.id));
  const [form, setForm] = useState({ subjectId: subs[0]?.id ?? 'maths', minutes: 45, activity: 'Self study', date: today });

  return (
    <>
      <div className="grid">
        <div className="c-3"><Stat label="Last 28 days" value={fmtMin(total28)} delta={`${fmtMin(total28 / 28)} per day`} /></div>
        <div className="c-3"><Stat label="Active days" value={days.filter((d) => active.has(d)).length} delta="of 28" /></div>
        <div className="c-3"><Stat label="Current streak" value={streak(active, today)} delta="days" /></div>
        <div className="c-3"><Stat label="Plan adherence" value={pct(adh.rate)} delta={`${adh.done}/${adh.planned} tasks`} /></div>
      </div>
      <div className="section">
        <SectionHead index="A" title="Minutes studied per day" right={<span className="xs muted">dashed line = weekday goal {settings.dailyMinutes.weekday} min</span>} />
        <DayBars data={data} target={settings.dailyMinutes.weekday} />
      </div>
      <div className="grid section">
        <div className="c-5">
          <SectionHead index="B" title="Log a session manually" />
          <div className="stack">
            <div className="grid" style={{ gap: 12 }}>
              <div className="c-6 field"><span className="label">Subject</span><select className="input" value={form.subjectId} onChange={(e) => setForm({ ...form, subjectId: e.target.value })}>{subs.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
              <div className="c-6 field"><span className="label">Date</span><input className="input" type="date" value={form.date} max={today} onChange={(e) => setForm({ ...form, date: e.target.value })} /></div>
              <div className="c-6 field"><span className="label">Minutes</span><input className="input" type="number" min={5} max={600} step={5} value={form.minutes} onChange={(e) => setForm({ ...form, minutes: Number(e.target.value) })} /></div>
              <div className="c-6 field"><span className="label">Activity</span><input className="input" value={form.activity} onChange={(e) => setForm({ ...form, activity: e.target.value })} /></div>
            </div>
            <div><button className="btn" onClick={async () => {
              const end = new Date(form.date + 'T18:00:00').getTime();
              await logSession({ subjectId: form.subjectId, minutes: form.minutes, activity: form.activity, end, start: end - form.minutes * 60000 });
              toast('Session logged');
            }}>Add session</button></div>
          </div>
        </div>
        <div className="c-7">
          <SectionHead index="C" title="Recent sessions" />
          {sessions.length ? (
            <div className="scroll-x"><table className="data">
              <thead><tr><th>Date</th><th>Subject</th><th>Activity</th><th className="n">Min</th><th></th></tr></thead>
              <tbody>{sessions.slice(0, 40).map((s) => (
                <tr key={s.id}>
                  <td className="small nowrap">{fmtDate(s.date, { day: 'numeric', month: 'short' })}</td>
                  <td className="small">{short(subjectById.get(s.subjectId)?.name ?? s.subjectId)}</td>
                  <td className="small">{s.activity}{s.chapterId ? ` · ${chapterById.get(s.chapterId)?.title ?? ''}` : ''}</td>
                  <td className="n">{s.minutes}</td>
                  <td><button className="btn link xs" onClick={() => db.sessions.delete(s.id)}>Delete</button></td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <Empty>No sessions yet. Use the study timer in the menu, or log one here. Tests and note reading are logged automatically.</Empty>}
        </div>
      </div>
    </>
  );
}

function ExportTab() {
  const { toast } = useApp();
  const ex = async (name: string, rows: (string | number | null | undefined)[][]) => { await saveFile(name, toCSV(rows), 'text/csv'); toast(`Exported ${name}`); };
  return (
    <div className="grid">
      <div className="c-7 stack">
        <p className="ink2">Download raw data for your own progress analysis in Excel or Google Sheets, or take a full backup to move to another computer.</p>
        <ul className="list">
          <li className="row between"><span><strong>Study sessions</strong><span className="xs muted" style={{ display: 'block' }}>date, subject, activity, minutes</span></span>
            <button className="btn small secondary" onClick={async () => { const s = await db.sessions.orderBy('start').toArray(); ex('board90-sessions.csv', [['date', 'subject', 'chapter', 'activity', 'minutes'], ...s.map((x) => [x.date, x.subjectId, x.chapterId ? chapterById.get(x.chapterId)?.title : '', x.activity, x.minutes])]); }}>CSV</button></li>
          <li className="row between"><span><strong>Tests</strong><span className="xs muted" style={{ display: 'block' }}>every attempt with score and time</span></span>
            <button className="btn small secondary" onClick={async () => { const a = await db.attempts.orderBy('startedAt').toArray(); ex('board90-tests.csv', [['date', 'subject', 'type', 'title', 'score', 'max', 'percent', 'minutes', 'marked_by'], ...a.map((x) => [new Date(x.startedAt).toISOString().slice(0, 10), x.subjectId, x.kind, x.title, x.score, x.maxScore, x.maxScore ? Math.round(((x.score ?? 0) / x.maxScore) * 1000) / 10 : '', Math.round(Object.values(x.timePerQuestion).reduce((p, q) => p + q, 0) / 60), x.markedBy])]); }}>CSV</button></li>
          <li className="row between"><span><strong>Answers</strong><span className="xs muted" style={{ display: 'block' }}>each question: chapter, marks, mistake tags</span></span>
            <button className="btn small secondary" onClick={async () => { const r = await db.responses.toArray(); ex('board90-answers.csv', [['date', 'subject', 'chapter', 'question', 'type', 'marks', 'awarded', 'mistakes'], ...r.filter((x) => x.marksAwarded != null).map((x) => [new Date(x.at).toISOString().slice(0, 10), x.subjectId, x.chapterId ? chapterById.get(x.chapterId)?.title : '', (() => { const qq = questionById.get(x.questionId); return qq ? `${qq.source.kind === 'sqp' ? `SQP ${qq.source.session}` : qq.source.year ?? ''} Q${qq.source.number ?? ''}` : ''; })(), x.type, x.marks, x.marksAwarded, x.mistakeTags.join(' ')])]); }}>CSV</button></li>
          <li className="row between"><span><strong>Chapter mastery</strong><span className="xs muted" style={{ display: 'block' }}>current score, attempts, next review</span></span>
            <button className="btn small secondary" onClick={async () => { const m = await db.mastery.toArray(); ex('board90-mastery.csv', [['subject', 'chapter', 'mastery_pct', 'answers', 'leitner_box', 'next_review'], ...m.map((x) => [x.subjectId, chapterById.get(x.chapterId)?.title, Math.round(x.score * 100), x.attempts, x.box, new Date(x.nextReview).toISOString().slice(0, 10)])]); }}>CSV</button></li>
          <li className="row between"><span><strong>Full backup</strong><span className="xs muted" style={{ display: 'block' }}>everything, restorable in Parent → Backup</span></span>
            <button className="btn small" onClick={async () => { await saveFile(`board90-backup-${todayISO()}.json`, await exportBackup()); toast('Backup saved'); }}>JSON</button></li>
        </ul>
      </div>
    </div>
  );
}
