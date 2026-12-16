# Keyflow privacy policy

Keyflow is an accessible Jira board for keyboard and screen-reader users. It is a Forge app that runs inside your Jira Cloud site.

## What Keyflow does with your data

- Keyflow reads Jira data that you can already see: boards, issues, statuses, ranks, parents and issue links. It reads it through Atlassian's Forge bridge, with your own Jira permissions, only while the page is open.
- Keyflow writes to Jira only when you ask it to: changing an issue's status ("Change status") or moving an issue up or down in the rank order. These changes are made as you.
- Keyflow does not store your data. It has no database, no Forge storage and no server of its own. Nothing is kept after you close the page.
- Keyflow does not send your data anywhere outside Atlassian. The app declares no external network access (egress) in its manifest, so it cannot call other services.
- Keyflow does not use analytics, tracking, cookies or advertising.
- Keyflow does not copy or cache personal data, such as account IDs or names, in any system outside Jira.

## Permissions (Forge scopes)

| Scope | Why it is needed |
|---|---|
| `read:board-scope:jira-software`, `read:board-scope.admin:jira-software` | List boards and read a board's configuration and issues. |
| `read:project:jira` | Show which project a board belongs to. |
| `read:issue-details:jira`, `read:jira-work` | Read issue summary, status, assignee, parent and links. |
| `write:jira-work`, `write:issue:jira-software` | Change an issue's status and rank when you ask. |

## Data hosted by Atlassian

All data stays in your Jira Cloud site. Atlassian's own terms and privacy policy apply to how that data is hosted and processed.

## Contact

Questions or concerns: open an issue at https://github.com/dmrvcodes/keyflow/issues

Last updated: 16 December 2026
