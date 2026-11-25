import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../data/db';
import { questionById, questions, subjectById } from '../data/content';
import { pyqPaper } from '../engine/generator';
import { Markdown } from '../components/Markdown';
import { Solution } from '../components/QuestionView';
import { Empty } from '../components/ui';
import { printPage } from '../lib/platform';

/** CBSE-style printable paper (black only, marks in the right margin). */
export function PrintPaper() {
  const { paperId = '' } = useParams();
  const nav = useNavigate();
  const [answers, setAnswers] = useState(false);
  const stored = useLiveQuery(() => db.papers.get(paperId), [paperId]);
  let paper = stored;
  if (!paper && paperId.startsWith('pyq-')) {
    const [, sid, year] = paperId.split('-');
    const s = subjectById.get(sid);
    if (s) paper = pyqPaper(s, Number(year), questions);
  }
  if (!paper) return <div className="page"><Empty>Paper not found.</Empty></div>;
  const subj = subjectById.get(paper.subjectId);
  const all = paper.sections.flatMap((s) => s.questionIds);
  const total = all.reduce((a, id) => a + (questionById.get(id)?.marks ?? 0), 0);
  let n = 0;
  return (
    <div className="page exam-print" style={{ maxWidth: 900 }}>
      <div className="row between no-print" style={{ marginBottom: 32 }}>
        <button className="btn link" onClick={() => nav(-1)}>← Back</button>
        <div className="row">
          <label className="check small"><input type="checkbox" checked={answers} onChange={(e) => setAnswers(e.target.checked)} /> Include answers &amp; marking scheme</label>
          <button className="btn" onClick={() => printPage(`${paper!.title}.pdf`)}>Print / Save PDF</button>
        </div>
      </div>
      <div className="head" style={{ textAlign: 'center', borderBottom: '2px solid var(--rule-strong)', paddingBottom: 12, marginBottom: 16 }}>
        <div className="label">Board90 · CBSE Class X practice paper</div>
        <h2 style={{ marginTop: 8 }}>{subj?.name} ({subj?.code})</h2>
        <div className="small">{paper.title}</div>
        <div className="row between small" style={{ marginTop: 12 }}><span>Time allowed: {Math.floor(paper.durationMin / 60) ? `${Math.floor(paper.durationMin / 60)} hours ` : ''}{paper.durationMin % 60 ? `${paper.durationMin % 60} min` : ''}</span><span>Maximum marks: {total}</span></div>
      </div>
      <div className="instructions small">
        <strong>General instructions:</strong> This paper has {all.length} questions in {paper.sections.length} sections. All questions are compulsory. Internal choices are marked OR; attempt only one of the alternatives.
      </div>
      {paper.sections.map((s) => (
        <div key={s.label}>
          <h2 style={{ fontSize: 16, textAlign: 'center', borderTop: '1px solid var(--rule-strong)', borderBottom: '1px solid var(--rule-strong)', padding: '6px 0', margin: '24px 0 16px', letterSpacing: '.1em', textTransform: 'uppercase' }}>Section {s.label}</h2>
          {s.questionIds.map((id) => {
            const q = questionById.get(id);
            if (!q) return null;
            n++;
            return (
              <div key={id} className="q" style={{ display: 'grid', gridTemplateColumns: '32px minmax(0,1fr) 44px', gap: 8, marginBottom: 18, breakInside: 'avoid' }}>
                <strong>{n}.</strong>
                <div>
                  <Markdown text={q.stem} />
                  {q.figure && <div className="figure"><em>Figure:</em> <Markdown inline text={q.figure} /></div>}
                  {q.options && <div className="small" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 4 }}>{q.options.map((o, i) => <span key={i}>({String.fromCharCode(97 + i)}) <Markdown inline text={o} /></span>)}</div>}
                  {q.alternative && <><p style={{ textAlign: 'center', fontWeight: 700, margin: '8px 0' }}>OR</p><Markdown text={q.alternative.stem} />
                    {q.alternative.options?.length > 0 && <div className="small">{q.alternative.options.map((o, i) => <span key={i} style={{ marginRight: 16 }}>({String.fromCharCode(97 + i)}) <Markdown inline text={o} /></span>)}</div>}</>}
                  {answers && <div style={{ marginTop: 8, paddingLeft: 12, borderLeft: '1px solid var(--rule)' }}><Solution q={q} /></div>}
                </div>
                <span className="marks right num" style={{ fontWeight: 600 }}>{q.marks}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
