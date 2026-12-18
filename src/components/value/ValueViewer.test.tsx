// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ValueViewer } from './ValueViewer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.UTC(2026, 11, 18, 10, 0, 0);
const b64url = (text: string) => Buffer.from(text, 'utf8').toString('base64url');
const jwt = (payload: object) =>
  `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify(payload))}.c2ln`;

let clipboard: string[];

beforeEach(() => {
  clipboard = [];
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(async (text: string) => void clipboard.push(text)) }
  });
});

afterEach(() => {
  cleanup();
});

async function click(element: Element) {
  await act(async () => {
    fireEvent.click(element);
  });
}

describe('ValueViewer', () => {
  it('shows a JWT payload with expiry status, and the header and raw tabs', async () => {
    const exp = Math.floor(NOW / 1000) + 2 * 3600;
    render(
      <ValueViewer name="id_token" raw={jwt({ sub: 'u_42', role: 'admin', exp })} nowMs={NOW} />
    );

    expect(screen.getByText('JWT')).toBeTruthy();
    expect(screen.getByText(/Expires/)).toBeTruthy();
    // Shown in the status banner and next to the exp claim in the tree.
    expect(screen.getAllByText('in 2 hours', { exact: false })).toHaveLength(2);
    expect(screen.getByText(/Signature not verified/)).toBeTruthy();
    expect(screen.getByRole('tree', { name: 'id_token JWT payload' })).toBeTruthy();
    expect(screen.getByText('"admin"')).toBeTruthy();

    await click(screen.getByRole('tab', { name: 'Header' }));
    expect(screen.getByText('"RS256"')).toBeTruthy();

    await click(screen.getByRole('tab', { name: 'Raw' }));
    expect(screen.getByText(/^eyJ/)).toBeTruthy();
  });

  it('copies a leaf value, a subtree, a key and paths from the tree', async () => {
    render(
      <ValueViewer
        name="prefs"
        raw={'{"user":{"name":"Ada","roles":["admin","dev"]}}'}
        nowMs={NOW}
      />
    );

    await click(screen.getByRole('button', { name: 'Copy “name”' }));
    expect(clipboard.at(-1)).toBe('Ada');

    await click(screen.getByRole('button', { name: 'Copy “roles” object' }));
    expect(clipboard.at(-1)).toBe('[\n  "admin",\n  "dev"\n]');

    await click(screen.getByRole('button', { name: 'More copy options for roles' }));
    const menu = screen.getByRole('menu');
    await click(within(menu).getByRole('menuitem', { name: /Copy jq path/ }));
    expect(clipboard.at(-1)).toBe('.user.roles');

    await click(screen.getByRole('button', { name: 'More copy options for name' }));
    await click(within(screen.getByRole('menu')).getByRole('menuitem', { name: /Copy key/ }));
    expect(clipboard.at(-1)).toBe('name');

    expect(screen.getByRole('status').textContent).toContain('Copied key');
  });

  it('supports keyboard navigation and copy shortcuts', async () => {
    render(<ValueViewer name="prefs" raw={'{"a":{"b":1},"c":"two"}'} nowMs={NOW} />);
    const items = screen.getAllByRole('treeitem');
    const first = items[0]!;
    act(() => first.focus());

    await act(async () => {
      fireEvent.keyDown(first, { key: 'ArrowLeft' });
    });
    expect(screen.getAllByRole('treeitem')).toHaveLength(2);

    await act(async () => {
      fireEvent.keyDown(first, { key: 'ArrowRight' });
    });
    expect(screen.getAllByRole('treeitem')).toHaveLength(3);

    await act(async () => {
      fireEvent.keyDown(first, { key: 'p' });
    });
    expect(clipboard.at(-1)).toBe('$.a');

    await act(async () => {
      fireEvent.keyDown(first, { key: 'c' });
    });
    expect(clipboard.at(-1)).toBe('{\n  "b": 1\n}');
  });

  it('expands JSON nested inside a string field', async () => {
    render(
      <ValueViewer name="state" raw={JSON.stringify({ prefs: '{"theme":"dark"}' })} nowMs={NOW} />
    );
    await click(screen.getByRole('button', { name: /^JSON/ }));
    expect(screen.getByRole('tree', { name: 'state value, prefs decoded' })).toBeTruthy();
    expect(screen.getByText('"dark"')).toBeTruthy();
  });

  it('annotates timestamps in the tree and in scalar values', () => {
    const { unmount } = render(<ValueViewer name="t" raw={'{"exp":1796070991}'} nowMs={NOW} />);
    // 1796070991 is 2026-12-01, before the fixed clock.
    expect(screen.getByText(/Dec 1, 2026.* · 18 days ago/)).toBeTruthy();
    unmount();

    render(<ValueViewer name="_octo" raw="GH1.1.379683006.1796070991" nowMs={NOW} />);
    expect(screen.getByText('Contains a timestamp')).toBeTruthy();
  });

  it('decodes URL-encoded text and copies the decoded value', async () => {
    render(<ValueViewer name="tz" raw="Asia%2FCalcutta" nowMs={NOW} />);
    expect(screen.getByText('Asia/Calcutta')).toBeTruthy();
    await click(screen.getByRole('button', { name: 'Copy value' }));
    expect(clipboard.at(-1)).toBe('Asia/Calcutta');
  });

  it('shows form-encoded values as a tree', () => {
    render(<ValueViewer name="q" raw="lang=en&tag=a&tag=b" nowMs={NOW} />);
    expect(screen.getByText('Form')).toBeTruthy();
    expect(screen.getByText('"en"')).toBeTruthy();
  });
});
