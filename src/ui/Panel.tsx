import { GlobeIcon, KindIcons, SearchIcon } from '../components/value/icons';
import { useEffect, useRef } from 'react';
import { PlusIcon, RefreshIcon } from '../components/value/icons';
import { isStorageScope } from '../state/app-state';
import { selectVisibleCookies, selectVisibleStorage } from '../state/selectors';
import { useAppState, useAppStore, useController } from './app-context';
import { CookieDetail, StorageDetail } from './components/Detail';
import { ConfirmDelete, ConfirmDeleteStorage, ImportDialog } from './components/Dialogs';
import { CookieEditor, StorageEditor } from './components/Editors';
import { FilterChips, ScopeTabs, SearchField, SiteBar, TopBar } from './components/Header';
import { CookieList, GroupedCookieList, StorageList } from './components/Lists';
import { CommandPalette } from './components/Menu';
import { ProfilesDialog } from './components/Profiles';
import { TimelineSheet } from './components/Timeline';
import { SettingsSheet } from './components/Settings';
import { SiteDataBody, SiteDataDetail } from './components/SiteData';
import { RecordingBar, RecordingSheet } from './components/Recording';
import { SendCheckSheet } from './components/SendCheck';
import { SizeSheet } from './components/Sizes';
import { ExportDialog } from './components/Export';
import { FlagStrip } from './components/Flags';
import { ResetDialog } from './components/Reset';
import {
  AccessBanner,
  EmptyState,
  ErrorState,
  FrameNote,
  ListSkeleton,
  Toast
} from './components/Status';
import './panel.css';

function isTyping(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return Boolean(
    element && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName))
  );
}

function CookieBody() {
  const controller = useController();
  const status = useAppState((s) => s.cookiesStatus);
  const error = useAppState((s) => s.cookiesError);
  const visible = useAppState((s) => selectVisibleCookies(s).length);
  const total = useAppState((s) => s.cookies.length);
  const filtered = useAppState((s) => s.search !== '' || s.filter !== 'all');
  const filter = useAppState((s) => s.filter);
  const grouped = useAppState((s) => s.siteMode === 'all' && s.settings.groupBySite);
  const tab = useAppState((s) => s.tab);
  const siteMode = useAppState((s) => s.siteMode);
  const access = useAppState((s) => s.access);

  if (status === 'loading' || status === 'idle') return <ListSkeleton />;
  if (status === 'error')
    return (
      <ErrorState
        title="Couldn’t read cookies"
        text={error ?? 'Cookies could not be read.'}
        onRetry={() => void controller.refreshCookies()}
      />
    );
  if (visible > 0) {
    return filter === 'issues' ? (
      <>
        <p className="p-filter-hint">
          Cookies the browser sends over plain HTTP, or will reject. Open one for details.
        </p>
        {grouped ? <GroupedCookieList /> : <CookieList />}
      </>
    ) : grouped ? (
      <GroupedCookieList />
    ) : (
      <CookieList />
    );
  }
  if (filtered) {
    return (
      <EmptyState
        icon={<SearchIcon size={20} />}
        title="Nothing matches"
        text="Try another search or clear the filters."
        action={{
          label: 'Clear filters',
          run: () => {
            controller.setSearch('');
            controller.setFilter('all');
          }
        }}
      />
    );
  }
  if (access && !access.site && tab.isWebPage && siteMode === 'site') return null;
  if (!tab.isWebPage && siteMode === 'site') {
    return (
      <EmptyState
        icon={<GlobeIcon size={20} />}
        title="Not a website"
        text={`Browser pages don’t have cookies. ${total ? `There are ${total} cookies on other sites.` : ''}`}
        action={
          total ? { label: 'Show all sites', run: () => controller.setSiteMode('all') } : undefined
        }
      />
    );
  }
  return (
    <EmptyState
      icon={<KindIcons.generic size={20} />}
      title="No cookies yet"
      text={
        siteMode === 'all'
          ? 'The browser has no cookies Crumble can see.'
          : `${tab.domain} hasn’t set any cookies.`
      }
      action={{
        label: 'Add cookie',
        run: () => controller.open({ kind: 'cookie-editor', cookie: null })
      }}
    />
  );
}

function StorageBody() {
  const controller = useController();
  const storage = useAppState((s) => s.storage);
  const visible = useAppState((s) => selectVisibleStorage(s).length);
  const search = useAppState((s) => s.search);
  const access = useAppState((s) => s.access);

  if (storage.status === 'loading' || storage.status === 'idle') return <ListSkeleton />;
  if (storage.status === 'error') {
    // The access banner above already explains missing permission.
    if (access && !access.site) return null;
    return (
      <ErrorState
        title="Couldn’t read storage"
        text={storage.error ?? 'Storage could not be read.'}
        onRetry={() => storage.area && void controller.loadStorage(storage.area)}
      />
    );
  }
  return (
    <>
      <FrameNote />
      {visible > 0 ? (
        <StorageList />
      ) : search ? (
        <EmptyState
          icon={<SearchIcon size={20} />}
          title="Nothing matches"
          text="Try another search."
          action={{ label: 'Clear search', run: () => controller.setSearch('') }}
        />
      ) : (
        <EmptyState
          icon={<KindIcons.storage size={20} />}
          title="Empty"
          text={`This page has nothing in ${storage.area === 'sessionStorage' ? 'session' : 'local'} storage.`}
          action={{
            label: 'Add key',
            run: () => controller.open({ kind: 'storage-editor', key: null })
          }}
        />
      )}
    </>
  );
}

