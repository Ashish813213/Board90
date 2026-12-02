# Board90: CBSE Class 10 exam prep (target 90%+)

An offline-first study app, available as an Electron desktop app and a web app from one codebase. It is built from 39 solved CBSE board papers (2014–2024) and the 2026-27 syllabus and date sheet.

| # | Screen | What it does |
|---|---|---|
| 01 | Today | Projected board %, days to the next exam, today's plan tasks, weakest chapters, chapters due for revision, streak |
| 02 | Notes | 79 chapter notes: concepts, formulas, diagrams, common mistakes, PYQ hotlist, last-night revision. Includes a last-night mode and an AI tutor |
| 03 | Question bank | About 1,040 past questions with model answers and step-wise marking schemes. Filters, plus custom tests from a selection |
| 04 | Tests | Chapter tests, mixed revision tests, blueprint-exact full mocks and real past papers. Timed exam mode, self/parent/AI marking, mistake tags, CBSE-style printing |
| 05 | Predicted papers | Blueprint-exact papers weighted by chapter frequency, years since last asked, unit weightage and your weak chapters. Each question shows why it was picked |
| 06 | Paper analysis | Chapter × year marks heat map, overdue chapters, repeated questions, question-type mix. Your own losses by reason, chapter and type, plus "easy to recover" marks |
| 07 | Growth & reports | Projected score trend, test scores over time, mastery map, mistake trend, printable weekly report, study log, CSV export |
| 08 | Study plan | Planned backwards from the exam dates within your daily minutes. Phases, spaced revision, weekend mocks, buffer days, replan with a diff of what changed |
| 09 | Parent | PIN-protected marking, results, study hours, backup and restore |
| 10 | Settings | Exam dates, subjects, theme, target, internal marks, AI status |
| 11 | Ask a doubt | AI doubt solver: typed, photo or voice questions, hint or full explanation, linked chapter and similar board questions |

## Run it

```bash
npm install
npm run dev            # web app at http://localhost:5173 (AI works via the dev server)
npm run electron:dev   # desktop app with hot reload
npm run electron       # desktop app from a production build
npm run build && npm run serve   # production web build + AI endpoint at http://localhost:4173 (add -- --lan for other devices)
npm run dist           # Windows installer in release/
npm test               # engine unit tests
```

**AI key:** put `OPENAI_API_KEY=...` in `../.env` or `board90/.env`. The key is only read server-side (Vite dev server, `server/serve.mjs`, or the Electron main process) and is never bundled into the browser code. For the installed desktop app, put the `.env` in `%APPDATA%/Board90/`. The model defaults to `gpt-5.4-mini`; override it with `BOARD90_MODEL`.

## Ask a doubt (11)

An AI doubt solver, on its own screen and behind the floating **Ask a doubt** button on every screen except during an exam.

**Three ways to ask:**
- **Type it:** English, Hindi or Hinglish.
- **Photo:** a textbook question, a worksheet, or the student's own working. Up to 4 photos. The tutor finds the first mistake.
- **Voice:** record up to 2 minutes. The app transcribes it so the student can check the words before sending.

**Two modes:**
- **Explain:** a full, CBSE-style step-by-step answer.
- **Hint only:** just the next step and a guiding question.

**Each answer comes with:**
- the chapter it belongs to, linking to its notes and to "Practise this chapter";
- 2–3 suggested follow-up questions;
- the most similar past board questions from the question bank, with model answers.

**Shortcuts:** chapter notes → **Ask a doubt** and result → **Ask a doubt about this question** open it with that chapter or question as context.

**Saved:** doubts are stored on the device (Dexie table `doubts`) and included in backups.

**Voice on each platform:**
| Where | How voice works |
|---|---|
| Android app, desktop app, `localhost` | Live microphone recording |
| Plain-http LAN address | Opens the phone's own recorder (browsers block the mic on non-https pages). m4a, mp3, webm, ogg and wav all work |

**Transcription model:** `gpt-4o-mini-transcribe`, falling back to `whisper-1`.

## Share on your home Wi-Fi (LAN)

```bash
npm run lan            # build + serve on all network interfaces, port 4173
```

You can also double-click `start-lan.cmd`. The console prints the address to open on other devices, for example `http://192.168.29.196:4173`.

- **Firewall (once):** right-click `allow-lan-firewall.cmd` → Run as administrator. It opens port 4173 to devices on your local network only.
- **AI marking:** this works on every device. The requests go through this PC, so the OpenAI key stays on the PC.
- **Progress:** each device and browser keeps its own progress. Use Parent → Backup/Restore to move it.
- **PC must stay on:** keep the PC and the console window open while others use the app.

## Android app

```bash
npm run apk            # signed APK -> release/Board90-<version>.apk
```

- **Toolchain:** JDK 21 plus Android SDK 35. The script uses `JAVA_HOME`/`ANDROID_HOME`, or the portable copies in `~/.board90-toolchain`.
- **Runs offline:** everything works on the phone without a server. Content is bundled and progress is saved on the phone.
- **AI marking:** this needs internet and an OpenAI key, typed once into Settings → AI examiner. The key stays on that phone and is never put in backups. The phone calls OpenAI directly.
- **Signing key:** `signing/` holds the release key and its password. **Keep a copy.** Every future update must be signed with this same key, or Android will refuse to install it over the old app.
- **Updates:** before rebuilding, raise `versionCode` in `android/app/build.gradle` and `version` in `package.json`. Then send the new APK; it installs over the old one and keeps the progress.

## Marking

Students never mark their own answers. Each written answer is typed in, or written on paper and photographed (up to 4 photos per question). On submit, the AI examiner marks every answer against the CBSE marking scheme, step by step. The result page then shows:

- the marks;
- the examiner's feedback;
- which value points were earned;
- the correct answer, formatted.

MCQs are marked automatically. A parent can still re-mark a test by hand from the Parent screen.

**Where progress lives:** IndexedDB, on the device only. Use Parent → Backup, or Growth → Export, to copy data between the browser and the desktop app or to keep a safety copy.

## Content pipeline

```bash
npm run extract                       # PDFs in ../CBSE_PYQs -> content/questions/<subject>/<year>.json (vision + JSON schema)
py -I scripts/retag_syllabus.py       # re-check every question against the 2026-27 syllabus deletions
npm run notes                         # content/notes/<subject>/<chapter>.json from the syllabus + PYQ evidence
```

To add a new paper (for example the 2026-27 sample paper), save it as `../CBSE_PYQs/<Maths|Science|SST|English>_PYQs_<year>.pdf` and run `npm run extract -- maths --years 2026`. Then run `npm run notes -- maths --force` to refresh the notes. The app picks up the new files at the next build or dev reload.

The blueprints are in `content/blueprints/*.json` and follow the 2024 board-paper instructions. Check them against the 2026-27 sample question papers when CBSE releases them. Exam dates in `content/config.json` come from the CBSE date sheet of 06.11.2026.

## Known limits
- Second-language (Hindi/Sanskrit) content is not loaded yet. Its exam date is kept for planning.
- Maths Basic uses the Standard question pool.
- Figures from the papers are stored as precise text descriptions, not images.
