// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStorageWatchService, pageStorageWatcher, WATCH_PORT } from './storage-watch';

type Listener<T extends unknown[]> = (...args: T) => void;

function fakePort(name: string, sender?: chrome.runtime.MessageSender) {
  const onMessage = new Set<Listener<[unknown]>>();
  const onDisconnect = new Set<Listener<[]>>();
  const port = {
    name,
    sender,
    posted: [] as unknown[],
    disconnected: false,
    postMessage: (message: unknown) => port.posted.push(message),
    disconnect: () => {
      port.disconnected = true;
    },
    onMessage: { addListener: (l: Listener<[unknown]>) => onMessage.add(l) },
    onDisconnect: { addListener: (l: Listener<[]>) => onDisconnect.add(l) },
    emit: (message: unknown) => onMessage.forEach((l) => l(message)),
    close: () => onDisconnect.forEach((l) => l())
  };
  return port;
}

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe('page storage watcher (in the page)', () => {
  it('signals which area changed, without values, and stops when the port closes', () => {
    vi.useFakeTimers();
    const port = fakePort(WATCH_PORT);
    vi.stubGlobal('chrome', { runtime: { connect: () => port } });
    localStorage.setItem('a', '1');

    expect(pageStorageWatcher(WATCH_PORT, '__w')).toBe(true);
    // Installing twice keeps one watcher.
    expect(pageStorageWatcher(WATCH_PORT, '__w')).toBe(true);

    vi.advanceTimersByTime(1000);
    expect(port.posted).toEqual([]);
    localStorage.setItem('a', '2');
    sessionStorage.setItem('s', 'x');
    vi.advanceTimersByTime(1000);
    expect(port.posted).toEqual([{ area: 'localStorage' }, { area: 'sessionStorage' }]);

    port.close();
    localStorage.setItem('a', '3');
    vi.advanceTimersByTime(3000);
    expect(port.posted).toHaveLength(2);
    expect((globalThis as Record<string, unknown>).__w).toBeUndefined();
  });

  it('does nothing when the extension can’t be reached', () => {
    vi.stubGlobal('chrome', {
      runtime: {
        connect: () => {
          throw new Error('Extension context invalidated.');
        }
      }
    });
    expect(pageStorageWatcher(WATCH_PORT, '__w2')).toBe(false);
  });
});

describe('storage watch service (in the panel)', () => {
  function setup() {
    let connect: Listener<[chrome.runtime.Port]> = () => undefined;
    const executeScript = vi.fn(async () => [] as never[]);
    const service = createStorageWatchService(
      { executeScript },
      { onConnect: { addListener: (l) => (connect = l) } }
    );
    const changes: Array<[number, string]> = [];
    service.onChange((tabId, area) => changes.push([tabId, area]));
    const arrive = (tabId: number, frameId = 0, name = WATCH_PORT) => {
      const port = fakePort(name, { tab: { id: tabId } as chrome.tabs.Tab, frameId });
      connect(port as unknown as chrome.runtime.Port);
      return port;
    };
    return { service, executeScript, changes, arrive };
  }

  it('injects into the top frame of the watched tab and relays its signals', async () => {
    const { service, executeScript, changes, arrive } = setup();
    await service.watch(7);
    expect(executeScript).toHaveBeenCalledWith(
      expect.objectContaining({
        target: { tabId: 7, frameIds: [0] },
        args: [WATCH_PORT, expect.any(String)]
      })
    );
    const port = arrive(7);
    port.emit({ area: 'localStorage' });
    port.emit({ area: 'cookies' });
    port.emit(null);
    expect(changes).toEqual([[7, 'localStorage']]);

    // Ports from other tabs or subframes are refused.
    expect(arrive(8).disconnected).toBe(true);
    expect(arrive(7, 3).disconnected).toBe(true);
    expect(arrive(7, 0, 'other').disconnected).toBe(false);

    // Watching again while connected doesn't re-inject.
    await service.watch(7);
    expect(executeScript).toHaveBeenCalledTimes(1);

    service.stop();
    expect(port.disconnected).toBe(true);
  });

  it('after the page navigates, refreshes both areas and watches the new page', async () => {
    vi.useFakeTimers();
    const { service, executeScript, changes, arrive } = setup();
    await service.watch(7);
    arrive(7).close();
    expect(changes).toEqual([
      [7, 'localStorage'],
      [7, 'sessionStorage']
    ]);
    await vi.advanceTimersByTimeAsync(800);
    expect(executeScript).toHaveBeenCalledTimes(2);
  });

  it('never throws when injection fails', async () => {
    const { service, executeScript } = setup();
    executeScript.mockRejectedValueOnce(new Error('Cannot access contents of the page'));
    await expect(service.watch(1)).resolves.toBeUndefined();
  });
});
