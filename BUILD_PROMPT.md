# Build Prompt: "Board90", a CBSE Class 10 Exam Prep App

> Design direction: **Swiss / Editorial** fused with **Minimalist**.
> Targets: **Electron desktop app** + **web app**, one shared codebase, desktop-first (1366px and wider).

---

## 1. Role & objective

You are a senior full-stack engineer and product designer. Build a production-quality, offline-first study app (a small LMS) for **one CBSE Class 10 student**, with a parent/mentor view. The single goal of the product: **reach 90%+ in the 2027 CBSE Class 10 board exams** (about 72/80 in each theory paper, plus about 18–20/20 internal).

Every feature must reduce one of three kinds of mark loss:
1. **Knowledge gaps:** weak chapters/topics.
2. **Execution errors:** silly mistakes, missing steps, poor presentation against the marking scheme.
3. **Time pressure:** not finishing a 3-hour paper.

Do not build anything that does not serve one of these.

---

## 2. Tech stack (fixed)

| Layer | Choice |
|---|---|
| Language | TypeScript (strict) |
| UI | React 18 + Vite |
| Routing | React Router (hash router, so it works under Electron `file://`) |
| State | Zustand (UI state) + Dexie live queries (data) |
| Storage | **IndexedDB via Dexie** (identical in Electron and browser). No backend in v1. |
| Styling | Plain CSS with CSS custom properties (design tokens) + CSS Modules. **No Tailwind, no component library.** |
| Maths | KaTeX for formulas (`$...$` inline, `$$...$$` block) |
| Charts | Hand-built SVG components (no chart library), styled to the design system |
| Desktop | Electron (latest stable), `contextIsolation: true`, `nodeIntegration: false`, packaged with electron-builder (Windows NSIS installer) |
| Print | Print stylesheets plus `window.print()` / Electron `printToPDF` for exam-style paper printouts |
| Tests | Vitest for logic (scoring, mastery, planner, paper generator) |

### Repository layout
```
board90/
  content/                 # generated study content (JSON), read-only at runtime
    syllabus/<subject>.json
    questions/<subject>/<year>.json
    notes/<subject>/<chapter-id>.json
    analysis/<subject>.json
    blueprints/<subject>.json
  papers/                  # source PDFs (not bundled)
  src/
    app/                   # routes, layout shell
    design/                # tokens.css, typography.css, grid.css, print.css
    components/            # primitives (see §6)
    features/
      dashboard/ notes/ bank/ tests/ predicted/ analysis/ growth/ plan/ parent/ settings/
    data/                  # Dexie schema, content loader, repositories
    engine/                # pure logic: scoring, mastery, planner, generator, projection
  electron/                # main.ts, preload.ts
```

Content JSON is bundled at build time (`import.meta.glob`) and seeded into Dexie on first run or when its version changes. User data (attempts, plans, settings) never gets overwritten by a content update.

---

## 3. Exam structure (encode as `blueprints/*.json`, not hard-coded)

All theory papers: 80 marks, 180 minutes. Internal choice exists in some 2, 3 and 5-mark questions.

**Maths Standard (041), 38 questions:** A: 20×1 (18 MCQ + 2 Assertion-Reason) · B: 5×2 · C: 6×3 · D: 4×5 · E: 3×4 case study.
Units: Number Systems 6, Algebra 20, Coordinate Geometry 6, Geometry 15, Trigonometry 12, Mensuration 10, Statistics & Probability 11.

**Science (086), 39 questions:** A: 20×1 (16 MCQ + 4 A-R) · B: 6×2 · C: 7×3 · D: 3×5 · E: 3×4 case study.
Units: Chemical Substances 25, World of Living 25, Natural Phenomena 12, Effects of Current 13, Natural Resources 5.

**Social Science (087), 38 questions:** A: 20×1 · B: 4×2 · C: 5×3 · D: 4×5 · E: 3×4 source/case · F: Map 5 (History 2 + Geography 3).
Parts: History 20, Geography 20, Political Science 20, Economics 20.

**English Language & Literature (184):** Reading 20 · Grammar 10 + Writing 10 · Literature 40.

Blueprints must be editable data, because CBSE revises them yearly. Settings let the user choose **Maths Standard/Basic** and the **second language** (adds a blueprint slot).

---

## 4. Data model (Dexie tables)

