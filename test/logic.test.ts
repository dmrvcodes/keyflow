import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CONTEXT_ITEMS,
  boardScope,
  buildColumns,
  columnNeighbors,
  contextSummary,
  describeLoad,
  interpretRankResponse,
  keyToLookUp,
  parseContext,
  verifyRank,
  verifyTransition,
} from '../src/logic.ts';

const issue = (key: string, statusId: string) => ({
  id: key.replace(/\D/g, ''),
  key,
  fields: { summary: `Summary of ${key}`, status: { id: statusId, name: `Status ${statusId}` } },
});

describe('buildColumns', () => {
  const columns = [
    { name: 'To Do', statuses: [{ id: '1' }] },
    { name: 'In Progress', statuses: [{ id: '2' }, { id: '3' }] },
    { name: 'Done', statuses: [{ id: '4' }] },
  ];

  test('groups issues by column and keeps their order', () => {
    const built = buildColumns(columns, [issue('A-1', '2'), issue('A-2', '1'), issue('A-3', '3'), issue('A-4', '2')]);
    assert.deepEqual(built.columns.map((c) => c.issues.map((i) => i.key)), [['A-2'], ['A-1', 'A-3', 'A-4'], []]);
    assert.equal(built.unmapped.length, 0);
  });

  test('issues with a status in no column are returned, not dropped', () => {
    const built = buildColumns(columns, [issue('A-1', '1'), issue('A-9', '99')]);
    assert.deepEqual(built.unmapped.map((i) => i.key), ['A-9']);
    assert.equal(built.columns[0].issues.length, 1);
  });

  test('two columns with the same name stay separate', () => {
    const built = buildColumns(
      [{ name: 'Review', statuses: [{ id: '1' }] }, { name: 'Review', statuses: [{ id: '2' }] }],
      [issue('A-1', '1'), issue('A-2', '2')],
    );
    assert.deepEqual(built.columns.map((c) => [c.index, c.issues.length]), [[0, 1], [1, 1]]);
  });

  test('a board with no columns puts everything in unmapped', () => {
    const built = buildColumns([], [issue('A-1', '1')]);
    assert.equal(built.columns.length, 0);
    assert.equal(built.unmapped.length, 1);
  });
});

describe('columnNeighbors', () => {
  const list = [issue('A-1', '1'), issue('A-2', '1'), issue('A-3', '1')];

  test('first, middle and last positions', () => {
    assert.deepEqual(
      [columnNeighbors(list, 'A-1'), columnNeighbors(list, 'A-2'), columnNeighbors(list, 'A-3')].map((n) => [n.position, n.before?.key, n.after?.key]),
      [[1, undefined, 'A-2'], [2, 'A-1', 'A-3'], [3, 'A-2', undefined]],
    );
  });

  test('an issue that is not in the column has no position and no neighbours', () => {
    const n = columnNeighbors(list, 'Z-9');
    assert.deepEqual([n.position, n.before, n.after, n.total], [0, undefined, undefined, 3]);
  });
});

describe('interpretRankResponse', () => {
  test('204 is success', () => {
    assert.deepEqual(interpretRankResponse(204, undefined), { ok: true });
  });

  test('207 with all entries 200 is success', () => {
    assert.equal(interpretRankResponse(207, { entries: [{ issueKey: 'A-1', status: 200 }] }).ok, true);
  });

  test('207 with one failed entry is a failure that names the issue and the reason', () => {
    const outcome = interpretRankResponse(207, {
      entries: [{ issueKey: 'A-1', status: 200 }, { issueKey: 'A-2', status: 503, errors: ['Rank field is locked.'] }],
    });
    assert.equal(outcome.ok, false);
    assert.match(outcome.message ?? '', /A-2/);
    assert.match(outcome.message ?? '', /Rank field is locked/);
    assert.doesNotMatch(outcome.message ?? '', /A-1/);
  });

  test('a 200 entry that still carries errors is a failure', () => {
    assert.equal(interpretRankResponse(207, { entries: [{ issueKey: 'A-1', status: 200, errors: ['x'] }] }).ok, false);
  });

  test('a 207 body that cannot be read is never success', () => {
    for (const body of [undefined, null, {}, { entries: [] }, 'oops']) {
      assert.equal(interpretRankResponse(207, body).ok, false);
    }
  });

  test('other statuses are failures', () => {
    assert.equal(interpretRankResponse(500, undefined).ok, false);
  });
});

describe('verifyTransition and verifyRank', () => {
  test('verifyTransition compares the freshly read status with the expected one', () => {
    const fresh = (id: string) => ({ key: 'A-1', fields: { status: { id, name: 'x' } } });
    assert.equal(verifyTransition(fresh('3'), '3'), 'moved');
    assert.equal(verifyTransition(fresh('2'), '3'), 'unchanged');
    assert.equal(verifyTransition(undefined, '3'), 'missing');
  });

  test('verifyRank checks the order in the freshly read column', () => {
    const column = [issue('A-1', '1'), issue('A-2', '1'), issue('A-3', '1')];
    assert.equal(verifyRank(column, 'A-1', 'A-2', 'before'), 'confirmed');
    assert.equal(verifyRank(column, 'A-3', 'A-2', 'after'), 'confirmed');
    assert.equal(verifyRank(column, 'A-3', 'A-2', 'before'), 'not-reflected');
    assert.equal(verifyRank(column, 'A-9', 'A-2', 'before'), 'missing');
  });
});

