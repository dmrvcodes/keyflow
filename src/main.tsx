import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { router, view } from '@forge/bridge';
import { getBoardConfig, getBoardIssues, getBoards, getTransitions, rankIssue, transitionIssue } from './jira';
import type { Board, BoardConfig, Issue, Transition } from './types';
import './styles.css';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

function App() {
  const [projectKey, setProjectKey] = useState<string>();
  const [boards, setBoards] = useState<Board[]>([]);
  const [boardId, setBoardId] = useState<number>();
  const [config, setConfig] = useState<BoardConfig>();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIssue, setActiveIssue] = useState<string>();
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [transitionsLoading, setTransitionsLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState('');
  const focusTarget = useRef<string | undefined>(undefined);
  const transitionRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const context = await view.getContext();
        const project = context.extension?.project as { key?: string } | undefined;
        const key = project?.key;
        if (!key) throw new Error('Open Keyflow from a Jira Software project.');
        const available = await getBoards(key);
        if (cancelled) return;
        setProjectKey(key);
        setBoards(available);
        setBoardId(available[0]?.id);
        if (available.length === 0) setNotice('No Jira Software boards are visible for this project.');
      } catch (cause) {
        if (!cancelled) setError(message(cause));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!boardId) return;
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    setActiveIssue(undefined);
    void Promise.all([getBoardConfig(boardId), getBoardIssues(boardId)])
      .then(([boardConfig, result]) => {
        if (cancelled) return;
        setConfig(boardConfig);
        setIssues(result.issues);
        setTruncated(result.truncated);
        setNotice(`${result.issues.length} issues loaded.`);
      })
      .catch((cause: unknown) => { if (!cancelled) setError(message(cause)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [boardId]);

  useEffect(() => {
    if (!loading && focusTarget.current) {
      document.getElementById(`issue-${focusTarget.current}`)?.focus();
      focusTarget.current = undefined;
    }
  }, [loading, issues]);

  const visible = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return issues;
    return issues.filter((issue) =>
      `${issue.key} ${issue.fields.summary}`.toLocaleLowerCase().includes(normalized),
    );
  }, [issues, query]);

  const columns = config?.columnConfig.columns ?? [];
  const statusToColumn = useMemo(() => new Map(
    columns.flatMap((column) => column.statuses.map((status) => [status.id, column.name] as const)),
  ), [columns]);

  async function refresh(target?: string): Promise<void> {
    if (!boardId) return;
    focusTarget.current = target;
    const result = await getBoardIssues(boardId);
    setIssues(result.issues);
    setTruncated(result.truncated);
  }

  async function openActions(issueKey: string): Promise<void> {
    const requestId = ++transitionRequest.current;
    if (activeIssue === issueKey) {
      setActiveIssue(undefined);
      setTransitionsLoading(false);
      return;
    }
    setActiveIssue(issueKey);
    setTransitions([]);
    setTransitionsLoading(true);
    setError(undefined);
    try {
      const available = await getTransitions(issueKey);
      if (transitionRequest.current === requestId) setTransitions(available);
    } catch (cause) {
      if (transitionRequest.current === requestId) setError(message(cause));
    } finally {
      if (transitionRequest.current === requestId) setTransitionsLoading(false);
    }
  }

  async function move(issue: Issue, transition: Transition): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      await transitionIssue(issue.key, transition.id);
      setNotice(`${issue.key} moved to ${statusToColumn.get(transition.to.id) ?? transition.to.name}.`);
      setActiveIssue(undefined);
      await refresh(issue.key);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function reorder(issue: Issue, anchor: Issue, direction: 'before' | 'after'): Promise<void> {
    setBusy(true);
    setError(undefined);
    try {
      await rankIssue(issue.key, anchor.key, direction, config?.ranking?.rankCustomFieldId);
      setNotice(`${issue.key} ranked ${direction} ${anchor.key}.`);
      await refresh(issue.key);
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  return <main>
    <a className="skip" href="#board-content">Skip to board</a>
    <header>
      <div className="eyebrow">KEYFLOW · JIRA ACCESSIBILITY</div>
      <h1>Board you can use without dragging</h1>
      <p>Browse issues, change status, and adjust rank with keyboard or single clicks.</p>
    </header>

    <div className="toolbar">
      <label>Board
        <select value={boardId ?? ''} onChange={(event) => setBoardId(Number(event.target.value))} disabled={loading || busy || boards.length === 0}>
          {boards.length === 0 && <option value="">No boards</option>}
          {boards.map((board) => <option key={board.id} value={board.id}>{board.name} ({board.type})</option>)}
        </select>
      </label>
      <label>Find an issue
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Key or summary" type="search" />
      </label>
      <button type="button" disabled={!boardId || loading || busy} onClick={() => {
        setLoading(true);
        void refresh().catch((cause: unknown) => setError(message(cause))).finally(() => setLoading(false));
      }}>Refresh</button>
    </div>

    <div className="feedback" role="status" aria-live="polite">{loading ? 'Loading board…' : notice}</div>
    {error && <div className="error" role="alert">{error}</div>}
    {truncated && <p className="warning">Showing the first 500 issues. Use Jira filters for larger boards; rank controls at the loaded boundary may not represent the full board.</p>}

    <div id="board-content">
      {!loading && projectKey && columns.length === 0 && boardId && <p>This board has no configured columns.</p>}
      {columns.map((column) => {
        const allColumnIssues = issues.filter((issue) => statusToColumn.get(issue.fields.status.id) === column.name);
        const displayed = visible.filter((issue) => statusToColumn.get(issue.fields.status.id) === column.name);
        return <section className="column" aria-labelledby={`column-${columns.indexOf(column)}`} key={`${column.name}-${columns.indexOf(column)}`}>
          <h2 id={`column-${columns.indexOf(column)}`}>{column.name} <span className="count">{displayed.length}</span></h2>
          {displayed.length === 0 ? <p className="empty">No matching issues.</p> : <ol>
            {displayed.map((issue) => {
              const index = allColumnIssues.findIndex((item) => item.key === issue.key);
              const before = allColumnIssues[index - 1];
              const after = allColumnIssues[index + 1];
              const available = transitions.filter((transition) => statusToColumn.has(transition.to.id) && transition.to.id !== issue.fields.status.id);
              return <li key={issue.key}>
                <article>
                  <div className="issue-heading">
                    <button id={`issue-${issue.key}`} className="issue-link" type="button" onClick={() => void router.open(`/browse/${issue.key}`)} aria-label={`Open ${issue.key} in Jira`}>{issue.key}</button>
                    <strong>{issue.fields.summary}</strong>
                  </div>
                  <p className="meta">{issue.fields.issuetype?.name ?? 'Issue'} · {issue.fields.status.name} · {issue.fields.assignee?.displayName ?? 'Unassigned'}</p>
                  <div className="actions">
                    <button type="button" disabled={busy || Boolean(query) || !before} onClick={() => before && void reorder(issue, before, 'before')} aria-label={`Move ${issue.key} up in ${column.name}`}>↑ Up</button>
                    <button type="button" disabled={busy || Boolean(query) || !after} onClick={() => after && void reorder(issue, after, 'after')} aria-label={`Move ${issue.key} down in ${column.name}`}>↓ Down</button>
                    <button type="button" disabled={busy} aria-expanded={activeIssue === issue.key} onClick={() => void openActions(issue.key)}>Change status</button>
                  </div>
                  {activeIssue === issue.key && <div className="transition-panel">
                    <h3>Available moves for {issue.key}</h3>
                    {transitionsLoading ? <p role="status">Checking available transitions…</p> : available.length === 0 ? <p>No board column transition is available from this issue.</p> : <ul>
                      {available.map((transition) => <li key={transition.id}>
                        <button type="button" disabled={busy || transition.hasScreen} onClick={() => void move(issue, transition)}>
                          Move to {statusToColumn.get(transition.to.id)} ({transition.name})
                        </button>
                        {transition.hasScreen && <span> Requires fields in Jira issue view</span>}
                      </li>)}
                    </ul>}
                  </div>}
                </article>
              </li>;
            })}
          </ol>}
        </section>;
      })}
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