```ts
Subject      { id, name, code, blueprintId, colorIndex }
Chapter      { id, subjectId, unit, number, title, weightage, inSyllabus: boolean }
Topic        { id, chapterId, title }
Question     {
  id, subjectId, chapterId, topicIds[], source: { kind: 'pyq'|'sqp'|'predicted'|'custom', year?, set? },
  type: 'mcq'|'assertion_reason'|'vsa'|'sa'|'la'|'case'|'map',
  marks, difficulty: 1|2|3, competency: boolean,
  stem (markdown + KaTeX), options?[], correctOption?, subParts?[], image?,
  markingScheme: { points: { text, marks }[] },   // step-wise, CBSE style
  modelAnswer (markdown), commonMistakes?[], repeatCount, lastAskedYear
}
Note         { chapterId, sections: { kind: 'concept'|'formula'|'diagram'|'mistakes'|'pyq_hotlist'|'last_night', title, body }[] }
Paper        { id, subjectId, kind: 'pyq'|'mock'|'predicted'|'chapter'|'mixed', title, durationMin, sections: { label, questionIds[] }[] }
Attempt      { id, paperId, startedAt, submittedAt, timePerQuestion: Record<qid, sec>, status }
Response     { attemptId, questionId, selectedOption?, awardedPoints: number[], marksAwarded, mistakeTags: MistakeTag[], flagged }
MistakeTag   = 'concept'|'calculation'|'silly'|'incomplete_steps'|'presentation'|'time'|'not_attempted'|'misread'
Mastery      { topicId, score 0..1, attempts, lastSeen, nextReview, box: 1..5 }   // Leitner
PlanDay      { date, tasks: Task[] }
Task         { id, kind: 'learn'|'practice'|'revise'|'test'|'mock'|'review_mistakes', refId, estMin, done, doneAt }
Settings     { examDates: Record<subjectId, date>, dailyMinutes: { weekday, weekend }, mathsLevel, secondLanguage, parentPin(hash), theme }
```

---

## 5. Modules & screens

Each screen gets a numbered editorial header: `01 Today`, `02 Notes`, and so on.

### 01 Today (home)
- The headline is one large figure: **projected board %** across subjects, with the 90 target beside it as a thin rule.
- Countdown to the first exam, in days.
- Today's task list from the planner (checkable, estimated minutes).
- "Weakest 3 topics" and "Due for revision" lists.
- Streak shown as a single plain number, not as gamification graphics.

### 02 Notes
- Subject → chapter index laid out like a magazine contents page: chapter number, title, weightage, mastery bar.
- Chapter note page set as a long-form editorial column (max 68 characters per line), with a sticky left margin index for its sections: Concepts, Formulas, Diagrams, Common Mistakes, PYQ Hotlist, Last-Night Revision.
- "Last-night mode": a condensed, single-column, large-type version of all chapters of a subject.
- Formulas are rendered with KaTeX. Diagrams are inline SVG or PNG with numbered captions ("Fig. 4.2").

### 03 Question Bank
- Filterable table: subject, chapter, type, marks, year, difficulty, competency, "asked ≥2 times".
- The question detail shows the model answer and the **step-wise marking scheme**, with a mark against each point.
- "Add to custom test" action.

### 04 Tests
- Builders: **Chapter test**, **Mixed revision** (pick chapters, marks, duration), **Full mock** (follows the blueprint exactly).
- Exam mode is distraction-free: the question on the left, a question navigator grid and a timer on the right, plus a Mark-for-review flag. Section time guides follow the blueprint (e.g. "Section A: aim for 20 min").
- MCQ and A-R questions are scored automatically.
- Written answers: the student writes on paper, then **self-marks or parent-marks** by ticking marking-scheme points. Partial marks come from the ticked points.
- After submitting, each lost mark must be tagged with a `MistakeTag` (fast keyboard tagging: 1–8 keys).
- Print any paper as a CBSE-style PDF (header, general instructions, sections, marks in the right margin).

### 05 Predicted Papers
Generator (`engine/generator.ts`) builds a blueprint-exact paper:
- Each slot is filled by topic priority = `w1·frequency + w2·yearsSinceLastAsked + w3·unitWeightage + w4·(1 − studentMastery)`.
- No question repeats a predicted paper from the last 30 days.
- Competency share stays at ~50% and difficulty mix at 30/50/20 (easy/medium/hard).
- Each predicted paper shows its "Why these questions" rationale beside it.

### 06 Paper Analysis
- **Trends across years:** chapter × year matrix (marks per chapter per year), most repeated questions, topics overdue for a repeat. Shown as a minimal heat table using a single accent tint.
- **The student's attempt analysis:** where marks were lost by section, type, chapter and mistake tag; time spent vs. the guide; a list of "marks that were easy to recover".

### 07 Growth
- Line chart of mock % over time, per subject, with a horizontal 90% target rule.
- Mastery heatmap: chapters × subjects.
- Accuracy by question type.
- Mistake-tag trend (is "silly" going down?).
- **Projected score** = Σ(unit weightage × unit mastery) blended with the last-3-mock average. Show a confidence band.
- Weekly report page, printable, written in plain sentences ("Trigonometry rose from 54% to 71%…").

