import { useEffect, useState } from 'react';
import { useApp } from '../app/store';
import { subjects } from '../data/content';

/** Rail widget: start/stop a study session. Every session is logged for tracking and reports. */
export function StudyTimer() {
  const { timer, startTimer, stopTimer, toast, settings } = useApp();
  const [subject, setSubject] = useState(settings.subjects[0] ?? 'maths');
  const [activity, setActivity] = useState('Self study');
  const [, tick] = useState(0);
  useEffect(() => {
    if (!timer) return;
    const i = window.setInterval(() => tick((x) => x + 1), 1000);
    return () => window.clearInterval(i);
  }, [timer]);

  if (timer) {
    const s = Math.floor((Date.now() - timer.startedAt) / 1000);
    const hh = Math.floor(s / 3600), mm = Math.floor((s % 3600) / 60), ss = s % 60;
    return (
      <div className="timerbox">
        <div className="label">Studying · {subjects.find((x) => x.id === timer.subjectId)?.name}</div>
        <div className="timer mono" aria-live="off">{hh}:{String(mm).padStart(2, '0')}:{String(ss).padStart(2, '0')}</div>
        <div className="xs muted">{timer.activity}</div>
        <button className="btn small" onClick={async () => { const m = await stopTimer(); toast(m >= 1 ? `Logged ${m} min of study` : 'Session under a minute, not logged'); }}>Stop &amp; log</button>
      </div>
    );
  }
  return (
    <div className="timerbox">
      <div className="label">Study timer</div>
      <select className="input" aria-label="Subject" value={subject} onChange={(e) => setSubject(e.target.value)}>
        {subjects.filter((s) => settings.subjects.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <select className="input" aria-label="Activity" value={activity} onChange={(e) => setActivity(e.target.value)}>
        {['Self study', 'Reading notes', 'NCERT exercises', 'Practice questions', 'School homework', 'Coaching / tuition', 'Revision'].map((a) => <option key={a}>{a}</option>)}
      </select>
      <button className="btn small secondary" onClick={() => startTimer({ subjectId: subject, activity })}>Start session</button>
    </div>
  );
}
