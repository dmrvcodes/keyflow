import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { router } from '@forge/bridge';
import {
  findBoardIssueByKey,
  getBoardConfig,
  getBoards,
  getIssueContext,
  getIssueStatus,
  getTransitions,
  loadBoardIssues,
  rankIssue,
  transitionIssue,
} from './jira';
import {
  buildColumns,
  columnNeighbors,
  contextSummary,
  describeLoad,
  keyToLookUp,
  parseContext,
  verifyRank,
  verifyTransition,
} from './logic';
import type { Board, BoardConfig, ContextItem, Issue, IssueContext, Transition } from './types';
import './styles.css';

function message(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

const RANK_RECHECK_DELAYS_MS = [600, 1200, 2400];

type Panel = { key: string; kind: 'actions' | 'context' };
type Lookup = { key: string; status: 'loading' | 'found' | 'missing' | 'error'; issue?: Issue; error?: string };
type ContextState = { key: string; status: 'loading' | 'ready' | 'error'; data?: IssueContext; error?: string };

function RelatedList({ title, items, hidden, empty }: { title: string; items: ContextItem[]; hidden: number; empty: string }) {
  return <section className="related">
    <h4>{title} ({items.length + hidden})</h4>
    {items.length === 0 ? <p className="empty">{empty}</p> : <ul>
      {items.map((item) => <li key={item.key}>
        <button type="button" className="issue-link" onClick={() => void router.open(`/browse/${item.key}`)} aria-label={`Open ${item.key} in Jira`}>{item.key}</button>
        {' '}{item.summary} <span className={item.done ? 'status done' : 'status'}>{item.status}{item.done ? ' (done)' : ''}</span>
      </li>)}
    </ul>}
    {hidden > 0 && <p className="empty">{hidden} more not shown. Open the issue in Jira to see all.</p>}
  </section>;
}

function ContextPanel({ issueKey, state }: { issueKey: string; state: ContextState | undefined }) {
  if (!state || state.key !== issueKey || state.status === 'loading') {
    return <div className="context-panel"><p role="status">Loading context for {issueKey}…</p></div>;
  }
  if (state.status === 'error' || !state.data) {
    return <div className="context-panel"><p role="alert">Could not load context for {issueKey}: {state.error ?? 'unknown error'}. This is a loading failure, not proof that there are no links.</p></div>;
  }
  const { data } = state;
  return <div className="context-panel">
    <h3>Context for {issueKey}</h3>
    <section className="related">
      <h4>Parent</h4>
      {data.parent
        ? <p>
          <button type="button" className="issue-link" onClick={() => void router.open(`/browse/${data.parent!.key}`)} aria-label={`Open ${data.parent.key} in Jira`}>{data.parent.key}</button>
          {' '}{data.parent.summary} <span className={data.parent.done ? 'status done' : 'status'}>{data.parent.status}</span>
        </p>
        : <p className="empty">No parent.</p>}
    </section>
    <RelatedList title="Blocked by" items={data.blockedBy} hidden={data.hiddenBlockedBy} empty="Not blocked by any visible issue." />
    <RelatedList title="Blocks" items={data.blocks} hidden={data.hiddenBlocks} empty="Does not block any visible issue." />
    <p className="empty">Links to issues you cannot view are not shown.{data.otherLinks > 0 ? ` ${data.otherLinks} other link${data.otherLinks === 1 ? '' : 's'} not shown.` : ''}</p>
  </div>;
}

function App() {
  const [boards, setBoards] = useState<Board[]>([]);
  const [boardId, setBoardId] = useState<number>();
  const [config, setConfig] = useState<BoardConfig>();
  const [issues, setIssues] = useState<Issue[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [query, setQuery] = useState('');
  const [lookup, setLookup] = useState<Lookup>();
  const [panel, setPanel] = useState<Panel>();
  const [transitions, setTransitions] = useState<Transition[]>([]);
  const [transitionsLoading, setTransitionsLoading] = useState(false);
  const [contextState, setContextState] = useState<ContextState>();
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState('');
  const focusTarget = useRef<string | undefined>(undefined);
  const transitionRequest = useRef(0);
  const contextRequest = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const available = await getBoards('');
        if (cancelled) return;
        setBoards(available);
        setBoardId(available[0]?.id);
        if (available.length === 0) {
          setNotice('No Jira Software boards are visible to you. Keyflow reads only the boards your Jira account can see. Open a Jira Software project that has a board, or create one in Jira, then reload this page.');
        }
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
    const boardType = boards.find((board) => board.id === boardId)?.type;
    setLoading(true);
    setError(undefined);
    setPanel(undefined);
    void Promise.all([getBoardConfig(boardId), loadBoardIssues(boardId, boardType)])
      .then(([boardConfig, result]) => {
        if (cancelled) return;
        const built = buildColumns(boardConfig.columnConfig.columns, result.issues);
        setConfig(boardConfig);
        setIssues(result.issues);
        setTruncated(result.truncated);
        setNotice(describeLoad(result.issues.length, result.issues.length - built.unmapped.length, built.unmapped.length, result.truncated, result.scope, result.fellBack));
      })
      .catch((cause: unknown) => { if (!cancelled) setError(message(cause)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [boardId]);

  useEffect(() => {
    if (!loading && focusTarget.current) {
      const target = document.getElementById(`issue-${focusTarget.current}`) ?? document.getElementById('board-content');
      target?.focus();
      focusTarget.current = undefined;
    }
  }, [loading, issues]);

  // The board list is capped at 500 issues. A whole issue key that is not in it is looked up on the board directly.
  useEffect(() => {
    const key = boardId && !loading ? keyToLookUp(query, issues) : undefined;
    if (!key || !boardId) {
      setLookup(undefined);
      return;
    }
    let cancelled = false;
    setLookup({ key, status: 'loading' });
    const timer = setTimeout(() => {
      void findBoardIssueByKey(boardId, key)
        .then((issue) => {
          if (cancelled) return;
          setLookup(issue ? { key, status: 'found', issue } : { key, status: 'missing' });
          setNotice(issue
            ? `${key} is on this board but not in the loaded list. It is shown first.`
            : `${key} was not found on this board. Check the key, or that you can view it.`);
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          setLookup({ key, status: 'error', error: message(cause) });
          setNotice(`Could not look up ${key}.`);
        });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [query, boardId, issues, loading]);

  const columnDefs = config?.columnConfig.columns ?? [];
  const built = useMemo(() => buildColumns(columnDefs, issues), [columnDefs, issues]);

  const matches = (issue: Issue): boolean => {
    const normalized = query.trim().toLocaleLowerCase();
    return !normalized || `${issue.key} ${issue.fields.summary}`.toLocaleLowerCase().includes(normalized);
  };
  const unmappedShown = built.unmapped.filter(matches);

  async function refresh(target?: string) {
    if (!boardId) throw new Error('No board selected.');
    focusTarget.current = target;
    const boardType = boards.find((board) => board.id === boardId)?.type;
    const result = await loadBoardIssues(boardId, boardType);
    setIssues(result.issues);
    setTruncated(result.truncated);
    return result;
  }

  async function loadTransitions(issueKey: string): Promise<void> {
    const requestId = ++transitionRequest.current;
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

  async function loadContext(issueKey: string): Promise<void> {
    const requestId = ++contextRequest.current;
    setContextState({ key: issueKey, status: 'loading' });
    try {
      const data = parseContext(await getIssueContext(issueKey));
      if (contextRequest.current !== requestId) return;
      setContextState({ key: issueKey, status: 'ready', data });
      setNotice(contextSummary(issueKey, data));
    } catch (cause) {
      if (contextRequest.current !== requestId) return;
      setContextState({ key: issueKey, status: 'error', error: message(cause) });
      setNotice(`Could not load context for ${issueKey}.`);
    }
  }

  function togglePanel(issueKey: string, kind: Panel['kind']): void {
    if (busy) return;
    if (panel?.key === issueKey && panel.kind === kind) {
      setPanel(undefined);
      return;
    }
    setPanel({ key: issueKey, kind });
    if (kind === 'actions') void loadTransitions(issueKey);
    else void loadContext(issueKey);
  }

  async function move(issue: Issue, transition: Transition, columnName: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice(`Moving ${issue.key}…`);
    try {
      await transitionIssue(issue.key, transition.id);
      const fresh = await getIssueStatus(issue.key);
      setPanel(undefined);
      await refresh(issue.key);
      if (verifyTransition(fresh, transition.to.id) === 'moved') {
        setNotice(`${issue.key} moved to ${columnName}. Jira confirms status ${fresh.fields.status.name}.`);
      } else {
        setNotice('');
        setError(`Jira accepted the transition, but ${issue.key} is now in status ${fresh?.fields.status.name ?? 'unknown'}, not ${transition.to.name}. A workflow rule may have changed it.`);
      }
    } catch (cause) {
      setNotice('');
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  async function reorder(issue: Issue, anchor: Issue, direction: 'before' | 'after', columnIndex: number, columnName: string): Promise<void> {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setNotice(`Moving ${issue.key} ${direction === 'before' ? 'up' : 'down'}…`);
    try {
      const outcome = await rankIssue(issue.key, anchor.key, direction, config?.ranking?.rankCustomFieldId);
      if (!outcome.ok) throw new Error(outcome.message ?? 'Jira did not change the order.');
      let result = await refresh(issue.key);
      let column = buildColumns(columnDefs, result.issues).columns[columnIndex];
      let verdict = verifyRank(column?.issues ?? [], issue.key, anchor.key, direction);
      // Jira can serve the old order for a moment after a rank change, so look again before calling it a failure.
      for (const delay of RANK_RECHECK_DELAYS_MS) {
        if (verdict !== 'not-reflected') break;
        setNotice(`Jira accepted the move of ${issue.key}. Waiting for the board to show the new order…`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        result = await refresh(issue.key);
        column = buildColumns(columnDefs, result.issues).columns[columnIndex];
        verdict = verifyRank(column?.issues ?? [], issue.key, anchor.key, direction);
      }
      if (verdict === 'confirmed') {
        const { position, total } = columnNeighbors(column.issues, issue.key);
        setNotice(`${issue.key} is now ${position} of ${total} in ${columnName}. Jira confirms the new order.`);
      } else {
        setNotice('');
        setError(verdict === 'missing'
          ? `Jira accepted the change, but ${issue.key} is no longer in ${columnName}, so the new order cannot be confirmed.`
          : `Jira accepted the change, but after several checks the board still shows ${issue.key} in its old place. Press Refresh and look again; this board may not be ordered by Rank.`);
      }
    } catch (cause) {
      setNotice('');
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  }

  const noColumns = !loading && boardId && config && columnDefs.length === 0;
  const emptyBoard = !loading && boardId && config && columnDefs.length > 0 && issues.length === 0;

  return <main>
    <a className="skip" href="#board-content">Skip to board</a>
    <header>
      <div className="eyebrow">KEYFLOW · JIRA ACCESSIBILITY</div>
      <h1>Board you can use without dragging</h1>
      <p>Hear each issue with its parent and blockers, change its status, and move it up or down, with keyboard or single clicks.</p>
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
        setError(undefined);
        void refresh()
          .then((result) => {
            const rebuilt = buildColumns(columnDefs, result.issues);
            setNotice(`Board refreshed. ${describeLoad(result.issues.length, result.issues.length - rebuilt.unmapped.length, rebuilt.unmapped.length, result.truncated, result.scope, result.fellBack)}`);
          })
          .catch((cause: unknown) => setError(message(cause)))
          .finally(() => setLoading(false));
      }}>Refresh</button>
    </div>

    <div className="feedback" role="status" aria-live="polite">{loading ? 'Loading board…' : notice}</div>
    {error && <div className="error" role="alert">{error}</div>}
    {truncated && <p className="warning">Showing the first 500 issues. To reach an issue outside them, type its full key in Find an issue. Rank controls at the loaded boundary may not represent the full board.</p>}

    <div id="board-content" tabIndex={-1}>
      {lookup?.status === 'error' && <p role="alert" className="error">Could not look up {lookup.key}: {lookup.error}</p>}
      {lookup?.status === 'found' && lookup.issue && <section className="column" aria-labelledby="lookup-heading">
        <h2 id="lookup-heading">Found by key <span className="count">1</span></h2>
        <p className="empty">This issue is on the board, but it is not in the {issues.length} issues loaded above, so ranking is not available for it.</p>
        <ol>
          <li>
            <article>
              <div className="issue-heading">
                <button id={`issue-${lookup.issue.key}`} className="issue-link" type="button" onClick={() => void router.open(`/browse/${lookup.issue!.key}`)} aria-label={`Open ${lookup.issue.key} in Jira`}>{lookup.issue.key}</button>
                <strong>{lookup.issue.fields.summary}</strong>
              </div>
              <p className="meta">{lookup.issue.fields.issuetype?.name ?? 'Issue'} · {lookup.issue.fields.status.name} · {lookup.issue.fields.assignee?.displayName ?? 'Unassigned'}</p>
              <div className="actions">
                <button type="button" aria-expanded={panel?.key === lookup.issue.key && panel.kind === 'context'} aria-disabled={busy} onClick={() => togglePanel(lookup.issue!.key, 'context')}>Issue context</button>
              </div>
              {panel?.key === lookup.issue.key && panel.kind === 'context' && <ContextPanel issueKey={lookup.issue.key} state={contextState} />}
            </article>
          </li>
        </ol>
      </section>}
      {noColumns && <p>This board has no configured columns.</p>}
      {emptyBoard && <p>This board has no issues. Add an issue in Jira and refresh.</p>}
      {built.columns.map((column) => {
        const displayed = column.issues.filter(matches);
        return <section className="column" aria-labelledby={`column-${column.index}`} key={`${column.name}-${column.index}`}>
          <h2 id={`column-${column.index}`}>{column.name} <span className="count">{displayed.length}</span></h2>
          {displayed.length === 0 ? <p className="empty">{query ? 'No matching issues.' : 'No issues in this column.'}</p> : <ol>
            {displayed.map((issue) => {
              const { position, total, before, after } = columnNeighbors(column.issues, issue.key);
              const available = transitions.filter((transition) => built.columnOfStatus.has(transition.to.id) && transition.to.id !== issue.fields.status.id);
              const actionsOpen = panel?.key === issue.key && panel.kind === 'actions';
              const contextOpen = panel?.key === issue.key && panel.kind === 'context';
              return <li key={issue.key}>
                <article>
                  <div className="issue-heading">
                    <button id={`issue-${issue.key}`} className="issue-link" type="button" onClick={() => void router.open(`/browse/${issue.key}`)} aria-label={`Open ${issue.key} in Jira`}>{issue.key}</button>
                    <strong>{issue.fields.summary}</strong>
                  </div>
                  <p className="meta">{issue.fields.issuetype?.name ?? 'Issue'} · {issue.fields.status.name} · {issue.fields.assignee?.displayName ?? 'Unassigned'} · {position} of {total} in {column.name}</p>
                  <div className="actions">
                    <button type="button" aria-expanded={contextOpen} aria-disabled={busy} onClick={() => togglePanel(issue.key, 'context')}>Issue context</button>
                    <button type="button" aria-disabled={busy || Boolean(query) || !before} onClick={() => { if (!busy && !query && before) void reorder(issue, before, 'before', column.index, column.name); }} aria-label={`Move ${issue.key} up in ${column.name}`}>↑ Up</button>
                    <button type="button" aria-disabled={busy || Boolean(query) || !after} onClick={() => { if (!busy && !query && after) void reorder(issue, after, 'after', column.index, column.name); }} aria-label={`Move ${issue.key} down in ${column.name}`}>↓ Down</button>
                    <button type="button" aria-expanded={actionsOpen} aria-disabled={busy} onClick={() => togglePanel(issue.key, 'actions')}>Change status</button>
                  </div>
                  {contextOpen && <ContextPanel issueKey={issue.key} state={contextState} />}
                  {actionsOpen && <div className="transition-panel">
                    <h3>Available moves for {issue.key}</h3>
                    {transitionsLoading ? <p role="status">Checking available transitions…</p> : available.length === 0 ? <p>No board column transition is available from this issue.</p> : <ul>
                      {available.map((transition) => {
                        const columnName = built.columns[built.columnOfStatus.get(transition.to.id) ?? 0]?.name ?? transition.to.name;
                        return <li key={transition.id}>
                          <button type="button" disabled={transition.hasScreen} aria-disabled={busy} onClick={() => void move(issue, transition, columnName)}>
                            Move to {columnName} ({transition.name})
                          </button>
                          {transition.hasScreen && <span> Requires fields in Jira issue view</span>}
                        </li>;
                      })}
                    </ul>}
                  </div>}
                </article>
              </li>;
            })}
          </ol>}
        </section>;
      })}

      {unmappedShown.length > 0 && <section className="column" aria-labelledby="unmapped-heading">
        <h2 id="unmapped-heading">Not in a board column <span className="count">{unmappedShown.length}</span></h2>
        <p className="empty">These issues are on the board, but their status is not mapped to any column, so Jira does not show them in a column either.</p>
        <ol>
          {unmappedShown.map((issue) => <li key={issue.key}>
            <article>
              <div className="issue-heading">
                <button id={`issue-${issue.key}`} className="issue-link" type="button" onClick={() => void router.open(`/browse/${issue.key}`)} aria-label={`Open ${issue.key} in Jira`}>{issue.key}</button>
                <strong>{issue.fields.summary}</strong>
              </div>
              <p className="meta">{issue.fields.issuetype?.name ?? 'Issue'} · {issue.fields.status.name} · {issue.fields.assignee?.displayName ?? 'Unassigned'}</p>
            </article>
          </li>)}
        </ol>
      </section>}
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