### 08 Plan
- Built backwards from the exam dates. Phases: **Learn/Close gaps → Practice → Full-mock cycle → Final revision**.
- The weekly calendar shows a column per day with tasks as typographic list items.
- Rules: a weekend full mock each week after phase 1; spaced revision from Leitner boxes (1, 2, 4, 7, 14 days); weak topics (mastery < 0.6) get 2× allocation; a buffer day each week; total minutes ≤ the daily limit.
- **Auto-replan** when tasks are missed or a test reveals new weak topics. Show a diff ("3 tasks moved, 1 added").

### 09 Parent
- PIN-protected. Mark pending written answers, view the weekly report, adjust exam dates and daily hours, export/import a backup (JSON file).

### Settings
- Theme (light/dark/system), subjects, Maths level, second language, exam dates, daily time, data backup/restore, reset.

---

## 6. Design system: Swiss / Editorial × Minimalist

### Principles
1. **Typography is the interface.** Hierarchy comes from size, weight and space, not from boxes, shadows or color.
2. **A strict grid.** 12 columns, asymmetric compositions, everything aligned to it.
3. **Hairline rules, not cards.** Sections are separated by 1px rules and whitespace. No drop shadows, no gradients, no glassmorphism.
4. **One accent color**, used sparingly: the current task, the target line, errors, the active nav item.
5. **Flush-left, ragged-right** text. No centered body text.
6. **Numbers as heroes.** Scores, percentages and countdowns are set very large in tabular figures.
7. **Restraint.** Every element must justify itself. No emoji, mascots, confetti or badges.

### Tokens (`src/design/tokens.css`)
```css
:root {
  /* color: light */
  --paper:      #FAFAF7;   /* background */
  --ink:        #111111;   /* primary text */
  --ink-2:      #4A4A4A;   /* secondary text */
  --ink-3:      #8A8A86;   /* captions, meta */
  --rule:       #DADAD4;   /* hairlines */
  --rule-strong:#111111;   /* section rules */
  --surface:    #F2F2EE;   /* rare fills: inputs, table header */
  --accent:     #E5322D;   /* Swiss red: use sparingly */
  --accent-tint:#FBE3E1;
  --good:       #1F7A4D;   /* mastery ≥ 0.8 (text/marks only) */
  --warn:       #B7791F;

  /* type */
  --font-sans:  "Inter", "Helvetica Neue", Arial, sans-serif;
  --font-serif: "Source Serif 4", Georgia, serif;   /* long-form notes only */
  --font-mono:  "JetBrains Mono", ui-monospace, monospace; /* timers, codes */

  /* modular scale 1.25, base 16 */
  --t-xs: 12px; --t-sm: 14px; --t-base: 16px; --t-md: 20px;
  --t-lg: 25px; --t-xl: 31px; --t-2xl: 39px; --t-3xl: 61px; --t-hero: 120px;

  /* space: 8px baseline */
  --s-1: 4px; --s-2: 8px; --s-3: 16px; --s-4: 24px; --s-5: 32px;
  --s-6: 48px; --s-7: 64px; --s-8: 96px;

  --radius: 0px;          /* square corners everywhere; 2px max on inputs */
  --hairline: 1px solid var(--rule);
  --grid-max: 1440px; --grid-cols: 12; --grid-gutter: 24px; --grid-margin: 48px;
  --measure: 68ch;
  --ease: cubic-bezier(.2,.0,.0,1); --dur: 160ms;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    --paper:#0E0E0D; --ink:#EDEDE8; --ink-2:#B5B5AE; --ink-3:#7A7A74;
    --rule:#2A2A27; --rule-strong:#EDEDE8; --surface:#181816;
    --accent:#FF4A3D; --accent-tint:#3A1513;
  }
}
:root[data-theme="dark"] { /* same values as the dark block above */ }
body { background: var(--paper); color: var(--ink); font-family: var(--font-sans);
       font-feature-settings: "tnum" 1, "ss01" 1; -webkit-font-smoothing: antialiased; }
```

### Typography rules
- Headings: Inter, weight 700, tight tracking (−0.02em), line-height 1.05.
- Hero numerals: `--t-hero`, weight 300 or 800, tabular figures, with a small uppercase label above them (`--t-xs`, tracking +0.08em, `--ink-3`).
- Body: 16/26. Notes use Source Serif 4, 18/30, at `--measure` width.
- Section labels: uppercase `--t-xs`, letter-spaced, preceded by a two-digit index (`02 — NOTES`).
- Captions and meta: `--t-xs`, `--ink-3`.