function Overlays() {
  const overlay = useAppState((s) => s.overlay);
  switch (overlay?.kind) {
    case 'cookie-editor':
      return <CookieEditor cookie={overlay.cookie} />;
    case 'storage-editor':
      return <StorageEditor entryKey={overlay.key} />;
    case 'confirm-delete':
      return <ConfirmDelete title={overlay.title} cookies={overlay.cookies} />;
    case 'confirm-delete-storage':
      return <ConfirmDeleteStorage keys={overlay.keys} />;
    case 'import':
      return <ImportDialog />;
    case 'profiles':
      return <ProfilesDialog />;
    case 'palette':
      return <CommandPalette />;
    case 'timeline':
      return <TimelineSheet />;
    case 'settings':
      return <SettingsSheet />;
    case 'recording':
      return <RecordingSheet />;
    case 'send-check':
      return <SendCheckSheet />;
    case 'sizes':
      return <SizeSheet />;
    case 'export':
      return <ExportDialog cookies={overlay.cookies} />;
    case 'reset':
      return <ResetDialog preset={overlay.preset} />;
    default:
      return null;
  }
}

export function Panel() {
  const controller = useController();
  const store = useAppStore();
  const scope = useAppState((s) => s.scope);
  const selected = useAppState((s) => s.selectedId);
  const ready = useAppState((s) => s.ready);
  const density = useAppState((s) => s.settings.density);
  const storageReady = useAppState((s) => s.storage.status === 'ready');
  const searchRef = useRef<HTMLInputElement>(null);
  const lastSelected = useRef<string | null>(null);

  // Return focus to the row that opened the detail sheet.
  useEffect(() => {
    // '' is a real storage key: test for null, not falsiness.
    if (selected !== null) {
      lastSelected.current = selected;
      return;
    }
    const id = lastSelected.current;
    if (id === null) return;
    lastSelected.current = null;
    const row = [...document.querySelectorAll<HTMLElement>('.p-row')].find(
      (element) => element.dataset.id === id
    );
    row?.querySelector<HTMLElement>('.p-row-main')?.focus();
  }, [selected]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const state = store.getState();
      const mod = event.metaKey || event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        if (state.overlay?.kind === 'palette') controller.close();
        else controller.open({ kind: 'palette' });
        return;
      }
      if (
        mod &&
        event.key.toLowerCase() === 'z' &&
        !event.shiftKey &&
        !isTyping(event.target) &&
        state.undo.length
      ) {
        event.preventDefault();
        void controller.undo();
        return;
      }
      if (event.key === 'Escape') {
        if (state.overlay) controller.close();
        else if (state.selectedId !== null) controller.select(null);
        else if (
          state.scope === 'siteData' &&
          state.siteData.path.length &&
          !isTyping(event.target)
        )
          controller.siteData.back();
        return;
      }
      if (mod || event.altKey || isTyping(event.target) || state.overlay) return;
      if (event.key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === 'n' || event.key === 'N') {
        event.preventDefault();
        if (state.scope === 'cookies') controller.open({ kind: 'cookie-editor', cookie: null });
        else if (state.storage.status === 'ready')
          controller.open({ kind: 'storage-editor', key: null });
      } else if (event.key === 'r' || event.key === 'R') {
        if (state.scope === 'cookies') void controller.refreshCookies();
        else if (isStorageScope(state.scope)) void controller.loadStorage(state.scope);
        else void controller.siteData.load();
      } else if (event.key >= '1' && event.key <= '4') {
        controller.setScope(
          (['cookies', 'localStorage', 'sessionStorage', 'siteData'] as const)[
            Number(event.key) - 1
          ]!
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [controller, store]);

  const canAdd = scope === 'cookies' || storageReady;
  const isData = scope === 'siteData';

  return (
    <div className="p-root" data-ready={ready} data-density={density}>
      <TopBar />
      <RecordingBar />
      <SearchField inputRef={searchRef} />
      <ScopeTabs />
      <SiteBar />
      {scope === 'cookies' ? <FilterChips /> : <div className="p-chips-gap" />}
      <main className="p-scroll">
        <AccessBanner />
        <FlagStrip />
        {scope === 'cookies' ? <CookieBody /> : isData ? <SiteDataBody /> : <StorageBody />}
      </main>
      <footer className="p-bottom">
        <span className="p-keys" aria-hidden="true">
          <kbd>↑↓</kbd>move <kbd>↵</kbd>open{' '}
          {isData ? (
            <>
              <kbd>esc</kbd>back
            </>
          ) : (
            <>
              <kbd>C</kbd>copy
            </>
          )}{' '}
          <kbd>/</kbd>search
        </span>
        {isData ? (
          <button
            type="button"
            className="p-btn"
            title="Read again (R)"
            onClick={() => void controller.siteData.load()}
          >
            <RefreshIcon size={14} />
            Read again
          </button>
        ) : (
          <button
            type="button"
            className="p-btn is-primary"
            disabled={!canAdd}
            onClick={() =>
              controller.open(
                scope === 'cookies'
                  ? { kind: 'cookie-editor', cookie: null }
                  : { kind: 'storage-editor', key: null }
              )
            }
          >
            <PlusIcon size={14} />
            {scope === 'cookies' ? 'Add cookie' : 'Add key'}
          </button>
        )}
      </footer>
      {selected !== null ? scope === 'cookies' ? <CookieDetail /> : <StorageDetail /> : null}
      {isData ? <SiteDataDetail /> : null}
      <Overlays />
      <Toast />
    </div>
  );
}
