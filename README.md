# Keyflow

A keyboard and single-click alternative to the Jira Software board. The first version is a Forge project page that loads the current project's boards and issues using the viewer's Jira permissions. It displays board columns as ordered lists, exposes allowed workflow transitions, and changes issue rank with Up/Down buttons.

## Why this shape

- A real Jira board and its own column/status mapping are read at runtime. There is no hardcoded demo board.
- Mutations use `@forge/bridge` `requestJira`, which acts as the current user. Jira decides which transitions and rank changes that user may perform.
- No external server, Vercel site, GCP project, API token, or database is needed for the core experience. Forge hosts the static UI. Add GCP only if a later feature needs infrastructure outside Forge.
- The UI uses semantic headings, ordered lists, native buttons and selects, visible focus, and live status/errors. Mouse users can make the same moves with single clicks.

The attached research cites WCAG 2.2 2.5.7 as a keyboard rule. That criterion specifically requires a **single-pointer alternative to dragging**. Keyboard access is addressed by WCAG 2.1.1. Keyflow aims to provide both; a passing claim requires testing in Jira, including a screen reader.

## Development

```bash
npm install
npm run build
```

Atlassian registration and deployment require an authenticated Forge CLI and a Jira Cloud development site:

```bash
npm run forge -- login
npm run forge -- register
npm run forge -- lint
npm run forge -- deploy
npm run forge -- install
```

`npm install` installs Node 22.23.4 locally as a dev dependency, and npm scripts put that binary on `PATH` before starting the CLI. This avoids the host Node 22.22.2 version check. If using nvm instead, `.nvmrc` specifies the same version.

`register` adds the real `app.id` to `manifest.yml`. Do not copy an ID from another Forge app. Open a Jira Software project and select **Keyflow accessible board** in its project navigation.

## Current limits

- The board view loads at most 500 issues. For a larger board the UI states this, and the displayed boundary may not be the actual rank boundary.
- Transitions with required screens are intentionally disabled; open the issue in Jira to supply their required fields. A transition may also fail Jira workflow validation after it has been listed; the error is surfaced.
- Rank is adjusted only within a displayed column, and is disabled during text search. A board whose filter orders by something other than rank may not visually reorder after the API call.
- Scrum sprint/backlog changes, swimlanes, quick filters, and custom cards are not yet represented.
- The app is built locally but has not been installed or exercised against a Jira site. Forge registration needs the owner's Atlassian login.
- As of 12 December 2026, `npm audit --omit=dev` reports 12 transitive advisories (5 high) under the latest published `@forge/bridge@7.5.0`. Review Atlassian dependency updates before public release; `npm audit fix` does not resolve them.

## Next acceptance check

1. Install on a demo site with an existing Kanban board and at least three issues in a column.
2. Using only keyboard, select the board, open issue actions, choose an allowed transition, and move one issue up and down.
3. Repeat with VoiceOver on macOS and NVDA on Windows. Record focus position, announced names, errors, and task completion time.
4. Compare the same task in the native board. Report the conditions and results, without claiming user testing by disabled participants.

API references: [Jira board API](https://developer.atlassian.com/cloud/jira/software/rest/api-group-board/), [Jira ranking API](https://developer.atlassian.com/cloud/jira/software/rest/api-group-issue/), [Jira transitions API](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issues/), [Forge project page](https://developer.atlassian.com/platform/forge/manifest-reference/modules/jira-project-page/).
