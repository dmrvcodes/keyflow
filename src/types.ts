export interface Board {
  id: number;
  name: string;
  type: 'scrum' | 'kanban' | 'simple';
}

export interface BoardColumn {
  name: string;
  statuses: Array<{ id: string }>;
}

export interface BoardConfig {
  columnConfig: { columns: BoardColumn[] };
  ranking?: { rankCustomFieldId?: number };
}

export interface Issue {
  id: string;
  key: string;
  fields: {
    summary: string;
    status: { id: string; name: string };
    assignee?: { displayName: string } | null;
    issuetype?: { name: string };
  };
}

export interface IssueStatusOnly {
  key: string;
  fields: { status: { id: string; name: string } };
}

export interface Transition {
  id: string;
  name: string;
  to: { id: string; name: string };
  hasScreen?: boolean;
  isAvailable?: boolean;
}

/** An issue as it appears inside `parent` or `issuelinks` of the Jira issue response. */
export interface LinkedIssue {
  key?: string;
  fields?: {
    summary?: string;
    status?: { name?: string; statusCategory?: { key?: string } };
  };
}

export interface IssueLinkRaw {
  type?: { name?: string; inward?: string; outward?: string };
  inwardIssue?: LinkedIssue;
  outwardIssue?: LinkedIssue;
}

export interface ContextResponse {
  fields?: { parent?: LinkedIssue; issuelinks?: IssueLinkRaw[] };
}

export interface ContextItem {
  key: string;
  summary: string;
  status: string;
  done: boolean;
}

export interface IssueContext {
  parent?: ContextItem;
  blockedBy: ContextItem[];
  blocks: ContextItem[];
  /** Items beyond the display cap, so the UI never silently hides links. */
  hiddenBlockedBy: number;
  hiddenBlocks: number;
  /** Links of other types (relates to, clones, duplicates...). They are counted, not listed. */
  otherLinks: number;
}

export interface RankOutcome {
  ok: boolean;
  message?: string;
}

export interface ColumnView {
  index: number;
  name: string;
  issues: Issue[];
}
