import type { AppState } from '../state/app-state';
import type { AppController } from '../state/controller';
import { selectCookieGroups, selectVisibleCookies, selectVisibleStorage } from '../state/selectors';
import { isCookiePinned } from '../../app/cookie-data.js';
import { setThemeChoice, readThemeChoice } from './theme';

export interface Command {
  id: string;
  label: string;
  section: 'Actions' | 'Export' | 'Delete' | 'View' | 'Go to';
  hint?: string;
  /** Shown in the ⋯ menu as well as the palette. */
  inMenu?: boolean;
  danger?: boolean;
  run(): void;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Every action available right now, in display order. */
const FILTER_COMMANDS = {
  pinned: 'Show pinned cookies',
  session: 'Show session cookies',
  issues: 'Show cookies with warnings',
  partitioned: 'Show partitioned cookies'
} as const;

export function buildCommands(state: AppState, controller: AppController): Command[] {
  const commands: Command[] = [];
  const isCookies = state.scope === 'cookies';
  const canEditStorage = !isCookies && state.storage.status === 'ready';

  if (isCookies) {
    const visible = selectVisibleCookies(state);
    const sessions = visible.filter((cookie) => cookie.session || !cookie.expirationDate);
    const unpinned = visible.filter((cookie) => !isCookiePinned(state.cookiePins, cookie));
    const where = state.siteMode === 'all' ? '' : ` on ${state.tab.domain}`;

    commands.push(
      {
        id: 'add',
        label: 'Add cookie',
        section: 'Actions',
        hint: 'N',
        run: () => controller.open({ kind: 'cookie-editor', cookie: null })
      },
      {
        id: 'import',
        label: 'Import…',
        section: 'Actions',
        inMenu: true,
        run: () => controller.open({ kind: 'import' })
      },
      {
        id: 'profiles',
        label: 'Profiles…',
        section: 'Actions',
        inMenu: true,
        run: () => controller.open({ kind: 'profiles' })
      },
      {
        id: 'export-file',
        label: `Export ${plural(visible.length, 'cookie')}…`,
        section: 'Export',
        inMenu: true,
        run: () => controller.open({ kind: 'export', cookies: visible })
      },
      {
        id: 'export-clipboard',
        label: `Copy ${plural(visible.length, 'cookie')} as JSON`,
        section: 'Export',
        inMenu: true,
        run: () => void controller.exportCookies(visible, 'clipboard')
      }
    );
    if (visible.length) {
      commands.push({
        id: 'delete-shown',
        label: `Delete ${plural(visible.length, 'shown cookie')}…`,
        section: 'Delete',
        inMenu: true,
        danger: true,
        run: () =>
          controller.open({
            kind: 'confirm-delete',
            title: `Delete ${plural(visible.length, 'cookie')}${where}?`,
            cookies: visible
          })
      });
    }
    if (sessions.length && sessions.length !== visible.length) {
      commands.push({
        id: 'delete-session',
        label: `Delete ${plural(sessions.length, 'session cookie')}…`,
        section: 'Delete',
        danger: true,
        run: () =>
          controller.open({
            kind: 'confirm-delete',
            title: `Delete ${plural(sessions.length, 'session cookie')}${where}?`,
            cookies: sessions
          })
      });
    }
    if (unpinned.length && unpinned.length !== visible.length) {
      commands.push({
        id: 'delete-unpinned',
        label: `Delete ${plural(unpinned.length, 'unpinned cookie')}…`,
        section: 'Delete',
        danger: true,
        run: () =>
          controller.open({
            kind: 'confirm-delete',
            title: `Delete ${plural(unpinned.length, 'unpinned cookie')}${where}?`,
            cookies: unpinned
          })
      });
    }
  } else {
    const entries = selectVisibleStorage(state);
    const area = state.scope as 'localStorage' | 'sessionStorage';
    if (canEditStorage) {
      commands.push(
        {
          id: 'add',
          label: 'Add key',
          section: 'Actions',
          hint: 'N',
          run: () => controller.open({ kind: 'storage-editor', key: null })
        },
        {
          id: 'import',
          label: 'Import…',
          section: 'Actions',
          inMenu: true,
          run: () => controller.open({ kind: 'import' })
        },
        {
          id: 'profiles',
          label: 'Profiles…',
          section: 'Actions',
          inMenu: true,
          run: () => controller.open({ kind: 'profiles' })
        },
        {
          id: 'export-file',
          label: `Export ${plural(entries.length, 'key')} to file`,
          section: 'Export',
          inMenu: true,
          run: () => void controller.exportStorage(entries, 'file')
        },
        {
          id: 'export-clipboard',
          label: `Copy ${plural(entries.length, 'key')} as JSON`,
          section: 'Export',
          inMenu: true,
          run: () => void controller.exportStorage(entries, 'clipboard')
        }
      );
      if (entries.length) {
        commands.push({
          id: 'delete-shown',
          label: `Delete ${plural(entries.length, 'shown key')}…`,
          section: 'Delete',
          inMenu: true,
          danger: true,
          run: () =>
            controller.open({
              kind: 'confirm-delete-storage',
              keys: entries.map((entry) => entry.key)
            })
        });
      }
    }
    commands.push({
      id: 'refresh',
      label: `Reload ${area === 'localStorage' ? 'local' : 'session'} storage`,
      section: 'Actions',
      hint: 'R',
      run: () => void controller.loadStorage(area)
    });
  }
  commands.push(
    state.recording
      ? {
          id: 'record',
          label: 'Stop recording and compare',
          section: 'Actions',
          inMenu: true,
          run: () => void controller.stopRecording()
        }
      : {
          id: 'record',
          label: 'Record changes',
          section: 'Actions',
          inMenu: true,
          run: () => void controller.startRecording()
        },
    ...(state.recordingResult && !state.recording
      ? [
          {
            id: 'last-recording',
            label: 'Last recording…',
            section: 'Actions' as const,
            run: () => controller.open({ kind: 'recording' })
          }
        ]
      : []),
    {
      id: 'send-check',
      label: 'Will it be sent?…',
      section: 'Actions',
      inMenu: true,
      run: () => controller.open({ kind: 'send-check' })
    },
    {
      id: 'sizes',
      label: 'Size and limits…',
      section: 'Actions',
      inMenu: true,
      run: () => controller.open({ kind: 'sizes' })
    },
    {
      id: 'activity',
      label: 'Activity…',
      section: 'Actions',
      inMenu: true,
      run: () => controller.open({ kind: 'timeline' })
    },
    {
      id: 'site-data',
      label: 'IndexedDB and Cache Storage…',
      section: 'Actions',
      inMenu: true,
      run: () => controller.open({ kind: 'site-data' })
    },
    {
      id: 'settings',
      label: 'Settings…',
      section: 'Actions',
      inMenu: true,
      run: () => controller.open({ kind: 'settings' })
    }
  );

  if (state.tab.isWebPage) {
    const site = state.tab.domain;
    commands.push(
      {
        id: 'reset-fresh',
        label: `Fresh visit on ${site}…`,
        section: 'Delete',
        inMenu: true,
        danger: true,
        run: () => controller.open({ kind: 'reset', preset: 'fresh' })
      },
      {
        id: 'reset-logout',
        label: `Log out of ${site}…`,
        section: 'Delete',
        inMenu: true,
        danger: true,
        run: () => controller.open({ kind: 'reset', preset: 'logout' })
      }
    );
  }

  if (state.undo[0]) {
    commands.push({
      id: 'undo',
      label: `Undo: ${state.undo[0].label}`,
      section: 'Actions',
      hint: '⌘Z',
      inMenu: true,
      run: () => void controller.undo()
    });
  }

  const theme = readThemeChoice();
  commands.push(
    {
      id: 'mask',
      label: state.settings.mask ? 'Show values' : 'Mask values',
      section: 'View',
      run: () => controller.setMask(!state.settings.mask)
    },
    {
      id: 'theme',
      label:
        theme === 'system'
          ? 'Theme: follow system → light'
          : theme === 'light'
            ? 'Theme: light → dark'
            : 'Theme: dark → follow system',
      section: 'View',
      run: () =>
        setThemeChoice(theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system')
    }
  );
  if (isCookies && state.tab.isWebPage) {
    commands.push({
      id: 'site-mode',
      label: state.siteMode === 'all' ? `Show only ${state.tab.domain}` : 'Show all sites',
      section: 'View',
      run: () => controller.setSiteMode(state.siteMode === 'all' ? 'site' : 'all')
    });
  }
  if (isCookies && state.siteMode === 'all') {
    commands.push({
      id: 'group-by-site',
      label: state.settings.groupBySite ? 'Show all sites as one list' : 'Group cookies by site',
      section: 'View',
      run: () => controller.setGroupBySite(!state.settings.groupBySite)
    });
    if (state.settings.groupBySite) {
      const sites = selectCookieGroups(state).map((group) => group.site);
      commands.push(
        {
          id: 'site-sort',
          label:
            state.settings.siteSort === 'name' ? 'Sort sites by most cookies' : 'Sort sites A–Z',
          section: 'View',
          run: () => controller.setSiteSort(state.settings.siteSort === 'name' ? 'count' : 'name')
        },
        {
          id: 'collapse-sites',
          label: 'Collapse all sites',
          section: 'View',
          run: () => controller.setSitesCollapsed(sites, true)
        },
        {
          id: 'expand-sites',
          label: 'Expand all sites',
          section: 'View',
          run: () => controller.setSitesCollapsed(sites, false)
        }
      );
    }
  }
  if (isCookies) {
    (['pinned', 'session', 'issues', 'partitioned'] as const).forEach((filter) =>
      commands.push({
        id: `filter-${filter}`,
        label: state.filter === filter ? 'Show all cookies' : FILTER_COMMANDS[filter],
        section: 'View',
        run: () => controller.setFilter(state.filter === filter ? 'all' : filter)
      })
    );
  }
  (
    [
      ['cookies', 'Cookies', '1'],
      ['localStorage', 'Local storage', '2'],
      ['sessionStorage', 'Session storage', '3']
    ] as const
  )
    .filter(([scope]) => scope !== state.scope)
    .forEach(([scope, label, key]) =>
      commands.push({
        id: `go-${scope}`,
        label,
        section: 'Go to',
        hint: key,
        run: () => controller.setScope(scope)
      })
    );

  return commands;
}

/** Ranks commands by a fuzzy-ish match: word starts beat substrings. */
export function filterCommands(commands: Command[], query: string): Command[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  const scored = commands
    .map((command) => {
      const label = command.label.toLowerCase();
      const words = label.split(/[^a-z0-9]+/);
      let score = -1;
      if (label.startsWith(q)) score = 3;
      else if (words.some((word) => word.startsWith(q))) score = 2;
      else if (label.includes(q)) score = 1;
      else if (q.split(/\s+/).every((part) => label.includes(part))) score = 0.5;
      return { command, score };
    })
    .filter((item) => item.score >= 0);
  return scored.sort((a, b) => b.score - a.score).map((item) => item.command);
}
