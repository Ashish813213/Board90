import { useEffect, useState } from 'react';
import { examConfig, subjects } from '../data/content';
import { resetAll } from '../data/db';
import { generatePlan, saveSettings } from '../data/actions';
import { useApp } from '../app/store';
import type { Settings } from '../data/types';
import { PageHeader, SectionHead, Seg } from '../components/ui';
import { ai, hasBuiltInKey, isNative, platformName, setDeviceKey } from '../lib/platform';

export function SettingsPage() {
  const { settings, toast } = useApp();
  const [dates, setDates] = useState(settings.examDates);
  const [name, setName] = useState(settings.studentName);
  const [internal, setInternal] = useState(settings.internalMarks);
  const [target, setTarget] = useState(settings.targetPercent);
  const [aiStatus, setAiStatus] = useState<string>('checking…');
  const [key, setKey] = useState(() => { try { return localStorage.getItem('board90.openaiKey') || ''; } catch { return ''; } });
  const [checkN, setCheckN] = useState(0);
  useEffect(() => { ai<{ ok: boolean; model: string }>('status').then((r) => setAiStatus(r.ok ? `ready · ${r.model}` : 'no API key yet')).catch((e) => setAiStatus(`unavailable: ${e.message}`)); }, [checkN]);
  useEffect(() => { setDates(settings.examDates); setName(settings.studentName); setInternal(settings.internalMarks); setTarget(settings.targetPercent); }, [settings.examDates, settings.studentName, settings.internalMarks, settings.targetPercent]);

  return (
    <div className="page">
      <PageHeader index="10" title="Settings" meta={<>{platformName()}<br />AI: {aiStatus}</>} />
      <div className="grid">
        <div className="c-6 stack">
          <SectionHead index="A" title="Student" />
          <div className="field"><span className="label">First name</span><input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => saveSettings({ studentName: name.trim() })} /></div>
          <div className="grid" style={{ gap: 12 }}>
            <div className="c-6 field"><span className="label">Target %</span><input className="input" type="number" min={50} max={100} value={target} onChange={(e) => setTarget(Number(e.target.value))} onBlur={() => saveSettings({ targetPercent: target })} /></div>
            <div className="c-6 field"><span className="label">Expected internal marks (of 20)</span><input className="input" type="number" min={0} max={20} value={internal} onChange={(e) => setInternal(Number(e.target.value))} onBlur={() => saveSettings({ internalMarks: internal })} /></div>
          </div>
          <div className="field"><span className="label">Theme</span>
            <Seg options={[{ id: 'system', label: 'System' }, { id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]} value={settings.theme} onChange={(v) => saveSettings({ theme: v })} />
          </div>
          <div className="field"><span className="label">Subjects</span>
            <div className="chips">{subjects.map((s) => <button key={s.id} className={`chip ${settings.subjects.includes(s.id) ? 'on' : ''}`} onClick={() => saveSettings({ subjects: settings.subjects.includes(s.id) ? settings.subjects.filter((x) => x !== s.id) : [...settings.subjects, s.id] })}>{s.name}</button>)}</div>
          </div>
          <div className="grid" style={{ gap: 12 }}>
            <div className="c-6 field"><span className="label">Maths level</span>
              <Seg options={[{ id: 'standard', label: 'Standard (041)' }, { id: 'basic', label: 'Basic (241)' }]} value={settings.mathsLevel} onChange={(v) => saveSettings({ mathsLevel: v })} />
            </div>
            <div className="c-6 field"><span className="label">Second language</span>
              <select className="input" value={settings.secondLanguage} onChange={(e) => {
                const lang = e.target.value as Settings['secondLanguage'];
                // French has full content (papers, notes, tests), so choosing it adds it to the plan.
                const subs = lang === 'french' ? [...new Set([...settings.subjects, 'french'])] : settings.subjects.filter((x) => x !== 'french');
                saveSettings({ secondLanguage: lang, subjects: subs });
              }}>
                <option value="hindi">Hindi (A or B), 3 Mar 2027</option><option value="sanskrit">Sanskrit, 1 Mar 2027</option><option value="french">French (018), 6 Mar 2027</option><option value="none">Other / none</option>
              </select>
            </div>
          </div>
          <p className="xs muted">Maths Basic uses the same chapters and blueprint as Standard in this version, with easier question selection to follow. French has full content. Hindi and Sanskrit content isn't loaded yet; their exam dates are kept for planning.</p>
        </div>
        <div className="c-6 stack">
          <SectionHead index="B" title="Exam dates" right={<button className="btn link xs" onClick={() => setDates(examConfig.examDates)}>Reset to date sheet</button>} />
          {subjects.map((s) => (
            <div key={s.id} className="row between"><span>{s.name}</span><input className="input" style={{ maxWidth: 200 }} type="date" value={dates[s.id] ?? ''} onChange={(e) => setDates({ ...dates, [s.id]: e.target.value })} /></div>
          ))}
          <p className="xs muted">From {examConfig.source}.</p>
          <div className="row">
            <button className="btn" onClick={async () => { await saveSettings({ examDates: dates }); toast('Dates saved'); }}>Save dates</button>
            <button className="btn secondary" onClick={async () => { await saveSettings({ examDates: dates }); await generatePlan(); toast('Dates saved and plan rebuilt'); }}>Save &amp; rebuild plan</button>
          </div>
          {isNative() && (
            <div className="section" style={{ marginTop: 48 }}>
              <SectionHead index="C" title="AI examiner" />
              <div className="field"><span className="label">OpenAI API key</span>
                <input className="input" type="password" autoComplete="off" value={key} placeholder="sk-…" onChange={(e) => setKey(e.target.value)} />
              </div>
              <div className="row">
                <button className="btn" onClick={() => { setDeviceKey(key); setCheckN((n) => n + 1); toast(key.trim() ? 'Key saved on this phone' : 'Key removed'); }}>Save key</button>
              </div>
              <p className="xs muted">{hasBuiltInKey() ? 'A key is built into this app, so AI marking works out of the box (internet required). Only fill this in to use a different key.' : 'Needed for AI marking, explanations and the tutor (internet required).'} The key stays on this phone and is never included in backups.</p>
            </div>
          )}
          <div className="section" style={{ marginTop: 48 }}>
            <SectionHead index={isNative() ? 'D' : 'C'} title="Danger zone" />
            <button className="btn secondary" onClick={async () => { if (confirm('Delete ALL progress, tests, logs and plan on this device? Export a backup first.')) { await resetAll(); location.reload(); } }}>Reset all data</button>
          </div>
        </div>
      </div>
    </div>
  );
}
