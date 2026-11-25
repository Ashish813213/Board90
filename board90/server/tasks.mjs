// AI task prompts shared by the server (Vite dev, serve.mjs, Electron) and the Android app.
// Pure ESM, no Node imports, so it can be bundled into the browser build too.
export const DEFAULT_MODEL = 'gpt-5.4-mini';

const TUTOR = `You are a calm, precise CBSE Class 10 tutor. The student is aiming for 90%+.
Answer in short markdown. Write maths in LaTeX between $...$ or $$...$$. Always tie advice to how CBSE awards marks
(value points, steps, units, diagrams, keywords). Never invent syllabus content outside the CBSE 2026-27 syllabus.`;

const clip = (s, n = 4000) => String(s ?? '').slice(0, n);

/** One OpenAI chat-completions call. */
export async function openaiChat(key, model, messages, json = false) {
  const r = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, reasoning_effort: 'low', max_completion_tokens: 6000,
      ...(json ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!r.ok) throw new Error(`OpenAI ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const data = await r.json();
  const txt = data.choices?.[0]?.message?.content ?? '';
  return json ? JSON.parse(txt) : txt;
}

/** Fixed tasks only, no free passthrough of prompts. `chat(messages, json)` does the call. */
export async function runTask(req, chat) {
  const { task, payload = {} } = req || {};
  if (task === 'explain') {
    const text = await chat([
      { role: 'system', content: TUTOR },
      { role: 'user', content: `Question (${payload.marks} marks):\n${clip(payload.stem)}\n\nModel answer:\n${clip(payload.modelAnswer)}\n\nStudent's answer/attempt:\n${clip(payload.studentAnswer || '(not provided)')}\n\nMistake tags chosen: ${clip(payload.tags, 200)}\n\nExplain where the marks were lost and exactly how to write it to get full marks next time. Then give one similar practice question (no solution).` },
    ]);
    return { text };
  }
  if (task === 'grade') {
    const points = (payload.points || []).map((p, i) => `${i}. [${p.marks}] ${clip(p.text, 400)}`).join('\n');
    const images = (Array.isArray(payload.images) ? payload.images : []).filter((u) => typeof u === 'string' && u.startsWith('data:image/')).slice(0, 4);
    const typed = String(payload.studentAnswer ?? '').trim();
    const answerNote = images.length
      ? `The student's handwritten answer is in the attached photo(s)${typed ? ', plus this typed text' : ''}. Read the handwriting carefully. Ignore work that clearly belongs to a different question. If the photos are unreadable or do not answer this question, award nothing and say so in the feedback.`
      : 'The student typed this answer.';
    const text = `Question (${payload.marks} marks):\n${clip(payload.stem)}\n\nMarking scheme value points (index. [marks] text):\n${points}\n\nModel answer:\n${clip(payload.modelAnswer)}\n\n${answerNote}\nStudent answer:\n${clip(typed || (images.length ? '(see photos)' : '(blank)'), 6000)}\n\nAward a value point only if the answer really contains it (equivalent correct methods count, as in CBSE marking). A correct final answer with no working does not earn the method points.\nReturn JSON {"awarded":[indices of value points fully earned],"feedback":"2-4 sentences: what earned marks, what was missing","tags":[subset of "concept","calculation","silly","incomplete_steps","presentation","misread"]}`;
    const content = images.length
      ? [{ type: 'text', text }, ...images.map((url) => ({ type: 'image_url', image_url: { url, detail: 'high' } }))]
      : text;
    const out = await chat([
      { role: 'system', content: TUTOR + '\nYou are now a strict but fair CBSE examiner. Reply with JSON only.' },
      { role: 'user', content },
    ], true);
    return { awarded: Array.isArray(out.awarded) ? out.awarded.filter(Number.isInteger) : [], feedback: String(out.feedback || ''), tags: Array.isArray(out.tags) ? out.tags : [] };
  }
  if (task === 'tutor') {
    const text = await chat([
      { role: 'system', content: TUTOR },
      { role: 'user', content: `Context: ${clip(payload.context, 6000)}\n\nStudent asks: ${clip(payload.question, 1500)}` },
    ]);
    return { text };
  }
  throw new Error('Unknown AI task');
}
