import { describe, expect, it } from 'vitest';
import { friendlyError, isDestructive } from './friendlyError';

describe('friendlyError', () => {
  it('names an unknown tool and says what to do, keeping the raw text', () => {
    const r = friendlyError("422: reference_not_found: agent references undefined tool 'list_search_indexes'");
    expect(r).toMatch(/^list_search_indexes is not a tool of this tenant's KAP configuration/);
    expect(r).toContain('Details: 422: reference_not_found');
  });

  it('explains time limits', () => {
    expect(friendlyError('The workflow ran longer than its time limit (60 s).')).toMatch(/^It took longer than the time limit\. Raise the timeout/);
  });

  it('explains unreachable servers and sign-in problems', () => {
    expect(friendlyError('TypeError: Failed to fetch')).toMatch(/^The server could not be reached/);
    expect(friendlyError('401 Unauthorized. Please log in.')).toMatch(/^Your sign-in or API token/);
  });

  it('leaves plain messages unchanged', () => {
    expect(friendlyError('Enter a name.')).toBe('Enter a name.');
    expect(friendlyError('')).toBe('');
  });

  it('shortens very long details', () => {
    const r = friendlyError('Failed to fetch ' + 'x'.repeat(500));
    expect(r.length).toBeLessThan(400);
    expect(r.endsWith('…')).toBe(true);
  });
});

describe('isDestructive', () => {
  it('marks actions that delete, stop or remove', () => {
    for (const l of ['Delete', 'Remove from group', 'Revoke', 'Cancel run', 'Disable now', 'Replace them with these']) expect(isDestructive(l)).toBe(true);
  });
  it('leaves safe actions alone', () => {
    for (const l of ['Run evaluation', 'Enable', 'Reactivate', 'Restore', 'Open', 'Save']) expect(isDestructive(l)).toBe(false);
  });
});
