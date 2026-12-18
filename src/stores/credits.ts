import { defineStore } from 'pinia';
import { ref, computed } from 'vue';
import { useToast } from 'vue-toastification';
import { i18n } from '@/i18n';
import {
  fetchBalance,
  fetchPacks,
  fetchTransactions,
  fetchUsageLogs,
  createCheckoutSession,
  type CreditBalance,
  type CreditPack,
  type CreditTransaction,
  type CreditUsageLog,
} from '@/composables/useCreditsApi';

const MICRO_CREDITS_PER_CREDIT = 1000;

/**
 * What a minute of voice conversation costs with the default models, measured
 * on real sessions (2026-11). Only for the "about N minutes" hint: the ledger
 * charges what each session really used.
 */
export const ENERGY_PER_VOICE_MINUTE = 70;

export function energyToMinutes(energy: number): number {
  return Math.floor(energy / ENERGY_PER_VOICE_MINUTE);
}

/** What had been bought before leaving for Stripe, to know when the new purchase arrives. */
const PURCHASED_BEFORE_KEY = 'kwami:purchased-before';
const PAYMENT_CHECK_MS = 2000;
const PAYMENT_CHECKS = 10;

const PAGE_SIZE = 50;

/** One more page at the end. Rows that moved onto it since the last one are not repeated. */
function withPage<T extends { id: string }>(rows: T[], page: T[], offset: number): T[] {
  if (offset === 0) return page;
  const known = new Set(rows.map((row) => row.id));
  return [...rows, ...page.filter((row) => !known.has(row.id))];
}

export const useCreditsStore = defineStore('credits', () => {
  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------

  const balance = ref<CreditBalance | null>(null);
  const balanceError = ref<string | null>(null);
  const packs = ref<CreditPack[]>([]);
  const transactions = ref<CreditTransaction[]>([]);
  const usageLogs = ref<CreditUsageLog[]>([]);
  const hasMoreTransactions = ref(false);
  const hasMoreUsage = ref(false);
  const loading = ref(false);
  const error = ref<string | null>(null);

  // ---------------------------------------------------------------------------
  // Getters
  // ---------------------------------------------------------------------------

  const displayBalance = computed(() => {
    if (!balance.value) return 0;
    return Math.floor(balance.value.balance / MICRO_CREDITS_PER_CREDIT);
  });

  // Null means "could not ask", which is not the same as an empty balance.
  const balanceKnown = computed(() => balance.value !== null);

  const estimatedMinutes = computed(() => energyToMinutes(displayBalance.value));

  const balanceCredits = computed(() => {
    return balance.value?.balance_credits ?? 0;
  });

  const hasCredits = computed(() => {
    return (balance.value?.balance ?? 0) > 0;
  });

  const lifetimePurchased = computed(() => {
    if (!balance.value) return 0;
    return Math.floor(balance.value.lifetime_purchased / MICRO_CREDITS_PER_CREDIT);
  });

  const lifetimeUsed = computed(() => {
    if (!balance.value) return 0;
    return Math.floor(balance.value.lifetime_used / MICRO_CREDITS_PER_CREDIT);
  });

  // ---------------------------------------------------------------------------
  // Actions
  // ---------------------------------------------------------------------------

  async function loadBalance() {
    try {
      balance.value = await fetchBalance();
      balanceError.value = null;
    } catch (e) {
      // The last balance read stays on screen: a network blip spends nothing.
      balanceError.value = (e as Error).message;
      console.error('Failed to load credit balance:', e);
    }
  }

  async function loadPacks() {
    try {
      packs.value = await fetchPacks();
      error.value = null;
    } catch (e) {
      error.value = (e as Error).message;
      console.error('Failed to load credit packs:', e);
    }
  }

  async function loadTransactions(limit = PAGE_SIZE, offset = 0) {
    loading.value = true;
    error.value = null;
    try {
      const data = await fetchTransactions(limit, offset);
      transactions.value = withPage(transactions.value, data.transactions, offset);
      hasMoreTransactions.value = data.transactions.length === limit;
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      loading.value = false;
    }
  }

  async function loadUsageLogs(limit = PAGE_SIZE, offset = 0, sessionId?: string) {
    loading.value = true;
    error.value = null;
    try {
      const data = await fetchUsageLogs(limit, offset, sessionId);
      usageLogs.value = withPage(usageLogs.value, data.logs, offset);
      hasMoreUsage.value = data.logs.length === limit;
    } catch (e) {
      error.value = (e as Error).message;
    } finally {
      loading.value = false;
    }
  }

  async function purchaseCredits(packId: string) {
    loading.value = true;
    error.value = null;
    try {
      const currentUrl = window.location.href;
      const checkoutUrl = await createCheckoutSession(
        packId,
        currentUrl + (currentUrl.includes('?') ? '&' : '?') + 'payment=success',
        currentUrl + (currentUrl.includes('?') ? '&' : '?') + 'payment=cancelled',
      );
      sessionStorage.setItem(PURCHASED_BEFORE_KEY, String(balance.value?.lifetime_purchased ?? ''));
      // Redirect to Stripe Checkout
      window.location.href = checkoutUrl;
    } catch (e) {
      error.value = (e as Error).message;
      loading.value = false;
    }
  }

  /**
   * Back from a paid checkout. Stripe's webhook adds the energy and can come after the
   * person does, so the balance is asked for until the purchase shows.
   */
  async function waitForPurchase() {
    const toast = useToast();
    const saved = sessionStorage.getItem(PURCHASED_BEFORE_KEY);
    sessionStorage.removeItem(PURCHASED_BEFORE_KEY);
    // Nothing to compare with: no amount can be called the new one.
    const before = saved ? Number(saved) : Infinity;
    for (let check = 0; ; check++) {
      if ((balance.value?.lifetime_purchased ?? 0) > before) {
        toast.success(i18n.global.t('energyPanel.paymentDone'));
        return;
      }
      if (check === PAYMENT_CHECKS || before === Infinity) break;
      await new Promise((resolve) => setTimeout(resolve, PAYMENT_CHECK_MS));
      await loadBalance();
    }
    toast.info(i18n.global.t('energyPanel.paymentPending'));
  }

  /**
   * Initialize credits data. Call after authentication.
   */
  async function init() {
    await Promise.all([loadBalance(), loadPacks()]);

    // Check for payment return
    const urlParams = new URLSearchParams(window.location.search);
    const paymentStatus = urlParams.get('payment');
    if (!paymentStatus) return;
    // Cleaned first, so a reload while waiting does not announce the payment again.
    urlParams.delete('payment');
    const cleanUrl = urlParams.toString()
      ? `${window.location.pathname}?${urlParams}`
      : window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
    if (paymentStatus === 'success') await waitForPurchase();
    else if (paymentStatus === 'cancelled') {
      useToast().info(i18n.global.t('energyPanel.paymentCancelled'));
    }
  }

  return {
    // State
    balance,
    balanceError,
    packs,
    transactions,
    usageLogs,
    hasMoreTransactions,
    hasMoreUsage,
    loading,
    error,
    // Getters
    displayBalance,
    balanceKnown,
    estimatedMinutes,
    balanceCredits,
    hasCredits,
    lifetimePurchased,
    lifetimeUsed,
    // Actions
    loadBalance,
    loadPacks,
    loadTransactions,
    loadUsageLogs,
    purchaseCredits,
    init,
  };
});
