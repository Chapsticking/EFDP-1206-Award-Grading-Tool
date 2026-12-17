# Teal Line

**An offline workspace for Air Force promotion and awards boards.** Read packages, record consistent scores and useful comments, reconcile board votes, and turn the results into a command briefing and individual feedback.

Teal Line addresses three recurring problems: grading across PDFs and spreadsheets, reconstructing how a recommendation changed during deliberations, and getting specific feedback back to the Airman. The grader and Board room are separate tools that exchange score files.

![Grader workspace with a fictional EFDP package, PDF viewer, and structured scorecard](guides/screenshots/grader-workspace.png)

*Screenshots throughout this README use fictional practice data.*

## Get started offline

1. Download and extract [Teal-Line-offline-six-files.zip](Teal-Line-offline-six-files.zip). Keep all six files in the same folder.
2. Open **grader.html** to grade packages or **admin.html** to consolidate EFDP or awards results. You can also open the Board room from the grader header.
3. To try the grader, select one of the [fictional PDF folders](sample-packages/). To see a completed board immediately, choose **Practice with fictional data → Try fictional EFDP board** in the Board room. To practice the actual import flow, use the [five current-format fictional exports](simulation/current-board-import/).

The compiled edition runs directly from the extracted files. It needs no terminal, sign-in, hosting, or runtime network connection. PDF packages are selected separately.

## Grader workspace

| Feature | What it does |
| --- | --- |
| Setup and recovery | Enter your rank and name, choose EFDP or Standard award board, and select a folder of PDFs. Start fresh or resume from a session file. |
| EFDP scorecard | Score the current EPB in EM, LP, MR, IU, and HLR. Write one narrative for each of the two earlier EPBs. Add optional decoration names and notes. |
| AF 1206 scorecard | Score every individual statement in the selected template. Use the four-statement preset or specify your own groups, statement counts, and required comments. |
| Notes and final review | Add optional comments to scored areas and a required overall package note. Review the entries and choose a final package score after the required fields are complete. Scores use half-point increments from 6 to 10 with descriptions in the scoring guide. |
| Reading and progress | Read PDFs in an independent scroll pane, rotate sideways pages, resize the scorecard, and track completion in the package list. Optional PDF following aligns the EFDP scorecard with the section you’re reading. |
| PDF signals and OCR | Display the pages first, then look for phrases such as award wins, nominations, coins, decorations, other recognition, and measured impact. Search embedded text where available and run bundled English OCR on image-only pages. OCR shows progress and caches results by PDF page for reuse. |
| Export and printing | **Export Results** checks completion and points to outstanding work before downloading the grader’s JSON for the recorder. **Print options** offers the current summary, all summaries, the current PDF with markup, or the full meeting packet. |

Use **Page markup** to highlight an area, draw on a page, or place a text note. Choose **Move** to drag a mark, **Edit note** to change a placed note, or **Delete mark** to remove one selected item. Your markup is included in the current marked PDF and the full meeting packet. It travels with session checkpoints and stays separate from the source PDF. The summary-only reports contain structured scores and feedback.

Signals help reviewers find passages worth reading. They leave the source PDF and scores untouched. Verify each match in context, especially on scanned pages. The phrases are configurable in [scan-rules.js](scan-rules.js).

### Know where your work is saved

| What you see | What it means |
| --- | --- |
| **File save verified** | The grader wrote the session JSON to the chosen file and read it back successfully. Settings shows the filename and last verified write time. The browser shares the filename only. |
| **File save failed** | The most recent write could not be verified. Use **Check file health** or **Download checkpoint** before closing. |
| **Manual checkpoints** | Download a checkpoint to save your work. If the browser or organization prevents direct writes, **Choose save file** is disabled. Browser storage may be cleared on exit. |

Full checkpoints include PDFs, grades, notes, setup, and your last open package. They default to `Session_EFDP_YYYY-MM-DD.json` or `Session_1206_YYYY-MM-DD.json`. To recover, choose **Resume previous session** and open that JSON. The separate **Export Results** JSON contains the scores and notes for board consolidation and excludes PDFs.

**Settings → Download progress only** saves grades, notes, markup, and the package list in a smaller `_Progress.json` file. For large PDF folders, the grader uses this format for its main checkpoint button and linked-file autosave. Keep the original PDF folder. To resume, open the progress checkpoint and choose the folder when prompted. Teal Line verifies each PDF before it restores your work.

## Board room

![Ranked packages with vote coverage, scoring snapshot, and allocation cut lines](guides/screenshots/ranked-packages.png)

1. **Review scores.** Import grader exports and set the Promote Now and Must Promote allocations. To edit allocations or rosters later, open **Settings → Board setup**. Imports suggest voter names and package filenames. Confirm them against the expected voters and Master Eligibility Listing (MEL). The ranking shows averages, vote coverage, score spread, projected placements, and cut lines. Missing final votes identify the affected candidate and grader.
2. **Resolve issues and record the recommendation.** Open a row to see individual votes, current EPB scores, narratives, and notes. Use the editable regrade table to enter multiple agreed changes together, with a reason for each changed score. A gap of two points or more flags a split, including splits created during a regrade. Clear missing votes, open splits, and cut-line ties, then open **Board recommendation**. Use **Move** to change a candidate’s proposed position and enter a required comment explaining the move for the Commander. Use **Change promotion statement** to recommend a different status for a candidate at the same position. A manual placement requires a comment, and the board must stay within its Promote Now and Must Promote allocations. The table keeps the score rank and grader average visible. Record the recommendation to carry that order and discussion into Commander review. The discussion is also included in the printable briefing and board backup. If you record the board order too early, return to **Board recommendation** and select **Reopen board recommendation** while the Commander decision is still pending. Existing moves and comments carry forward. Record the recommendation again to resume Commander review.
3. **Record the Commander decision.** Chief and Commander scores stay separate from board averages. Each candidate has one shared leadership comment. Select a candidate’s name for the board average, a chart of final votes, and each grader’s overall package note. The Commander can retain the board order or move candidates using the **Commander FD rank** menus without a required explanation. The Commander can choose **Promote Now**, **Must Promote**, **Promote**, or **Not Ready Now** for any candidate. Commander review opens with the board’s placement recommendations. The Commander can adopt a different placement or use the default for the current FD rank. Manual choices stay with the candidate when reordered. The app checks both allocation totals before recording. The printable final order shows the selected recommendations and the reference cut lines.

