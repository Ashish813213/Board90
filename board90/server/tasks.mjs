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

export const TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
const AUDIO_EXT = { 'audio/webm': 'webm', 'video/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'video/mp4': 'mp4',
  'audio/x-m4a': 'm4a', 'audio/m4a': 'm4a', 'audio/aac': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/flac': 'flac', 'audio/x-flac': 'flac' };

/** Speech -> text for voice doubts. `audio` is a data URL. `fetchImpl` lets the Android app bypass the native HTTP patch (multipart upload). */
export async function transcribeAudio(key, audio, fetchImpl = fetch) {
  const m = /^data:([^;,]+)[^,]*?;base64,(.+)$/s.exec(String(audio || ''));
  if (!m) throw new Error('No recording received');
  const mime = m[1].toLowerCase();
  const ext = AUDIO_EXT[mime];
  if (!ext) throw new Error(`This recording format (${mime}) can't be read. Use the Voice button in the app, or save the recording as m4a or mp3.`);
  const bytes = typeof Buffer !== 'undefined' ? Buffer.from(m[2], 'base64') : Uint8Array.from(atob(m[2]), (c) => c.charCodeAt(0));
  if (bytes.length > 24 * 1024 * 1024) throw new Error('Recording is too long. Keep voice doubts under 2 minutes.');
  const send = async (model) => {
    const fd = new FormData();
    fd.append('file', new Blob([bytes], { type: mime }), `doubt.${ext}`);
    fd.append('model', model);
    fd.append('prompt', 'A CBSE Class 10 student asking a study doubt about Maths, Science, Social Science or English. The student may mix Hindi and English.');
    return fetchImpl('https://api.openai.com/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: fd });
  };
  let r = await send(TRANSCRIBE_MODEL);
  if (!r.ok && (r.status === 400 || r.status === 404)) {
    const msg = await r.text();
    if (/model/i.test(msg)) r = await send('whisper-1');
    else throw new Error(`Transcription failed: ${msg.slice(0, 200)}`);
  }
  if (!r.ok) throw new Error(`Transcription failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  return { text: String(data.text || '').trim() };
}

const DOUBT_RULES = `
You are now the student's personal doubt solver. The student may send typed text, a transcribed voice note, and/or photos
(textbook page, worksheet, question paper, or their own handwritten working).
- First work out what is being asked. If a photo has several questions and the student did not say which one, solve the one that is circled/marked, otherwise ask which number (briefly) and solve the first.
- If the photo shows the student's own working, check it line by line and point out the exact first mistake before giving the correct method.
- Numerical / proof questions: solve step by step exactly as a CBSE answer should be written, with the formula, substitution, working, final answer with units, and a boxed or bold final answer.
- Concept doubts: explain simply, then one quick example, then the exact board-style 2-3 line answer the student can write.
- Theory answers (Science, SST, English): give value points as a short numbered list matching the marks usually awarded.
- If mode is "hint": DO NOT give the full solution. Give only the next step or a guiding hint plus one question that makes the student think. Offer the full solution on request.
- Reply in the student's language: English by default; if the student writes in Hindi or Hinglish, reply in simple Hinglish.
- If the image is unreadable or cut off, say exactly what is unclear and ask for a clearer photo. Never guess numbers you cannot read.
- If the doubt is outside the CBSE Class 10 2026-27 syllabus, say so in one line, then help briefly anyway if it is useful.
- Keep it focused: usually under 250 words, longer only for multi-step solutions. End with a one-line "Board tip:" when useful.
- French (CBSE 018, textbook Entre Jeunes X): explain grammar in simple English (or Hinglish if the student uses it),
  give the French answer with correct accents, the rule, and 2 short example sentences. For letters/messages, follow the CBSE
  format (place and date, salutation, body, formule finale, name; message box with date, time, addressee, signature).
- Never mention chapter ids in the answer. Put every formula inside $...$ or $$...$$ on one line.
Write the answer as plain markdown (not JSON). Then, on the very last line, add exactly:
<<<META {"subject":"maths|science|sst|english|other","chapterId":"<an id from the list, or empty>","followUps":["<2-3 short questions the student may ask next>"]}>>>`;

const META_RE = /<<<\s*META\s*(\{[\s\S]*?\})\s*>{0,3}\s*$/;
/** Split the tutor's reply into the markdown answer and its metadata trailer (keeps LaTeX backslashes intact). */
export function splitDoubtReply(raw) {
  const text = String(raw ?? '');
  const m = META_RE.exec(text);
  let meta = {};
  if (m) { try { meta = JSON.parse(m[1]); } catch { meta = {}; } }
  const answer = (m ? text.slice(0, m.index) : text).trim();
  return {
    answer: answer || 'Sorry, I could not work that out. Try rephrasing, or send a clearer photo.',
    subject: String(meta.subject || ''),
    chapterId: String(meta.chapterId || ''),
    followUps: (Array.isArray(meta.followUps) ? meta.followUps : []).map((x) => String(x).slice(0, 140)).filter(Boolean).slice(0, 3),
  };
}

/** JSON decoding turns LaTeX like \frac, \times, \neq, \boxed, \right into control characters. Put the backslashes back. */
export function repairLatex(s) {
  return String(s ?? '')
    .replace(/\f(?=rac|orall)/g, '\\f')
    .replace(/\t(?=imes|heta|ext|an\b|o\b|riangle|herefore)/g, '\\t')
    .replace(/\x08(?=oxed|eta|ar\b|egin|ig|ecause)/g, '\\b')
    .replace(/\r(?=ight|ho\b|m\b|angle)/g, '\\r')
    .replace(/\n(?=eq\b|e\b|abla|ot\b|u\b|mid|leq|geq)/g, '\\n');
}

/** Fixed tasks only, no free passthrough of prompts. `chat(messages, json)` does the call. */
export async function runTask(req, chat) {
  const { task, payload = {} } = req || {};
  if (task === 'doubt') {
    const turns = (Array.isArray(payload.turns) ? payload.turns : []).slice(-12);
    if (!turns.length) throw new Error('Ask something first');
    const lastUserIdx = turns.map((t) => t.role).lastIndexOf('user');
    const msgs = turns.map((t, i) => {
      if (t.role === 'assistant') return { role: 'assistant', content: clip(t.text, 4000) };
      const imgs = (Array.isArray(t.images) ? t.images : []).filter((u) => typeof u === 'string' && u.startsWith('data:image/')).slice(0, 4);
      // Only the latest question carries its photos; earlier photos are referenced, to keep each call small.
      const keepImages = i >= lastUserIdx - 2;
      let text = clip(t.text, 3000) || (imgs.length ? 'Please solve / explain what is in the photo.' : '');
      if (i === lastUserIdx) text += payload.mode === 'hint'
        ? '\n\n[HINT MODE: give only the next step or a hint and one guiding question. Do NOT solve it fully or state the final answer.]'
        : '\n\n[FULL MODE: explain fully.]';
      const note = !keepImages && imgs.length ? `\n(${imgs.length} photo(s) were attached earlier.)` : '';
      return keepImages && imgs.length
        ? { role: 'user', content: [{ type: 'text', text }, ...imgs.map((url) => ({ type: 'image_url', image_url: { url, detail: 'high' } }))] }
        : { role: 'user', content: text + note };
    });
    const ctx = [
      payload.mode === 'hint' ? 'Mode: hint (do not give the full solution).' : 'Mode: full explanation.',
      payload.subject ? `Student picked subject: ${clip(payload.subject, 40)}.` : '',
      payload.context ? `Context the student is looking at:\n${clip(payload.context, 3000)}` : '',
      `Chapters in the syllabus (id: title):\n${clip(payload.chapters, 7000)}`,
    ].filter(Boolean).join('\n\n');
    return splitDoubtReply(await chat([{ role: 'system', content: TUTOR + DOUBT_RULES + '\n\n' + ctx }, ...msgs], false));
  }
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
      { role: 'system', content: TUTOR + '\nYou are now a strict but fair CBSE examiner. Reply with JSON only.'
        + '\nFor French (018) answers follow the official CBSE French marking scheme: in letters, messages and free writing, minor'
        + ' spelling or accent slips are overlooked and at most 2 marks are deducted for grammar; any appropriate content is accepted'
        + ' ("Réponse libre"). In grammar items the exact verb form or word is required (wrong tense, auxiliary or agreement = no mark),'
        + ' but a missing accent alone does not lose the mark. Alternatives separated by "/" in the scheme are all correct.'
        + '\nFor "n au choix" / "any n" sets, each marking point stands for ONE correctly answered item: award point k when the student'
        + ' has at least k correct items from the whole set (check items not listed in the points against the model answer).' },
      { role: 'user', content },
    ], true);
    return { awarded: Array.isArray(out.awarded) ? out.awarded.filter(Number.isInteger) : [], feedback: repairLatex(out.feedback), tags: Array.isArray(out.tags) ? out.tags : [] };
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
