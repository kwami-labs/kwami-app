import { openUrl } from '@tauri-apps/plugin-opener';
import { isTauri } from '@/lib/platform';

/**
 * Send the user to a service's consent page without losing this one.
 *
 * Call it straight from the click: after an await, browsers take the window for a pop-up
 * and block it. `noopener` would return no window to point anywhere, so the link back to
 * this page is cut by hand.
 */
export function openConsent() {
  const tab = isTauri() ? null : window.open('', '_blank');
  if (tab) tab.opener = null;
  return {
    async go(url: string): Promise<void> {
      if (isTauri()) await openUrl(url);
      else if (tab) tab.location.href = url;
      // Blocked all the same: go there in this tab. Coming back finishes the link.
      else window.location.assign(url);
    },
    cancel: () => tab?.close(),
  };
}