![In-page member review containing individual votes and the regrade action](guides/screenshots/member-review.png)

![Commander decision table with separate leadership entries, FD rank menus, and promotion recommendations](guides/screenshots/commander-review.png)

![Commander snapshot with board metrics, a final-vote chart, and overall package notes](guides/screenshots/commander-snapshot.png)

**Analytics** contains grader patterns, score history, and member feedback. Grader patterns compare scoring tendencies on shared packages and are intended as a discussion aid. Score history preserves imported scores and records board moves, promotion statement changes, and their comments as they are saved. Board activity shows the full log. Each member’s timeline includes moves that shifted their position or statement and the recorded recommendation and final decision. **Export board record** downloads the board data and history as an archive JSON. Select **Open board archive** to revisit a previous export in the read-only rating, recommendation, Commander, and analytics views. Use **Return to active board** to exit the read-only preview. To recover a current-format EFDP backup after a browser reset, choose **Resume board from backup** from the preview, then continue editing. Export a fresh board record before closing.

## Member feedback

After recording the board recommendation, open **Analytics → Member feedback**. The EFDP report shows the raw vote range and pairs each anonymous score with its comment for the overall package, current EPB ALQs, and HLR. Each chart shows the vote count at every score. A dashed curve describes the recipient’s own votes when those scores vary. Select **Show EFDP cohort curve** to fit the dashed curve to the board’s candidate averages and mark the recipient’s average with a solid line. The setting carries through to printed and downloaded PDFs. Reports omit board rank and placement. The leadership section appears when written feedback is available, including saved Chief and Commander comments from earlier decisions.

Review the comments for identifying details before distribution. Use **Print this member** to open the browser print dialog, or select **Download member PDFs (ZIP)** to save one landscape PDF per member. Filenames include the member name and board date.

![Fictional member feedback report with a score overview and separate Chief and Commander comments](guides/screenshots/member-feedback.png)

![Anonymous board comments alongside the fitted curves for individual EPB categories](guides/screenshots/category-feedback.png)

## Try the awards pilot

- Open the admin workspace, expand **Practice with fictional data**, and select **Try fictional awards board**. If an EFDP board is already open, select **Awards board** first. The practice board starts with three fictional nominees, three graders, one split, and one tie.
- Select **Noah Park**, revise the 7 to 7.5 with a reason, then save a Board President feedback note. Preview or print his individual report from the same dialog.
- Return to the ranking and resolve the 9.00 tie. Enter the president’s name and the rationale, then record and print the award recommendation.
- To test import routing instead, choose **Import scorecards** and select the three `grader-*.json` files in [the awards simulation](simulation/awards-import/). Set **Expected graders** to 3. The template file in that folder is for **Import template** in the grader.
- For a fresh scorecard, select **Standard award board · AF 1206** in the grader and pick [the fictional award PDFs](sample-packages/Awards%20AF1206/). Edit the statement groups in setup or share a downloaded template with the other graders.

This pilot ranks nominees by average final numerical vote. President tie decisions order tied nominees while preserving the underlying totals. The recommendation printout includes a signature line for use if required. The awards workspace stores its active board in local browser storage and can download a JSON record. Opening saved award records and ranking by summed ordinal votes are outside this pilot.

## Scope and goals

- **Reduce duplicate entry.** A grader’s export carries the scores and notes into deliberations. The Board room routes EFDP and AF 1206 exports to their own workspaces.
- **Keep deliberations traceable.** The board recommendation, individual vote revisions, and Commander decision remain visible for review. The app records the names entered by users and does not authenticate them.
- **Make feedback specific.** Preserve observations from the people who reviewed the package and give the Airman concrete topics to work on for the next cycle.
- **Keep records local.** HTML, CSS, and JavaScript run on the user’s machine. PDF.js, pdf-lib, Tesseract.js, and the English OCR data are bundled. OCR and PDF processing run locally.
- **Leave room for local rubrics.** Editable AF 1206 templates let the recorder define statement groups and required comments. EFDP uses its existing scorecard.

Teal Line supports local board work. Official eligibility, evaluation, signing, and personnel updates remain in the applicable Air Force processes.

## Guides and development

- [Grader continuity guide](guides/Grader-Continuity.docx) and [Board President continuity guide](guides/Board-President-Continuity.docx) offer illustrated walkthroughs. The app also has **How to use this section** guidance alongside the current controls.
- Open `index.html` or `board-room/index.html` to run the source version. Refresh after editing.
- Run `npm run build` to produce `grader.html`, `grader.js`, `grader.css`, `admin.html`, `admin.js`, and `admin.css` under `dist/`. Run `npm run watch` to rebuild on edits. The build tool accepts `--out DIR` for a different destination.
