import { requestJira } from '@forge/bridge';
import type { Board, BoardConfig, Issue, Transition } from './types';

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

export async function getBoardIssues(boardId: number): Promise<{ issues: Issue[]; truncated: boolean }> {
  const issues: Issue[] = [];
  let token: string | undefined;
  let hasMore = false;
  for (let pageNumber = 0; pageNumber < 10; pageNumber++) {
    const query = new URLSearchParams({ maxResults: '50', fields: 'summary,status,assignee,issuetype' });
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

export async function rankIssue(
  issueKey: string,
  anchorKey: string,
  direction: 'before' | 'after',
  rankCustomFieldId?: number,
): Promise<void> {
  await json<void>('/rest/agile/1.0/issue/rank', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      issues: [issueKey],
      ...(direction === 'before' ? { rankBeforeIssue: anchorKey } : { rankAfterIssue: anchorKey }),
      ...(rankCustomFieldId ? { rankCustomFieldId } : {}),
    }),
  });
}