### Layout
- App shell: a **fixed left rail** (2 columns) with numbered nav items in text only, no icons (`01 Today`, `02 Notes`…); the active item is marked with a 2px accent bar to its left. Content uses the remaining 10 columns.
- Page header: a large title over 6–8 columns, meta (date, countdown) right-aligned in 3 columns, then a full-width `--rule-strong` line.
- Use asymmetric splits: 7/3, 8/2, 4/4/2.
- Generous whitespace: at least `--s-7` between major sections.

### Components (build these primitives)
`Rail`, `PageHeader`, `SectionLabel`, `Rule`, `BigNumber`, `Stat` (label + number + delta), `MasteryBar` (a 2px-tall line on a hairline track), `DataTable` (hairline rows, no zebra striping, header in `--surface`, numeric columns right-aligned), `HeatCell` (accent tint at 5 opacity steps), `LineChart` / `BarChart` (SVG, 1.5px strokes, no gridlines except the baseline and the target rule, direct labels instead of legends), `Button` (primary: ink fill with paper text; secondary: text + underline; square corners), `Checkbox` (a square box with a tick), `Tag` (uppercase text, hairline border), `Timer` (mono, large), `QuestionNav` (a grid of square numbered cells: answered = ink fill, flagged = accent outline), `Callout` (a left 2px accent rule, no background), `Modal` (full-height side sheet, not a centered popup).

### Interaction & motion
- Motion appears only as opacity/translate fades of 160ms or less. Respect `prefers-reduced-motion`.
- Keyboard-first: `⌘/Ctrl+K` command palette; in exam mode `←/→` for questions, `A–D` for options and `F` to flag; `1–8` for mistake tags.
- Focus rings: a 2px accent outline offset by 2px.

### Print stylesheet
Exam printouts mimic the CBSE layout: header block, general instructions, section headings, marks in the right margin, page numbers, in black only.

### Don'ts
No rounded cards, no shadows, no icon-heavy navigation, no pastel color coding per subject (subjects are told apart by their typographic labels), no progress rings, no illustrations, no centered hero sections.

---

## 7. Core engines (pure TS, unit-tested)

- **`scoring.ts`:** MCQ auto-marking; step-wise points → marks; internal-choice handling.
- **`mastery.ts`:** per-topic score = recency-weighted accuracy (half-life 14 days), weighted by question marks; Leitner box promotion/demotion.
- **`projection.ts`:** per-subject projected theory marks = Σ unit weightage × unit mastery, blended 50/50 with the last-3-mock average once ≥2 mocks exist; adds internal marks (default 19); returns {low, mid, high}.
- **`planner.ts`:** backward scheduling from exam dates under the daily minute limits; phase boundaries; spaced revision; auto-replan with a diff.
- **`generator.ts`:** blueprint-exact predicted/mock paper builder (§5.05) with a reproducible seed.

---

## 8. Electron specifics
- `main.ts`: a single window (min 1280×800, default 1440×900), menu with File → Backup/Restore and Print, `printToPDF` via IPC.
- `preload.ts`: expose only `window.board90 = { printToPDF, saveFile, openFile, appVersion }`.
- The web build checks for `window.board90` and falls back to browser APIs (download link, `<input type=file>`, `window.print`).

---

## 9. Build order & acceptance criteria

1. **Foundation:** design tokens, typography, grid, shell + Rail, routing, Dexie schema, content loader with sample data for 1 chapter of Maths. *Done when:* the shell renders in light and dark themes, in both Electron and the browser.
2. **Notes + Question Bank:** *Done when:* a chapter note renders with KaTeX, and the bank filters 100+ questions in under 50ms.
3. **Tests:** chapter test, full mock, exam mode, self/parent marking, mistake tagging, print. *Done when:* a full Maths mock is exactly 38 questions / 80 marks per the blueprint.
4. **Growth + Analysis:** charts, heatmap, projection. *Done when:* the projection is unit-tested and the weekly report prints.
5. **Plan:** planner + Today screen + auto-replan. *Done when:* a 12-week plan generates within the daily limits and replans after a missed day.
6. **Predicted papers:** generator + rationale. *Done when:* the generated papers always match the blueprint totals.
7. **Parent, Settings, Backup, Installer:** *Done when:* a Windows installer builds and a backup round-trip restores all data.

Quality bar: zero TypeScript errors, Vitest coverage on `engine/`, Lighthouse accessibility ≥ 95 on the web build, WCAG AA contrast in both themes, and every screen usable at 1366×768 without horizontal scroll.

---

## 10. Content pipeline (separate from the app)
The study content (questions, marking schemes, notes, trend analysis) is generated from past CBSE papers (2014–2024) and official sample papers into the JSON files in `content/` described in §4. Each question is mapped to the **current** syllabus chapter, and questions from deleted chapters are set to `inSyllabus: false`. The app must work fully with whatever content exists, and show tidy empty states ("No notes yet for this chapter") where content is missing.
