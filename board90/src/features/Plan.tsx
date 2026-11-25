import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, todayISO } from '../data/db';
import { subjectById } from '../data/content';
import { generatePlan, replanFromToday, toggleTask } from '../data/actions';
import { useApp } from '../app/store';
import { PHASES, daysBetween } from '../engine/planner';
import { planAdherence } from '../engine/analysis';
import { Empty, PageHeader, SectionHead, Stat, fmtDate, fmtMin, pct } from '../components/ui';
import type { PlanDay } from '../data/types';

const short = (id: string) => (subjectById.get(id)?.name ?? id).replace(' & Literature', '').replace('Mathematics Standard', 'Maths').replace('Social Science', 'SST');

export function Plan() {
  const { settings, toast } = useApp();
  const days = useLiveQuery(() => db.plan.orderBy('date').toArray(), [], [] as PlanDay[]);
  const today = todayISO();
  const [week, setWeek] = useState(0);
  const [busy, setBusy] = useState(false);

  const monday = useMemo(() => {
    const d = new Date(today + 'T00:00:00Z');
    const dow = (d.getUTCDay() + 6) % 7;
    d.setUTCDate(d.getUTCDate() - dow + week * 7);
    return d;
  }, [today, week]);
  const weekDates = Array.from({ length: 7 }, (_, i) => { const d = new Date(monday); d.setUTCDate(d.getUTCDate() + i); return d.toISOString().slice(0, 10); });
  const byDate = new Map(days.map((d) => [d.date, d]));
  const missed = days.filter((d) => d.date < today).flatMap((d) => d.tasks.filter((t) => !t.done).map((t) => ({ ...t, date: d.date })));
  const adh = planAdherence(days, days[0]?.date ?? today, today);
  const phases = PHASES.map((p) => { const ds = days.filter((d) => d.phase === p); return { p, from: ds[0]?.date, to: ds[ds.length - 1]?.date, n: ds.length }; }).filter((x) => x.n);
  const totalMin = days.reduce((a, d) => a + d.tasks.reduce((b, t) => b + t.estMin, 0), 0);

  const doReplan = async () => { setBusy(true); const d = await replanFromToday(); setBusy(false); toast(`Re-planned: ${d.moved} tasks moved, ${d.added} added, ${d.removed} removed.`); };

  return (
    <div className="page">
      <PageHeader index="08" title="Study plan" meta={<>{days.length ? `${days.length} days · ${fmtMin(totalMin)} planned` : 'No plan yet'}<br />{settings.dailyMinutes.weekday} min weekdays · {settings.dailyMinutes.weekend} min weekends</>} />
      {!days.length ? (
        <Empty><div className="stack"><span>Your plan is built backwards from the exam dates, around your daily hours and current mastery.</span><div><button className="btn" onClick={async () => { await generatePlan(); toast('Plan generated'); }}>Generate plan</button></div></div></Empty>
      ) : (
        <>
          <div className="grid">
            <div className="c-3"><Stat label="Completed so far" value={pct(adh.rate)} delta={`${adh.done} of ${adh.planned} tasks`} /></div>
            <div className="c-3"><Stat label="Missed tasks" value={missed.length} delta={missed.length ? 'replan to fit them in' : 'none'} /></div>
            <div className="c-3"><Stat label="Days to first exam" value={Math.max(0, daysBetween(today, settings.subjects.map((id) => settings.examDates[id]).filter(Boolean).sort()[0] ?? today))} /></div>
            <div className="c-3 stack">
              <button className="btn" disabled={busy} onClick={doReplan}>Re-plan from today</button>
              <button className="btn link small" disabled={busy} onClick={async () => { if (confirm('Rebuild the whole plan from today? Completed history is kept in the logs.')) { await generatePlan(); toast('New plan generated'); } }}>Rebuild from scratch</button>
            </div>
          </div>
          {missed.length > 0 && <div className="callout section small" style={{ marginTop: 32 }}><strong>{missed.length} past tasks weren't ticked.</strong> Re-plan moves unfinished chapters forward and updates priorities from your latest test results.</div>}

          <div className="section">
            <SectionHead index="A" title="Phases" />
            <div className="scroll-x">
              <div style={{ display: 'flex', minWidth: 640, borderTop: '1px solid var(--rule-strong)' }}>
                {phases.map((x) => {
                  const now = x.from! <= today && today <= x.to!;
                  return (
                    <div key={x.p} style={{ flex: x.n, padding: '8px 8px 0 0', borderRight: '1px solid var(--rule)', boxShadow: now ? 'inset 0 2px 0 var(--accent)' : undefined }}>
                      <div className="small" style={{ fontWeight: now ? 700 : 500 }}>{x.p}</div>
                      <div className="xs muted">{fmtDate(x.from!)} – {fmtDate(x.to!)} · {x.n} d</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="section">
            <SectionHead index="B" title={`Week of ${fmtDate(weekDates[0], { day: 'numeric', month: 'long' })}`} right={
              <span className="row no-print">
                <button className="btn small secondary" onClick={() => setWeek(week - 1)}>←</button>
                <button className="btn small secondary" onClick={() => setWeek(0)}>This week</button>
                <button className="btn small secondary" onClick={() => setWeek(week + 1)}>→</button>
              </span>} />
            <div className="week">
              {weekDates.map((d) => {
                const day = byDate.get(d);
                const min = day?.tasks.reduce((a, t) => a + t.estMin, 0) ?? 0;
                return (
                  <div key={d} className={`day ${d === today ? 'today' : ''}`}>
                    <div className="row between"><span className="label">{fmtDate(d, { weekday: 'short' })}</span><span className="xs muted">{fmtDate(d, { day: 'numeric', month: 'short' })}</span></div>
                    <div className="xs muted" style={{ marginBottom: 6 }}>{day ? `${fmtMin(min)} · ${day.phase}` : '—'}</div>
                    {day?.tasks.map((t) => (
                      <label key={t.id} className={`task ${t.done ? 'done' : ''}`} style={{ cursor: 'pointer' }}>
                        <input type="checkbox" checked={t.done} onChange={() => toggleTask(d, t.id)} style={{ marginTop: 2 }} />
                        <span><span style={{ fontWeight: 600 }}>{short(t.subjectId)}</span> {t.title.replace(/^(Study notes|Chapter test|Revise|Full mock \(3 h\)|Predicted paper): ?/, (m) => m)} <span className="muted">· {t.estMin}m</span></span>
                      </label>
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
          <p className="xs muted section">Rules: weak chapters (mastery &lt; 60%) get double practice · spaced revision 1, 3, 7 and 14 days after learning · Saturday mistake review · Sunday full mock from the practice phase on · Wednesday is a lighter buffer day · every exam-period day targets the next paper.</p>
        </>
      )}
    </div>
  );
}
