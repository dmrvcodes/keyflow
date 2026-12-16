// Pure logic for Keyflow. No Forge or React imports, so it runs under plain Node in tests.
import type {
  BoardColumn,
  ColumnView,
  ContextItem,
  ContextResponse,
  Issue,
  IssueContext,
  IssueStatusOnly,
  LinkedIssue,
  RankOutcome,
} from './types';

export const MAX_CONTEXT_ITEMS = 10;

/** Group board issues into the board's columns. Issues whose status is in no column are returned separately. */
export function buildColumns(columns: BoardColumn[], issues: Issue[]) {
  const columnOfStatus = new Map<string, number>();
  columns.forEach((column, index) => column.statuses.forEach((status) => columnOfStatus.set(status.id, index)));
  const views: ColumnView[] = columns.map((column, index) => ({ index, name: column.name, issues: [] }));
  const unmapped: Issue[] = [];
  for (const issue of issues) {
    const index = columnOfStatus.get(issue.fields.status.id);
    if (index === undefined) unmapped.push(issue);
    else views[index].issues.push(issue);
  }
  return { columns: views, unmapped, columnOfStatus };
}

/** Neighbours of an issue within its column, plus a 1-based position, for the rank controls and announcements. */
export function columnNeighbors(columnIssues: Issue[], key: string) {
  const index = columnIssues.findIndex((issue) => issue.key === key);
  if (index === -1) return { position: 0, total: columnIssues.length, before: undefined, after: undefined };
  return {
    position: index + 1,
    total: columnIssues.length,
    before: columnIssues[index - 1],
    after: columnIssues[index + 1],
  };
}

/**
 * Turn the answer of PUT /rest/agile/1.0/issue/rank into success or failure.
 * 204 means done. 207 means partial: every entry must be 200 without errors, otherwise it is a failure.
 * A 207 body that cannot be read is treated as a failure, never as success.
 */
export function interpretRankResponse(status: number, body: unknown): RankOutcome {
  if (status === 204 || status === 200) return { ok: true };
  if (status === 207) {
    const entries = (body as { entries?: unknown } | undefined)?.entries;
    if (!Array.isArray(entries) || entries.length === 0) {
      return { ok: false, message: 'Jira returned a partial result that could not be read. The order may not have changed.' };
    }
    const failed = entries.filter((entry) => {
      const e = entry as { status?: number; errors?: unknown };
      return e?.status !== 200 || (Array.isArray(e?.errors) && e.errors.length > 0);
    });
    if (failed.length === 0) return { ok: true };
    const names = failed.map((entry) => String((entry as { issueKey?: string; issueId?: unknown }).issueKey ?? (entry as { issueId?: unknown }).issueId ?? 'an issue'));
    const detail = failed
      .flatMap((entry) => ((entry as { errors?: unknown[] }).errors ?? []).filter((x): x is string => typeof x === 'string'))
      .join(' ');
    return { ok: false, message: `Jira could not reorder ${names.join(', ')}${detail ? `: ${detail}` : '.'}` };
  }
  return { ok: false, message: `Jira returned status ${status}.` };
}

/** After a transition, did the freshly read issue end up in the expected status? */
export function verifyTransition(fresh: IssueStatusOnly | undefined, expectedStatusId: string): 'moved' | 'unchanged' | 'missing' {
  if (!fresh) return 'missing';
  return fresh.fields.status.id === expectedStatusId ? 'moved' : 'unchanged';
}

/** After a rank change, does the freshly read column show the issue on the requested side of the anchor? */
export function verifyRank(
  columnIssues: Issue[],
  key: string,
  anchorKey: string,
  direction: 'before' | 'after',
): 'confirmed' | 'not-reflected' | 'missing' {
  const issueIndex = columnIssues.findIndex((issue) => issue.key === key);
  const anchorIndex = columnIssues.findIndex((issue) => issue.key === anchorKey);
  if (issueIndex === -1 || anchorIndex === -1) return 'missing';
  const ok = direction === 'before' ? issueIndex < anchorIndex : issueIndex > anchorIndex;
  return ok ? 'confirmed' : 'not-reflected';
}

function toItem(issue?: LinkedIssue): ContextItem | undefined {
  if (!issue?.key) return undefined;
  return {
    key: issue.key,
    summary: issue.fields?.summary ?? '(no summary)',
    status: issue.fields?.status?.name ?? 'Unknown status',
    done: issue.fields?.status?.statusCategory?.key === 'done',
  };
}

/**
 * Read parent and blocker relations from one Jira issue response (one level only).
 * An entry with `inwardIssue` means "this issue <inward phrase> that issue", for example "is blocked by".
 * An entry with `outwardIssue` uses the outward phrase, for example "blocks".
 * Links of other types are counted in `otherLinks` so the UI can say they exist.
 */
