/**
 * "No energy" and "could not ask" must stay different answers. The panel showed
 * 0 and told people to recharge whenever the API was unreachable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { energyToMinutes, useCreditsStore } from '@/stores/credits';
import { fetchBalance, fetchPacks, fetchTransactions } from '@/composables/useCreditsApi';

const toast = vi.hoisted(() => ({ success: vi.fn(), info: vi.fn() }));
vi.mock('vue-toastification', () => ({ useToast: () => toast }));

vi.mock('@/composables/useCreditsApi', () => ({
  fetchBalance: vi.fn(),
  fetchPacks: vi.fn(),
  fetchTransactions: vi.fn(),
  fetchUsageLogs: vi.fn(),
  createCheckoutSession: vi.fn(),
}));

const funded = {
  balance: 993_739_108,
  balance_credits: 993_739,
  lifetime_purchased: 1_000_000_000,
  lifetime_used: 6_760_892,
};

beforeEach(() => {
  setActivePinia(createPinia());
  vi.mocked(fetchBalance).mockReset();
});

describe('loadBalance', () => {
  it('reports an unreachable API as unknown, not as empty', async () => {
    vi.mocked(fetchBalance).mockRejectedValue(new Error('Failed to fetch'));
    const credits = useCreditsStore();

    await credits.loadBalance();

    expect(credits.balanceKnown).toBe(false);
    expect(credits.balanceError).toBe('Failed to fetch');
  });

  it('keeps the last balance through a network blip', async () => {
    vi.mocked(fetchBalance).mockResolvedValueOnce(funded);
    vi.mocked(fetchBalance).mockRejectedValueOnce(new Error('Failed to fetch'));
    const credits = useCreditsStore();

    await credits.loadBalance();
    await credits.loadBalance();

    expect(credits.displayBalance).toBe(993_739);
    expect(credits.hasCredits).toBe(true);
    expect(credits.balanceError).toBe('Failed to fetch');
  });

  it('clears the error once the API answers', async () => {
    vi.mocked(fetchBalance).mockRejectedValueOnce(new Error('Failed to fetch'));
    vi.mocked(fetchBalance).mockResolvedValueOnce({ ...funded, balance: 0, balance_credits: 0 });
    const credits = useCreditsStore();

    await credits.loadBalance();
    await credits.loadBalance();

    expect(credits.balanceError).toBeNull();
    expect(credits.balanceKnown).toBe(true);
    expect(credits.hasCredits).toBe(false);
  });
});

describe('loadTransactions', () => {
  const rows = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: `t${from + i}` })) as never[];

  it('adds the next page, without repeating what moved onto it', async () => {
    vi.mocked(fetchTransactions)
      .mockResolvedValueOnce({ transactions: rows(0, 50), count: 50 })
      .mockResolvedValueOnce({ transactions: rows(49, 10), count: 10 });
    const credits = useCreditsStore();

    await credits.loadTransactions();
    expect(credits.hasMoreTransactions).toBe(true);
    await credits.loadTransactions(undefined, credits.transactions.length);

    expect(fetchTransactions).toHaveBeenLastCalledWith(50, 50);
    expect(credits.transactions.map((t) => t.id)).toEqual(
      Array.from({ length: 59 }, (_, i) => `t${i}`),
    );
    expect(credits.hasMoreTransactions).toBe(false);
  });
});

describe('back from checkout', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    vi.mocked(fetchPacks).mockResolvedValue([]);
  });
  afterEach(() => {
    vi.useRealTimers();
    window.history.replaceState({}, '', '/');
  });

  async function comeBack(status: string) {
    window.history.replaceState({}, '', `/?payment=${status}`);
    const done = useCreditsStore().init();
    await vi.runAllTimersAsync();
    await done;
  }

  it('waits for the webhook to add the energy before saying it is there', async () => {
    sessionStorage.setItem('kwami:purchased-before', String(funded.lifetime_purchased));
    vi.mocked(fetchBalance)
      .mockResolvedValueOnce(funded)
      .mockResolvedValueOnce(funded)
      .mockResolvedValue({ ...funded, lifetime_purchased: funded.lifetime_purchased + 1000 });

    await comeBack('success');

    expect(fetchBalance).toHaveBeenCalledTimes(3);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.info).not.toHaveBeenCalled();
    expect(window.location.search).toBe('');
  });

  it('does not call the energy ready when it never showed', async () => {
    sessionStorage.setItem('kwami:purchased-before', String(funded.lifetime_purchased));
    vi.mocked(fetchBalance).mockResolvedValue(funded);
    await comeBack('success');
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledTimes(1);
  });

  it('says a cancelled payment was not charged', async () => {
    vi.mocked(fetchBalance).mockResolvedValue(funded);
    await comeBack('cancelled');
    expect(fetchBalance).toHaveBeenCalledTimes(1);
    expect(toast.info).toHaveBeenCalledTimes(1);
  });
});

describe('energyToMinutes', () => {
  it('turns a pack into the time it buys', () => {
    expect(energyToMinutes(5_000)).toBe(71);
    expect(energyToMinutes(0)).toBe(0);
  });
});
