import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils';
import UpdateBanner from './UpdateBanner.vue';
import { ACTIVATION_TIMEOUT_MS, UPDATE_CHECK_INTERVAL_MS } from '../composables/useAppUpdate';

enableAutoUnmount(afterEach);

const makeWorker = () => Object.assign(new EventTarget(), { state: '', postMessage: vi.fn() });
type FakeWorker = ReturnType<typeof makeWorker>;

const setServiceWorker = (waiting: FakeWorker | null = null) => {
  const registration = Object.assign(new EventTarget(), {
    waiting,
    installing: null as FakeWorker | null,
    update: vi.fn().mockResolvedValue(undefined)
  });
  const container = Object.assign(new EventTarget(), { ready: Promise.resolve(registration) });
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
  return { registration, container };
};

const mountBanner = async () => {
  const wrapper = mount(UpdateBanner);
  await flushPromises();
  return { wrapper, isShown: () => wrapper.find('[data-testid="update-banner"]').exists() };
};

const returnToApp = async () => {
  document.dispatchEvent(new Event('visibilitychange'));
  await flushPromises();
};

describe('UpdateBanner', () => {
  let reload: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'serviceWorker');
  });

  it('stays hidden without an update or without service worker support', async () => {
    expect((await mountBanner()).isShown()).toBe(false);
    setServiceWorker();
    expect((await mountBanner()).isShown()).toBe(false);
  });

  it('appears once a new version has finished downloading and can be dismissed', async () => {
    const { registration } = setServiceWorker();
    const { wrapper, isShown } = await mountBanner();

    const worker = makeWorker();
    registration.installing = worker;
    registration.dispatchEvent(new Event('updatefound'));
    await flushPromises();
    expect(isShown()).toBe(false);

    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    await flushPromises();
    expect(isShown()).toBe(true);
    expect(reload).not.toHaveBeenCalled();

    await wrapper.find('[aria-label="Dismiss update message"]').trigger('click');
    expect(isShown()).toBe(false);
  });

  it('activates a version that was already waiting, then reloads once', async () => {
    const waiting = makeWorker();
    const { container } = setServiceWorker(waiting);
    const { wrapper, isShown } = await mountBanner();
    expect(isShown()).toBe(true);

    await wrapper.findAll('button')[0].trigger('click');
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(reload).not.toHaveBeenCalled();

    container.dispatchEvent(new Event('controllerchange'));
    vi.advanceTimersByTime(ACTIVATION_TIMEOUT_MS);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('reloads anyway when the new version does not take over', async () => {
    setServiceWorker(makeWorker());
    const { wrapper } = await mountBanner();
    await wrapper.findAll('button')[0].trigger('click');
    vi.advanceTimersByTime(ACTIVATION_TIMEOUT_MS);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('checks for updates when the user returns, but not too often, and survives errors', async () => {
    const { registration } = setServiceWorker();
    registration.update.mockRejectedValue(new TypeError('offline'));
    const { isShown } = await mountBanner();

    await returnToApp();
    expect(registration.update).not.toHaveBeenCalled();

    vi.setSystemTime(Date.now() + UPDATE_CHECK_INTERVAL_MS);
    await returnToApp();
    await returnToApp();
    expect(registration.update).toHaveBeenCalledOnce();
    expect(isShown()).toBe(false);
  });
});
