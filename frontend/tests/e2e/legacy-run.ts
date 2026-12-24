import { test as base, type BrowserContext } from '@playwright/test';

// Runs announced after rollout always use request cards. Specs for the draft-and-note
// workflow present the run as one that was already underway at rollout.
export async function presentAsLegacyRun(context: BrowserContext) {
  await context.route(/\/api\/office\/runs\/[^/]+$/, async (route) => {
    const response = await route.fetch();
    const detail = await response.json();
    if (detail?.run) detail.run.request_cards = false;
    await route.fulfill({ response, json: detail });
  });
}

export const test = base.extend({
  browser: [
    async ({ browser }, use) => {
      const newContext = browser.newContext.bind(browser);
      browser.newContext = async (options) => {
        const context = await newContext(options);
        await presentAsLegacyRun(context);
        return context;
      };
      await use(browser);
      browser.newContext = newContext;
    },
    { scope: 'worker' },
  ],
});
