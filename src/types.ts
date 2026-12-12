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

export interface Transition {
  id: string;
  name: string;
  to: { id: string; name: string };
  hasScreen?: boolean;
  isAvailable?: boolean;
}
