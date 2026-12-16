# Paired self-test: native Jira vs Keyflow (17 Dec)

This is a self-test by one developer, not a user study. It shows how many steps and how much time one person needs for the same task in two interfaces. It does not prove anything about other users. The submission must say so in plain words.

## 1. Task (the same for both systems)

With VoiceOver on and without dragging, do three things on a set of five issues in one board column:

1. **Find the blocked issue** among the five.
2. **Name its parent and the status of its blocker.**
3. **Move one issue up or down by one place** and confirm that the order really changed in Jira.

Done means all three parts are finished. The rank check counts only if the new place is confirmed by reading the board or the issue list again, not by the interface's own message.

## 2. Setup (fill in before the first run)

| Item | Value |
|---|---|
| Site and project | |
| Board and column | |
| The five issues (keys) | |
| Blocked issue (expected answer) | |
| Its parent (expected answer) | |
| Its blocker and the blocker's status (expected answer) | |
| Total links that exist among the five (parents + blockers) | |
| Browser, VoiceOver version, macOS | |
| Native Jira route used (board, list, or issue view) | |
| Keyflow version | production 3.1.0 |

Rules:
- Use test data only. After each run, put the ranks back to the starting order and write down that you did.
- Use a **different set of five issues for each run** if the project has enough issues. If it does not, say in the results that the repeated task is easier the second time.
- Alternate the order so that neither system always goes first: run 1 native first, run 2 Keyflow first, run 3 native first.
- Do not look at the answers during a run. The expected answers above are only for scoring.
- Record the screen for every run. Count actions from the recording afterwards, not while working.

## 3. What to measure

| Measure | How to count |
|---|---|
| Time | From the first key press to the moment the third part is confirmed. Use the recording timestamps. |
| Keyboard actions | Every key press that moves focus or activates something (Tab, Shift+Tab, arrows, Enter, Space, VO commands). Typing a search word counts as one. |
| Focus moves to a new page or panel | Every time the focus lands on a different page, dialog, or issue detail view. |
| Issue detail openings | How many times an issue view was opened to read a parent, blocker, or status. |
| Missed links | Expected links that were not found or were named wrongly, out of the total in the setup table. |
| Completed | Yes or no for each of the three parts. |
| Errors | Wrong answer, lost focus (VoiceOver silent or on the wrong element), wrong item moved, rank not changed. |

## 4. Run log

Fill in one row for each run. Order: 1 = native first, 2 = Keyflow first, 3 = native first.

| Run | System | Time (s) | Keyboard actions | New-page focus moves | Issue openings | Missed links (of N) | Part 1 | Part 2 | Part 3 | Errors and notes |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Native Jira | | | | | | | | | |
| 1 | Keyflow | | | | | | | | | |
| 2 | Keyflow | | | | | | | | | |
| 2 | Native Jira | | | | | | | | | |
| 3 | Native Jira | | | | | | | | | |
| 3 | Keyflow | | | | | | | | | |

## 5. Summary (fill in from the log)

Use the median of three runs for each system. Do not average away a failed run: list it in the errors row.

| Measure | Native Jira (median) | Keyflow (median) | Difference | Notes |
|---|---|---|---|---|
| Time (s) | | | | |
| Keyboard actions | | | | |
| New-page focus moves | | | | |
| Issue openings | | | | |
| Missed links | | | | |
| Completed (of 3 parts) | | | | |
| Errors (count) | | | | |

Decision rule from the strategy: if Keyflow does not cut navigation or does not show context that native Jira hides, change the pitch and the video scenario before 19 Dec. Do not write a claim the numbers do not support.

## 6. Limits to state in the submission

- One developer, three runs per system, one site. It is not a study of other users and not a statistical result.
- The same person built Keyflow and knows where things are in it. That favours Keyflow.
- The native Jira route can be chosen differently. Record which one was used, and if time allows, run the best native route you know as well.
- Do not call Keyflow WCAG-conformant. Only a full audit can support that.

## 7. Competitor check (60–90 minutes, timebox)

Search the Atlassian Marketplace and GitHub for apps that offer an accessible, keyboard or screen-reader board or ranking for Jira. Record what you find. Do not write "there are no alternatives". Write "we found none that did X in the time we checked".

| Item | Name and link | What it does | Keyboard rank without dragging? | Shows parent and blocker context on the board? | Works with a screen reader (stated or tested)? | Notes |
|---|---|---|---|---|---|---|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |

Search terms to try: `accessible board`, `keyboard board`, `screen reader`, `rank without drag`, `WCAG`, `a11y`, `dependency board`.

Start time: ____  End time: ____  (stop at 90 minutes)
