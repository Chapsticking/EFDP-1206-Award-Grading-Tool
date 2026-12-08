# Teal Line — Offline EFDP Board Desk

A local, offline board grading workspace built with plain HTML, CSS, and JavaScript. PDF rendering, packet assembly, and English OCR assets are bundled locally. No account, server, CDN connection, or build step is needed.

## Beginner continuity guides

- `guides/Grader-Continuity.docx` walks a grader through setup, five current EPB ratings, earlier narratives, notes, final decisions, export, and printing.
- `guides/Board-President-Continuity.docx` walks the president through allocations, imports, table review, earlier narratives, split resolution, patterns, history, and the Colonel briefing.

Both use screenshots from fictional practice data and are included in the email ZIP.

## Six-file compiled edition

Run `node tools/build.mjs` (or `npm run build`) from the project folder. It creates exactly six files in `dist/`:

| Grader | President / Colonel board room |
| --- | --- |
| `grader.html` | `admin.html` |
| `grader.js` | `admin.js` |
| `grader.css` | `admin.css` |

Copy the six files together to use either app offline. Open the HTML file directly. The grader JS contains the local PDF libraries, OCR engine, English model, workers, and license texts, so the compiled edition does not need `vendor/`. PDF packages remain separate and are selected in the grader setup.

`Teal-Line-offline-six-files.zip` contains only these six files for email transfer. The full project ZIP also includes source code, sample packages, and guides, so it is larger.

Browser storage is tied to the browser profile and app location. Export existing scores before switching from the source pages to the compiled edition, then keep using the compiled files from the same location.

Run `node tools/build.mjs --watch` (or `npm run watch`) while editing; refresh the compiled page after a rebuild. `--out DIR` writes the six files to another directory. `--help` lists the options. The source pages below still work without running the compiler.

## Open the app

1. Unzip the project folder.
2. Open `index.html` in Firefox or Chrome.
3. Enter your rank and name, choose **EFDP** or **Standard award board**, then select a folder of PDFs.
4. To see code changes, refresh the page. Use the same browser profile and app location to reopen saved work.

The browser will ask you to confirm access to the selected folder. It copies those PDF files into browser storage so the session can reopen without selecting the folder again. Browsers do not expose an absolute folder path to web pages.

## Scorecards

- **EFDP:** Score EM, LP, MR, IU, and HLR on the current EPB. Write one required narrative for each of the two earlier EPBs. Add decoration names and comments as optional context.
- **Standard award board:** AF 1206 narrative review for duty performance, leadership, results and impact, and whole person.
- Every score, including the final package score, uses 6 to 10 in half point steps. Select **View scoring guide** for the descriptions behind each value.
- A final score requires all five current EPB ratings and both earlier narratives (or all four award ratings). Comments on scored areas are optional. Final scores can be revised.
- The queue and scorecard show progress for every package. Changing a rating or earlier EPB narrative after finalizing clears that final decision until you review it again.
- The PDF sits in its own bounded scroll window, with a separate scorecard scroll window beside it. **Following PDF** is off by default. Turn it on to align the scorecard with the current, previous, or oldest EPB section as you scroll searchable pages.
- **Package note**, required at the bottom of the scorecard, is one freeform space for overall observations about a member. It is separate from ALQ, HLR, decoration comments, and earlier EPB narratives. It appears in the score export, president review, regrade table, and printed meeting packet.

The award categories are a starting template, not a claim that every board uses an identical rubric. Adjust them to your board's governing guidance before operational use.

## Saving and board consolidation

Automatic saving is on by default. Scores, notes, selected PDFs, grader name, and the last open package are stored locally in the browser's IndexedDB. **Save progress** is always available. Clearing browser site data removes the local copy, so export scores for backup.

If your browser clears local data when it closes, use **Settings → Choose save file** to autosave the grader session to a JSON file. Wait for **Saved to file** before closing. Next time, use **Resume autosave file** and select the same file. Browser permission is required to keep writing. The file includes the PDFs and should stay on approved storage. Use **Download session backup** and **Restore session backup** if your browser blocks direct file access.

Hover over **Saved locally** for the browser storage location, or click it to open Settings. **Download session backup** saves the grader's PDFs, scores, notes, and setup in a JSON file. Keep it on approved storage away from the device. On another computer, open the grader and choose **Restore session backup** from setup. Restoring over an existing grader session requires confirmation. The president's board room has its own **Export board record**.

**Export scores** downloads a JSON file with scores and notes, but no PDFs. The president can open the separate `board-room/index.html` page and import each EFDP grader's JSON file. A revised export from the same grader replaces the current scores while preserving an import event in the board history.

## President's board room

Open `board-room/index.html` directly, or use **President's board room** from the grader page. This is a separate offline workspace with separate browser storage. Set the Promote Now and Must Promote allocation counts before importing results. The ranked table shows cut lines, each grader's final score, the raw average, spread, current EPB average, and projected placement. Hover a row for a quick comment preview; select it to review all graders' current EPB scores and comments, earlier EPB narratives, decorations, and package notes.

