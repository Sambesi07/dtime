import { expect, test as base, type Page } from '@playwright/test';
import { toUtc } from '../../src/core/time';

export const at = (date: string, time: string) => new Date(toUtc(date, time));

/** Jeder Test schlägt fehl, wenn die App einen fremden Server anspricht oder ein Skriptfehler auftritt */
export const test = base.extend<{ page: Page }>({
  page: async ({ page }, use) => {
    const foreign: string[] = [];
    const errors: string[] = [];
    page.on('request', (r) => {
      const u = new URL(r.url());
      if (/^(https?|wss?):$/.test(u.protocol) && u.hostname !== 'localhost') foreign.push(r.url());
    });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await use(page);
    expect(foreign).toEqual([]);
    expect(errors).toEqual([]);
  },
});

export async function open(page: Page, date: string, time: string): Promise<void> {
  await page.clock.install({ time: at(date, time) });
  await page.goto('./');
  await page.getByRole('button', { name: 'Verstanden' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
}

export const tab = (page: Page, name: string) => page.getByRole('navigation').getByRole('button', { name }).click();
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });

/** Zeit vergehen lassen, als läge das Handy gesperrt in der Tasche */
export async function wait(page: Page, h: number, m = 0): Promise<void> {
  await page.clock.fastForward((h * 60 + m) * 60_000);
}

export async function openDay(page: Page, date: string): Promise<void> {
  await page.locator(`.cal-list [data-date="${date}"]`).click();
}

export async function addTimes(page: Page, date: string, from: string, to: string, pause?: string): Promise<void> {
  await openDay(page, date);
  await button(page, 'Zeiten nachtragen').click();
  await page.getByLabel('Beginn').fill(from);
  await page.getByLabel('Ende', { exact: true }).fill(to);
  if (pause !== undefined) await page.getByRole('textbox', { name: 'Pause' }).fill(pause);
}

export async function saveSheet(page: Page): Promise<void> {
  await button(page, 'Speichern').click();
  await expect(page.locator('dialog')).toHaveCount(0);
}