export function parseContext(raw: ContextResponse | undefined): IssueContext {
  const fields = raw?.fields ?? {};
  const blockedBy: ContextItem[] = [];
  const blocks: ContextItem[] = [];
  const seen = new Set<string>();
  let otherLinks = 0;
  for (const link of fields.issuelinks ?? []) {
    const inward = toItem(link.inwardIssue);
    const outward = toItem(link.outwardIssue);
    const target = inward ?? outward;
    if (!target) continue;
    const phrase = (inward ? link.type?.inward : link.type?.outward) ?? '';
    let bucket: ContextItem[] | undefined;
    let tag = '';
    if (inward && /blocked by/i.test(phrase)) { bucket = blockedBy; tag = 'b'; }
    else if (outward && /^blocks\b/i.test(phrase)) { bucket = blocks; tag = 'k'; }
    if (!bucket) { otherLinks += 1; continue; }
    const id = `${tag}:${target.key}`;
    if (seen.has(id)) continue;
    seen.add(id);
    bucket.push(target);
  }
  return {
    parent: toItem(fields.parent),
    blockedBy: blockedBy.slice(0, MAX_CONTEXT_ITEMS),
    blocks: blocks.slice(0, MAX_CONTEXT_ITEMS),
    hiddenBlockedBy: Math.max(0, blockedBy.length - MAX_CONTEXT_ITEMS),
    hiddenBlocks: Math.max(0, blocks.length - MAX_CONTEXT_ITEMS),
    otherLinks,
  };
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** One sentence for the live region, so a screen reader user hears the whole context at once. */
export function contextSummary(key: string, context: IssueContext): string {
  const parts: string[] = [];
  parts.push(context.parent ? `Parent ${context.parent.key}, ${context.parent.summary}, ${context.parent.status}.` : 'No parent.');
  if (context.blockedBy.length === 0) {
    parts.push('Not blocked by any visible issue.');
  } else {
    const open = context.blockedBy.filter((item) => !item.done).length;
    const list = context.blockedBy.map((item) => `${item.key} ${item.status}`).join(', ');
    parts.push(`Blocked by ${plural(context.blockedBy.length + context.hiddenBlockedBy, 'issue', 'issues')}, ${open} still open: ${list}.`);
  }
  if (context.blocks.length === 0) {
    parts.push('Does not block any visible issue.');
  } else {
    const list = context.blocks.map((item) => `${item.key} ${item.status}`).join(', ');
    parts.push(`Blocks ${plural(context.blocks.length + context.hiddenBlocks, 'issue', 'issues')}: ${list}.`);
  }
  if (context.otherLinks > 0) parts.push(`${plural(context.otherLinks, 'other link', 'other links')} not shown.`);
  return `${key} context. ${parts.join(' ')}`;
}

export type BoardScope = 'active-sprint' | 'all';

/**
 * What a board shows in Jira. A scrum board shows the active sprint, while the board issues endpoint also returns
 * backlog and closed-sprint issues, so scrum boards are limited to the active sprint to match Jira's own view.
 */
export function boardScope(type: string | undefined): BoardScope {
  return type === 'scrum' ? 'active-sprint' : 'all';
}

/** One sentence about what was loaded, including issues that are not in any column. */
export function describeLoad(
  total: number,
  inColumns: number,
  unmapped: number,
  truncated: boolean,
  scope: BoardScope = 'all',
  fellBack = false,
): string {
  const count = plural(total, 'issue', 'issues');
  const head = fellBack
    ? `No issues in the active sprint, so all board issues are shown: ${count} loaded`
    : scope === 'active-sprint' ? `${count} in the active sprint loaded` : `${count} loaded`;
  const base = `${head}, ${inColumns} in board columns`;
  const extra = unmapped > 0 ? `, ${unmapped} not in any column (listed separately)` : '';
  return `${base}${extra}${truncated ? '. Showing the first 500 only' : ''}.`;
}

const ISSUE_KEY = /^[A-Za-z][A-Za-z0-9_]*-\d+$/;

/**
 * The issue key to ask Jira about, when the search text is a whole issue key that the loaded list does not contain.
 * The board loads at most 500 issues, so older or finished issues can be missing; a key search reaches them directly.
 */
export function keyToLookUp(query: string, loaded: readonly { key: string }[]): string | undefined {
  const text = query.trim();
  if (!ISSUE_KEY.test(text)) return undefined;
  const key = text.toUpperCase();
  return loaded.some((issue) => issue.key.toUpperCase() === key) ? undefined : key;
}
