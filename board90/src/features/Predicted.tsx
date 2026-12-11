import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { blueprints, chapterById, chapters, questionById, questions, subjectById, subjects } from '../data/content';
import { startAttempt } from '../data/actions';
import { generatePaper } from '../engine/generator';
import { useApp } from '../app/store';
import { useAttempts, useMastery } from '../app/hooks';
import { Markdown } from '../components/Markdown';
import { Empty, PageHeader, SectionHead, Seg, pct } from '../components/ui';
import { recentQuestionIds } from './Tests';
import type { Paper } from '../data/types';

export function Predicted() {
  const { settings, toast } = useApp();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const mastery = useMastery();
  const attempts = useAttempts();
  const avail = subjects.filter((s) => settings.subjects.includes(s.id));
  const [sid, setSid] = useState(params.get('subject') ?? avail[0]?.id ?? 'maths');
  const papers = useLiveQuery(() => db.papers.where('subjectId').equals(sid).filter((p) => p.kind === 'predicted').reverse().sortBy('createdAt'), [sid], [] as Paper[]);
  const [selected, setSelected] = useState<string | null>(null);
  const current = papers.find((p) => p.id === selected) ?? papers[0];
  const subj = subjectById.get(sid)!;
  const bp = blueprints.get(subj.blueprintId)!;

  const generate = async () => {
    const exclude = await recentQuestionIds(30);
    const r = generatePaper({ subject: subj, blueprint: bp, chapters, pool: questions, mastery, exclude, kind: 'predicted', currentYear: 2027 });
    const n = papers.length + 1;
    r.paper.title = `Predicted paper ${n} · ${subj.name}`;
    await db.papers.put(r.paper);
    setSelected(r.paper.id);
    toast(r.missing.length ? `Generated with ${r.missing.length} unfilled slots (${r.totalMarks} marks).` : `Generated: ${r.totalMarks} marks, blueprint-exact.`);
  };

  return (
    <div className="page">
      <PageHeader index="05" title="Predicted papers" meta={<>Built to the CBSE blueprint<br />{bp.totalMarks} marks · {bp.durationMin} min</>} />
      <div className="row between no-print" style={{ marginBottom: 32 }}>
        <Seg options={avail.map((s) => ({ id: s.id, label: s.name.replace(' & Literature', '').replace('Mathematics Standard', 'Maths') }))} value={sid} onChange={(v) => { setSid(v); setSelected(null); }} />
        <button className="btn" onClick={generate}>Generate new predicted paper</button>
      </div>
      <div className="grid">
        <div className="c-3">
          <SectionHead title="Your papers" />
          {!papers.length ? <Empty>None yet. Generate one; a fresh paper every 1–2 weeks is ideal.</Empty> : (
            <ul className="list">
              {papers.map((p) => {
                const a = attempts.filter((x) => x.paperId === p.id && x.status === 'marked');
                return (
                  <li key={p.id}>
                    <button className="btn link" style={{ textDecoration: current?.id === p.id ? 'underline' : 'none', fontWeight: current?.id === p.id ? 700 : 500 }} onClick={() => setSelected(p.id)}>{p.title.replace(` · ${subj.name}`, '')}</button>
                    <div className="xs muted">{new Date(p.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}{a.length ? ` · scored ${pct((a[0].score ?? 0) / (a[0].maxScore || 1))}` : ''}</div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
        <div className="c-9">
          {current ? (
            <>
              <div className="row between" style={{ marginBottom: 24 }}>
                <h2>{current.title}</h2>
                <div className="row">
                  <Link className="btn secondary" to={`/print/${current.id}`}>Print</Link>
                  <button className="btn" onClick={async () => { const a = await startAttempt(current); nav(`/exam/${a.id}`); }}>Attempt in exam mode</button>
                </div>
              </div>
              <p className="small muted" style={{ maxWidth: '68ch' }}>
                Each question was picked by weighing how often its chapter is examined, how long since it was last asked, the unit's blueprint weightage, and your own mastery.
                The reason is shown beside each question.
              </p>
              {current.sections.map((s) => (
                <div key={s.label} className="section" style={{ marginTop: 40 }}>
                  <SectionHead index={s.label} title={s.title} right={`${s.questionIds.reduce((a, id) => a + (questionById.get(id)?.marks ?? 0), 0)} marks`} />
                  <table className="data">
                    <tbody>
                      {s.questionIds.map((id) => {
                        const q = questionById.get(id);
                        if (!q) return null;
                        return (
                          <tr key={id}>
                            <td style={{ width: '55%' }}><Markdown inline text={q.stem.split('\n')[0].slice(0, 160)} /><div className="xs muted">{chapterById.get(q.chapterId ?? '')?.title} · from {q.source.kind === 'sqp' ? `sample paper ${q.source.session}` : q.source.year}</div></td>
                            <td className="small ink2">{current.rationale?.[id]?.split(': ').slice(1).join(': ')}</td>
                            <td className="n">{q.marks}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </>
          ) : <Empty>Generate a predicted paper to see it here.</Empty>}
        </div>
      </div>
    </div>
  );
}