Set the allocations, then import score files to fill the voter names and candidate PDF filenames automatically. Review both lists against the expected voters and the MEL before recording the recommendation. Each voter has a column. Partial exports load valid final scores and leave missing or invalid scores flagged at the affected candidate and voter. The recommendation can be recorded only once both rosters are set and every required final vote is present.

After recording the recommendation, open **Commander review**. Enter Chief and Commander scores separately from the board average, then accept the board order or move candidates using their position menus. Enter the Commander name and record the final force distribution order. The board record retains both the recommendation and the decision. The name field records who the decision is attributed to, and the offline tool has no sign-in.

Use **Member feedback** after recording the recommendation. Select one candidate or print all reports, then choose **Save as PDF** in the browser print dialog. Reports group anonymous board comments by topic and include leadership feedback once the final order is recorded. The fitted curve uses the whole board cohort, with only the selected candidate marked. Review the free text for identifying details before sharing a report.

Select a package and choose **Open editable table** to regrade or resolve splits in a separate window. The table shows every board member's current final score, an editable score, and a reason field. Only changed scores need reasons; all changes save together. Orange rows identify graders whose selected scores differ by at least two points, and the split count updates while editing. Regrades may create splits, which keep the board order provisional until resolved. The imported scores remain in the record, and each change appears in score history. A later revised grader export supersedes a meeting revision when that grader's exported final score changes. The page records the operator's confirmation that the named graders agreed to their revised votes, but cannot verify identity.

The **Grader patterns** view compares each grader to the other graders on the same packages; it is a discussion aid, especially with small boards. **Score history** records imports, revised imports, allocation changes, meeting revisions, and their reversals from the time they enter this workspace. It cannot reconstruct edits made in a grader's browser before an export.

The **Briefing view** provides a printable board order and grader revision summary. It stays provisional while there are open two-point splits, cut-line ties, missing grader coverage, or more allocations than packages. Once those are cleared, **Record board order** captures the current order; a later change reopens it. **Export board record** saves the board room's data and history as an archive JSON file. The board room currently supports EFDP exports; the standard award board still uses the grader workspace.

## PDF reading, signals, and notes

The middle pane renders each PDF locally. The app scans searchable text and adds color overlays to phrases that may indicate an award win, coin, decoration, other recognition, measured impact, or nomination. The **Signals** tab lists every match with its page and nearby text. Select **Go to page** to find it.

The bottom of the scorecard provides one required freeform note for the entire member package. Existing page-linked notes from an older saved session are folded into that field when the app opens; new exports contain only the package note. The source PDF remains unchanged. Scans are attention aids; they do not verify who received an award or affect scores. Image-only pages are recognized locally with bundled English Tesseract OCR. Recognized text and word positions are cached per PDF page in this browser’s IndexedDB, so reopening the same PDF reuses the result. A changed PDF has a different fingerprint and is scanned again. OCR is imperfect; verify every flagged phrase against the page. If PDF rendering fails, the browser's native PDF viewer remains available.

The rule buckets are in `scan-rules.js` so they can be adjusted to board guidance. They were informed by [AFPC's AF Form 1206 performance statement guidance](https://www.afpc.af.mil/Career-Management/Awards/), an [official public AF Form 1206 example](https://static.e-publishing.af.mil/production/1/afrc/publication/afrci36-2858/afrci36-2858.pdf), and [Air Force descriptions of commander coin recognition](https://www.hurlburt.af.mil/News/Features/Display/Article/495593/gotta-catch-em-all-commanders-coins/). A nomination is deliberately flagged separately from an actual win.

## Print the meeting packet

Choose **Print meeting packet**. The app assembles one PDF locally: a cover, each package's review sheets with scores, comments and the package note, then that package's original PDF pages. Open it and print it in one job, or download it. PDFs are not changed by the colored on-screen scan overlays. The packet includes draft packages so reviewers can see what still needs scoring.

The bundled `pdf-lib`, PDF.js, Tesseract.js, English model, and license texts are under `vendor/`. OCR has no CDN dependency at runtime and no PDF content is sent to a service. OCR caches and PDF copies remain in the browser profile; score exports exclude both.

## Practice PDFs

- `sample-packages/EFDP/` has four fictional four-page packages with different performance trends and decoration counts.
- `sample-packages/Awards AF1206/` has three fictional three-page AF 1206-style packages.

These are flat, fictional training documents, clearly marked as samples. They contain no real member data and are not official forms.

If you selected an earlier version of the sample folder, use **Replace PDF folder** to copy the updated examples into browser storage.

## Five-grader simulation

Choose **Preview fictional feedback** in the board room to open the completed current-format example. It uses separate local browser storage. To practice importing current exports, select the five JSON files under `simulation/current-board-import/`. The original reports under `simulation/board-import/` and `simulation/graders/` are legacy examples.

Use **How to use this section** in the grader or board room for instructions where you need them.
