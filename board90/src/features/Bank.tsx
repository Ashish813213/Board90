import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { chapterById, chaptersOf, questionById, questionsOf, subjectById, subjects } from '../data/content';
import { paperKeyOf, sourceLabel } from '../engine/generator';
import { TYPE_LABEL, type QType } from '../data/types';
import { useApp } from '../app/store';
import { startAttempt } from '../data/actions';
import { Markdown } from '../components/Markdown';
import { QuestionCard } from '../components/QuestionView';
import { Chips, Empty, PageHeader, Seg, Sheet } from '../components/ui';
import type { Paper } from '../data/types';

export function Bank() {
  const { settings } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const initialChapter = params.get('chapter');
  const avail = subjects.filter((s) => settings.subjects.includes(s.id));
  const [sid, setSid] = useState(initialChapter ? chapterById.get(initialChapter)?.subjectId ?? avail[0].id : avail[0]?.id ?? 'maths');
  const [chapter, setChapter] = useState<string>(initialChapter ?? '');
  const [types, setTypes] = useState<QType[]>([]);
  const [marks, setMarks] = useState<string>('');
  const [year, setYear] = useState<string>('');
  const [flags, setFlags] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  const pool = useMemo(() => questionsOf(sid), [sid]);
  const years = useMemo(() => [...new Set(pool.map(paperKeyOf))].filter(Boolean)
    .sort((a, b) => (a.startsWith('sqp') ? 1 : 0) - (b.startsWith('sqp') ? 1 : 0) || b.localeCompare(a)), [pool]);
  const typeOpts = useMemo(() => [...new Set(pool.map((q) => q.type))].map((t) => ({ id: t, label: TYPE_LABEL[t] ?? t })), [pool]);
  const markOpts = useMemo(() => [...new Set(pool.map((q) => q.marks))].sort((a, b) => a - b), [pool]);

  const filtered = useMemo(() => {
    const s = text.toLowerCase().trim();
    return pool.filter((q) =>
      (!chapter || q.chapterId === chapter) && (!types.length || types.includes(q.type)) && (!marks || q.marks === Number(marks)) &&
      (!year || paperKeyOf(q) === year) &&
      (!flags.includes('syllabus') || q.inSyllabus) && (!flags.includes('competency') || q.competency) &&
      (!flags.includes('repeat') || (q.repeatCount ?? 1) >= 2) && (!flags.includes('hard') || q.difficulty === 3) &&
      (!s || q.stem.toLowerCase().includes(s) || q.topic.toLowerCase().includes(s)),
    ).sort((a, b) => (b.source.year ?? 0) - (a.source.year ?? 0) || (a.source.number ?? 0) - (b.source.number ?? 0));
  }, [pool, chapter, types, marks, year, flags, text]);

  const shown = filtered.slice(0, 300);
  const q = open ? questionById.get(open) : null;
  const pickedMarks = picked.reduce((a, id) => a + (questionById.get(id)?.marks ?? 0), 0);

  return (
    <div className="page">
      <PageHeader index="03" title="Question bank" meta={<>{pool.length} questions · {years.length} papers<br />{filtered.length} match</>} />
      <div className="stack no-print" style={{ marginBottom: 32 }}>
        <div className="row between">
          <Seg options={avail.map((s) => ({ id: s.id, label: s.name.replace(' & Literature', '').replace('Mathematics Standard', 'Maths') }))} value={sid}
            onChange={(v) => { setSid(v); setChapter(''); setTypes([]); setMarks(''); setYear(''); }} />
          <input className="input" style={{ maxWidth: 320 }} placeholder="Search text or topic" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="grid" style={{ gap: 16 }}>
          <div className="c-6 field"><span className="label">Chapter</span>
            <select className="input" value={chapter} onChange={(e) => setChapter(e.target.value)}>
              <option value="">All chapters</option>
              {chaptersOf(sid).map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </div>
          <div className="c-3 field"><span className="label">Marks</span>
            <select className="input" value={marks} onChange={(e) => setMarks(e.target.value)}><option value="">Any</option>{markOpts.map((m) => <option key={m}>{m}</option>)}</select>
          </div>
          <div className="c-3 field"><span className="label">Year</span>
            <select className="input" value={year} onChange={(e) => setYear(e.target.value)}><option value="">Any</option>{years.map((y) => <option key={y} value={y}>{y.startsWith('sqp') ? `Sample paper ${y.slice(3).replace('_', '-')}` : y}</option>)}</select>
          </div>
        </div>
        <Chips options={typeOpts} value={types} onChange={setTypes} multi />
        <Chips options={[{ id: 'syllabus', label: 'In 2026-27 syllabus' }, { id: 'repeat', label: 'Asked ≥ 2 times' }, { id: 'competency', label: 'Competency' }, { id: 'hard', label: 'Hard' }]} value={flags} onChange={setFlags} multi />
      </div>

      {picked.length > 0 && (
        <div className="callout row between no-print" style={{ marginBottom: 24 }}>
          <span><strong>{picked.length}</strong> selected · {pickedMarks} marks</span>
          <span className="row">
            <button className="btn small" onClick={async () => {
              const qs = picked.map((id) => questionById.get(id)!).sort((a, b) => a.marks - b.marks);
              const paper: Paper = { id: `custom-${Date.now()}`, subjectId: sid, kind: 'mixed', title: `Custom test · ${subjectById.get(sid)?.name}`, durationMin: Math.max(10, Math.round(pickedMarks * 2.25)), createdAt: Date.now(), sections: [{ label: 'A', title: 'Custom selection', questionIds: qs.map((x) => x.id) }] };
              const a = await startAttempt(paper);
              nav(`/exam/${a.id}`);
            }}>Start custom test</button>
            <button className="btn small secondary" onClick={() => setPicked([])}>Clear</button>
          </span>
        </div>
      )}

      {!filtered.length ? <Empty>No questions match these filters.</Empty> : (
        <div className="scroll-x">
          <table className="data">
            <thead><tr><th style={{ width: 28 }}></th><th>Question</th><th>Chapter</th><th>Type</th><th className="n">Marks</th><th className="n">Year</th></tr></thead>
            <tbody>
              {shown.map((x) => (
                <tr key={x.id} className="click" onClick={() => setOpen(x.id)}>
                  <td onClick={(e) => e.stopPropagation()}>
                    <label className="check"><input type="checkbox" aria-label="Select for custom test" checked={picked.includes(x.id)} onChange={() => setPicked(picked.includes(x.id) ? picked.filter((p) => p !== x.id) : [...picked, x.id])} /></label>
                  </td>
                  <td style={{ maxWidth: 520 }}>
                    <Markdown inline text={x.stem.split('\n')[0].slice(0, 180) + (x.stem.length > 180 ? '…' : '')} />
                    {((x.repeatCount ?? 1) > 1 || !x.inSyllabus) && <div className="xs" style={{ marginTop: 4 }}>{(x.repeatCount ?? 1) > 1 && <span className="tag accent">Asked {x.repeatCount}×</span>} {!x.inSyllabus && <span className="tag">Off-syllabus</span>}</div>}
                  </td>
                  <td className="small ink2">{x.chapterId ? chapterById.get(x.chapterId)?.title : '—'}</td>
                  <td className="small nowrap">{TYPE_LABEL[x.type] ?? x.type}</td>
                  <td className="n">{x.marks}</td>
                  <td className="n">{x.source.kind === 'sqp' ? `SQP ${x.source.session}` : x.source.year}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > shown.length && <p className="small muted" style={{ marginTop: 12 }}>Showing first {shown.length}. Narrow the filters to see more.</p>}
        </div>
      )}

      <Sheet open={!!q} onClose={() => setOpen(null)} title={q ? `${subjectById.get(q.subjectId)?.name} · ${sourceLabel(q)} · Q${q.source.number}` : ''}>
        {q && <QuestionCard q={q} showSolution />}
      </Sheet>
    </div>
  );
}