describe('parseContext', () => {
  const linked = (key: string, status = 'To Do', category = 'new') => ({
    key,
    fields: { summary: `Summary of ${key}`, status: { name: status, statusCategory: { key: category } } },
  });
  const blocksType = { name: 'Blocks', inward: 'is blocked by', outward: 'blocks' };

  test('reads the parent', () => {
    const ctx = parseContext({ fields: { parent: linked('E-1', 'In Progress', 'indeterminate') } });
    assert.deepEqual(ctx.parent, { key: 'E-1', summary: 'Summary of E-1', status: 'In Progress', done: false });
  });

  test('inward "is blocked by" goes to blockedBy and outward "blocks" goes to blocks', () => {
    const ctx = parseContext({
      fields: {
        issuelinks: [
          { type: blocksType, inwardIssue: linked('B-1', 'Done', 'done') },
          { type: blocksType, outwardIssue: linked('B-2') },
        ],
      },
    });
    assert.deepEqual(ctx.blockedBy.map((i) => [i.key, i.done]), [['B-1', true]]);
    assert.deepEqual(ctx.blocks.map((i) => i.key), ['B-2']);
    assert.equal(ctx.otherLinks, 0);
  });

  test('links of other types are counted but not listed', () => {
    const ctx = parseContext({
      fields: { issuelinks: [{ type: { name: 'Relates', inward: 'relates to', outward: 'relates to' }, outwardIssue: linked('R-1') }] },
    });
    assert.deepEqual([ctx.blockedBy.length, ctx.blocks.length, ctx.otherLinks], [0, 0, 1]);
  });

  test('duplicate links to the same issue are listed once', () => {
    const link = { type: blocksType, inwardIssue: linked('B-1') };
    assert.equal(parseContext({ fields: { issuelinks: [link, link] } }).blockedBy.length, 1);
  });

  test('missing fields do not throw and give empty context', () => {
    for (const raw of [undefined, {}, { fields: {} }, { fields: { issuelinks: [{}] } }]) {
      const ctx = parseContext(raw);
      assert.deepEqual([ctx.parent, ctx.blockedBy.length, ctx.blocks.length], [undefined, 0, 0]);
    }
  });

  test('a long list is capped and the hidden count is reported', () => {
    const many = Array.from({ length: MAX_CONTEXT_ITEMS + 3 }, (_, i) => ({ type: blocksType, inwardIssue: linked(`B-${i + 1}`) }));
    const ctx = parseContext({ fields: { issuelinks: many } });
    assert.equal(ctx.blockedBy.length, MAX_CONTEXT_ITEMS);
    assert.equal(ctx.hiddenBlockedBy, 3);
  });
});

describe('spoken summaries', () => {
  test('contextSummary names parent, open blockers and what the issue blocks', () => {
    const ctx = parseContext({
      fields: {
        parent: { key: 'E-1', fields: { summary: 'Checkout', status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } } },
        issuelinks: [
          { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'B-1', fields: { summary: 's', status: { name: 'To Do', statusCategory: { key: 'new' } } } } },
          { type: { inward: 'is blocked by', outward: 'blocks' }, inwardIssue: { key: 'B-2', fields: { summary: 's', status: { name: 'Done', statusCategory: { key: 'done' } } } } },
        ],
      },
    });
    const text = contextSummary('A-1', ctx);
    assert.match(text, /A-1 context\./);
    assert.match(text, /Parent E-1, Checkout, In Progress\./);
    assert.match(text, /Blocked by 2 issues, 1 still open: B-1 To Do, B-2 Done\./);
    assert.match(text, /Does not block any visible issue\./);
  });

  test('contextSummary says so when there is nothing, instead of staying silent', () => {
    assert.equal(
      contextSummary('A-1', parseContext({})),
      'A-1 context. No parent. Not blocked by any visible issue. Does not block any visible issue.',
    );
  });

  test('describeLoad reports unmapped and truncated issues', () => {
    assert.equal(describeLoad(12, 12, 0, false), '12 issues loaded, 12 in board columns.');
    assert.equal(describeLoad(12, 10, 2, true), '12 issues loaded, 10 in board columns, 2 not in any column (listed separately). Showing the first 500 only.');
    assert.equal(describeLoad(1, 1, 0, false), '1 issue loaded, 1 in board columns.');
    assert.equal(describeLoad(7, 7, 0, false, 'active-sprint'), '7 issues in the active sprint loaded, 7 in board columns.');
    assert.equal(
      describeLoad(12, 12, 0, false, 'all', true),
      'No issues in the active sprint, so all board issues are shown: 12 issues loaded, 12 in board columns.',
    );
  });

  test('boardScope limits scrum boards to the active sprint and leaves other boards whole', () => {
    assert.equal(boardScope('scrum'), 'active-sprint');
    assert.equal(boardScope('kanban'), 'all');
    assert.equal(boardScope('simple'), 'all');
    assert.equal(boardScope(undefined), 'all');
  });
  test('keyToLookUp asks Jira only for a whole issue key that is not loaded', () => {
    const loaded = [{ key: 'PLAT-1' }, { key: 'PLAT-2' }];
    assert.equal(keyToLookUp('PLAT-14870', loaded), 'PLAT-14870');
    assert.equal(keyToLookUp('  plat-14870 ', loaded), 'PLAT-14870');
    assert.equal(keyToLookUp('PLAT-2', loaded), undefined);
    assert.equal(keyToLookUp('plat-2', loaded), undefined);
    assert.equal(keyToLookUp('notifications', loaded), undefined);
    assert.equal(keyToLookUp('PLAT-', loaded), undefined);
    assert.equal(keyToLookUp('PLAT-1 OR 1=1', loaded), undefined);
    assert.equal(keyToLookUp('PLAT-1" OR key = "PLAT-2', loaded), undefined);
    assert.equal(keyToLookUp('', loaded), undefined);
  });
});
