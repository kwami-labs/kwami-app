import { describe, expect, it } from 'vitest';
import { describeArguments, needsApproval } from '@/lib/mcpApproval';

const tool = (name: string, annotations?: Record<string, boolean>) => ({ name, annotations });

describe('needsApproval', () => {
  it.each([
    ['notion-get-page', undefined, false],
    ['listPayments', undefined, false],
    ['API_search_pages', undefined, false],
    ['anything', { readOnlyHint: true }, false],
    ['create_task', { destructiveHint: false }, false],
    // By the spec, a tool that says nothing may be destructive.
    ['create_task', undefined, true],
    ['delete_page', { readOnlyHint: false, destructiveHint: true }, true],
    ['get_and_delete', undefined, true],
    ['search', { destructiveHint: true }, true],
  ])('%s %o asks: %s', (name, annotations, asks) => {
    expect(needsApproval(tool(name, annotations))).toBe(asks);
  });

  it('asks for every change where money moves, whatever the tool says', () => {
    expect(needsApproval(tool('create_invoice', { destructiveHint: false }), true)).toBe(true);
    expect(needsApproval(tool('list_invoices'), true)).toBe(false);
  });
});

describe('describeArguments', () => {
  it('shows what would be sent, and not endlessly', () => {
    expect(describeArguments({ title: 'Milk', labels: ['a'], due: null, note: '' })).toBe(
      'title: Milk\nlabels: ["a"]',
    );
    expect(describeArguments({ text: 'x'.repeat(5000) })).toHaveLength(601);
  });
});
