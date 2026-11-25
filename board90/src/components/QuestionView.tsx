import type { Question } from '../data/types';
import { TYPE_LABEL } from '../data/types';
import { chapterById } from '../data/content';
import { Markdown } from './Markdown';

export function QMeta({ q }: { q: Question }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      <span className="tag">{TYPE_LABEL[q.type] ?? q.type}</span>
      <span className="tag">{q.marks} {q.marks === 1 ? 'mark' : 'marks'}</span>
      {q.source.year && <span className="tag">{q.source.kind === 'pyq' ? 'Board' : q.source.kind} {q.source.year}</span>}
      {q.competency && <span className="tag">Competency</span>}
      {(q.repeatCount ?? 1) > 1 && <span className="tag accent">Asked {q.repeatCount}×</span>}
      {!q.inSyllabus && <span className="tag accent">Off-syllabus</span>}
    </span>
  );
}

export function QuestionBody({ q, alt = false }: { q: Question; alt?: boolean }) {
  const stem = alt && q.alternative ? q.alternative.stem : q.stem;
  return (
    <div>
      <Markdown text={stem} />
      {q.figure && !alt && <div className="figure"><span className="label">Figure</span><br />{<Markdown inline text={q.figure} />}</div>}
    </div>
  );
}

export function Solution({ q, alt = false }: { q: Question; alt?: boolean }) {
  const ans = alt && q.alternative ? q.alternative.modelAnswer : q.modelAnswer;
  const points = alt && q.alternative?.markingPoints?.length ? q.alternative.markingPoints : q.markingScheme.points;
  const opts = alt && q.alternative ? q.alternative.options : q.options;
  const correct = alt && q.alternative ? q.alternative.correctOption : q.correctOption;
  return (
    <div className="stack">
      {opts && correct !== null && correct !== undefined && (
        <p><span className="label">Correct option</span><br /><strong>({String.fromCharCode(97 + correct)})</strong> <Markdown inline text={opts[correct] ?? ''} /></p>
      )}
      <div><div className="label" style={{ marginBottom: 8 }}>Model answer</div><Markdown text={ans} /></div>
      {points.length > 1 && (
        <div>
          <div className="label" style={{ marginBottom: 8 }}>Marking scheme</div>
          <ul className="list">
            {points.map((p, i) => <li key={i} className="point"><Markdown inline text={p.text} /><span className="num right small">{p.marks}</span></li>)}
          </ul>
        </div>
      )}
      {q.commonMistakes?.length > 0 && (
        <div className="callout"><div className="label">Common mistakes</div><ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{q.commonMistakes.map((m, i) => <li key={i}><Markdown inline text={m} /></li>)}</ul></div>
      )}
    </div>
  );
}

export function QuestionCard({ q, showSolution }: { q: Question; showSolution?: boolean }) {
  return (
    <div className="stack">
      <div className="row between"><QMeta q={q} /><span className="xs muted">{q.chapterId ? chapterById.get(q.chapterId)?.title : '—'}</span></div>
      <QuestionBody q={q} />
      {q.options && (
        <ol type="a" style={{ paddingLeft: 22, margin: 0 }}>{q.options.map((o, i) => <li key={i}><Markdown inline text={o} /></li>)}</ol>
      )}
      {q.alternative && (
        <div><div className="label">Or</div><QuestionBody q={q} alt />
          {q.alternative.options?.length > 0 && <ol type="a" style={{ paddingLeft: 22 }}>{q.alternative.options.map((o, i) => <li key={i}><Markdown inline text={o} /></li>)}</ol>}
        </div>
      )}
      {showSolution && <><hr /><Solution q={q} />{q.alternative && <><hr /><div className="label">Solution to the OR question</div><Solution q={q} alt /></>}</>}
    </div>
  );
}
