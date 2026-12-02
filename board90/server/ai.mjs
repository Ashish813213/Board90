// Server-side AI helper (used by the Vite dev server, the local web server and Electron main).
// The OpenAI key is read here and never sent to the renderer / browser bundle.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODEL, openaiChat, runTask, transcribeAudio } from './tasks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const MODEL = process.env.BOARD90_MODEL || DEFAULT_MODEL;

function readKey() {
  for (const n of ['OPENAI_API_KEY', 'OPEN_API', 'OPENAI_KEY']) if (process.env[n]) return process.env[n].trim();
  const candidates = [
    process.env.BOARD90_ENV,
    path.join(here, '..', '.env'),
    path.join(here, '..', '..', '.env'),
    path.join(process.cwd(), '.env'),
  ].filter(Boolean);
  for (const f of candidates) {
    try {
      for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
        const i = line.indexOf('=');
        if (i > 0 && !line.trim().startsWith('#') && line.slice(0, i).toUpperCase().includes('OPEN'))
          return line.slice(i + 1).trim().replace(/^['"]|['"]$/g, '');
      }
    } catch { /* try next */ }
  }
  return null;
}

async function chat(messages, json = false) {
  const key = readKey();
  if (!key) throw new Error('AI is not configured: add OPENAI_API_KEY to .env');
  return openaiChat(key, MODEL, messages, json);
}

/** Fixed tasks only, no free passthrough of prompts. */
export async function handleAI(req) {
  if (req?.task === 'status') return { ok: !!readKey(), model: MODEL };
  if (req?.task === 'transcribe') {
    const key = readKey();
    if (!key) throw new Error('AI is not configured: add OPENAI_API_KEY to .env');
    return transcribeAudio(key, req.payload?.audio);
  }
  return runTask(req, chat);
}
