import { requestJira } from '@forge/bridge';
import { boardScope, interpretRankResponse } from './logic';
import type { BoardScope } from './logic';
import type { Board, BoardConfig, ContextResponse, Issue, IssueStatusOnly, RankOutcome, Transition } from './types';

export class JiraApiError extends Error {
  constructor(public readonly status: number, message: string) {
    super(message);
    this.name = 'JiraApiError';
  }
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await requestJira(path, {
    ...init,
    headers: { Accept: 'application/json', ...init?.headers },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400);
    throw new JiraApiError(response.status, `Jira returned ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  return response.status === 204 ? (undefined as T) : (response.json() as Promise<T>);
}

export async function getBoards(projectKey: string): Promise<Board[]> {
  const boards: Board[] = [];
  let startAt = 0;
  while (boards.length < 200) {
    const page = await json<{ values: Board[]; isLast: boolean }>(
      `/rest/agile/1.0/board?${projectKey ? `projectKeyOrId=${encodeURIComponent(projectKey)}&` : ''}startAt=${startAt}&maxResults=50`,
    );
    boards.push(...page.values);
    if (page.isLast || page.values.length === 0) break;
    startAt += page.values.length;
  }
  return boards.slice(0, 200);
}

export function getBoardConfig(boardId: number): Promise<BoardConfig> {
  return json(`/rest/agile/1.0/board/${boardId}/configuration`);
}

export async function getBoardIssues(boardId: number, scope: BoardScope = 'all'): Promise<{ issues: Issue[]; truncated: boolean }> {
  const issues: Issue[] = [];
  let token: string | undefined;
  let hasMore = false;
  for (let pageNumber = 0; pageNumber < 5; pageNumber++) {
    const query = new URLSearchParams({ maxResults: '100', fields: 'summary,status,assignee,issuetype' });
    // The enhanced endpoint also returns backlog and closed-sprint issues of a scrum board.
    // Jira's own scrum board shows only the active sprint, so the same filter is applied here.
    if (scope === 'active-sprint') query.set('jql', 'sprint in openSprints()');
    if (token) query.set('nextPageToken', token);
    const page = await json<{ issues: Issue[]; nextPageToken?: string; isLast?: boolean }>(
      `/rest/software/1.0/board/${boardId}/issue?${query}`,
    );
    issues.push(...page.issues);
    token = page.nextPageToken;
    hasMore = Boolean(token) && !page.isLast;
    if (!hasMore) break;
  }
  return { issues, truncated: hasMore };
}

/**
 * One issue of a board, found by its key. The board's own issue list is capped at 500, so an issue outside it
 * (often a finished one) is reached with this call. Returns undefined when the issue is not on this board.
 * The key is checked by the caller against a strict pattern before it reaches the query.
 */
export async function findBoardIssueByKey(boardId: number, key: string): Promise<Issue | undefined> {
  const query = new URLSearchParams({ maxResults: '1', fields: 'summary,status,assignee,issuetype', jql: `key = "${key}"` });
  const page = await json<{ issues: Issue[] }>(`/rest/software/1.0/board/${boardId}/issue?${query}`);
  return page.issues[0];
}

/**
 * Issues to show for a board. A scrum board shows its active sprint. When that sprint has no issues (or there is no
 * active sprint), the board's own issues are shown instead, so the screen is never empty for a board that has work.
 * This uses only the board-issues scope, so no new permission is needed.
 */
export async function loadBoardIssues(
  boardId: number,
  boardType: string | undefined,
): Promise<{ issues: Issue[]; truncated: boolean; scope: BoardScope; fellBack: boolean }> {
  if (boardScope(boardType) === 'active-sprint') {
    const scoped = await getBoardIssues(boardId, 'active-sprint');
    if (scoped.issues.length > 0) return { ...scoped, scope: 'active-sprint', fellBack: false };
    const all = await getBoardIssues(boardId, 'all');
    return { ...all, scope: 'all', fellBack: true };
  }
  const all = await getBoardIssues(boardId, 'all');
  return { ...all, scope: 'all', fellBack: false };
}

export async function getTransitions(issueKey: string): Promise<Transition[]> {
  const result = await json<{ transitions: Transition[] }>(
    `/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`,
  );
  return result.transitions.filter((transition) => transition.isAvailable !== false);
}

export async function transitionIssue(issueKey: string, transitionId: string): Promise<void> {
  await json<void>(`/rest/api/3/issue/${encodeURIComponent(issueKey)}/transitions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ transition: { id: transitionId } }),
  });
}

/** Read the issue again after a write, so the UI reports what Jira holds and not what was requested. */
export function getIssueStatus(issueKey: string): Promise<IssueStatusOnly> {
  return json(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=status`);
}

/** Parent and issue links of one issue. Linked issues carry their summary and status inline. */
export function getIssueContext(issueKey: string): Promise<ContextResponse> {
  return json(`/rest/api/3/issue/${encodeURIComponent(issueKey)}?fields=parent,issuelinks`);
}

/**
 * Rank an issue next to an anchor. Jira answers 204 on success and 207 when only part of the request worked,
 * so the status code and body are read here instead of treating every 2xx as success.
 */
export async function rankIssue(
  issueKey: string,
  anchorKey: string,
  direction: 'before' | 'after',
  rankCustomFieldId?: number,
): Promise<RankOutcome> {
  const response = await requestJira('/rest/agile/1.0/issue/rank', {
    method: 'PUT',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      issues: [issueKey],
      ...(direction === 'before' ? { rankBeforeIssue: anchorKey } : { rankAfterIssue: anchorKey }),
      ...(rankCustomFieldId ? { rankCustomFieldId } : {}),
    }),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 400);
    throw new JiraApiError(response.status, `Jira returned ${response.status}${detail ? `: ${detail}` : ''}`);
  }
  let body: unknown;
  if (response.status === 207) {
    try {
      body = await response.json();
    } catch {
      body = undefined;
    }
  }
  return interpretRankResponse(response.status, body);
}
