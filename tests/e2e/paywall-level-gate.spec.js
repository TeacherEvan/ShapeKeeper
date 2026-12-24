import { expect, test } from '@playwright/test';
import { gotoApp } from './helpers/bootstrap-app.js';

const PROGRESS_KEY = 'shapekeeper_levels_progress.v1';
// Levels 1-20 are free; level 21 onward needs the entitlement.
const LAST_FREE = 20;
const GATED = LAST_FREE + 1;

async function seedProgress(page, overrides = {}) {
    await page.evaluate(
        ({ key, progress }) => {
            localStorage.setItem(key, JSON.stringify(progress));
        },
        {
            key: PROGRESS_KEY,
            progress: {
                levelsTriggered: true,
                unlockedLevel: LAST_FREE,
                completedLevels: [],
                spritesObtained: 5,
                entitled: false,
                ...overrides,
            },
        }
    );
    await page.reload();
    await expect(page.locator('#levelsMenuBtn')).toBeVisible();
}

async function openLastFreeLevel(page) {
    await expect(page.locator('#levelsScreen')).toBeVisible();
    await page.locator(`[data-level="${LAST_FREE}"]`).click();
    await expect(page.locator('#gameScreen')).toBeVisible();
}

/** Force the 2-2 draw that the owner ruled a win, and report the result screen. */
async function forceDraw(page) {
    return page.evaluate(async () => {
        const game = window.__shapeKeeperActiveGame;
        game.localTurnTimer?.pause?.();
        game.scores = { 1: 2, 2: 2 };
        game.uiManager.showWinner();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return {
            level: game.currentLevel,
            next: game._nextLevelToPlay,
            button: document.getElementById('playAgain')?.textContent,
        };
    });
}

test.describe('Paywall gate on level entry', () => {
    test('a draw on the last free level opens the unlock gate instead of the gated level', async ({
        page,
    }) => {
        await gotoApp(page);
        await seedProgress(page);

        expect(await page.evaluate(() => window.PAYWALL_ENABLED)).toBe(true);

        await page.locator('#levelsMenuBtn').click();
        await expect(page.locator('#levelsScreen')).toBeVisible();
        await expect(page.locator(`[data-level="${LAST_FREE}"]`)).toHaveClass(/level-btn unlocked/);
        await expect(page.locator(`[data-level="${GATED}"]`)).toHaveClass(/level-btn locked/);

        await openLastFreeLevel(page);
        const draw = await forceDraw(page);
        expect(draw.level).toBe(LAST_FREE);
        expect(draw.next).toBe(GATED);
        // The button must not promise a level the player cannot enter.
        expect(draw.button).toContain(`Unlock Level ${GATED}`);

        await page.locator('#playAgain').click();

        await expect(page.getByTestId('unlock-gate')).toBeVisible();
        const stillPlaying = await page.evaluate(
            () => window.__shapeKeeperActiveGame?.currentLevel ?? null
        );
        expect(stillPlaying).toBe(LAST_FREE);
    });

    test('an entitled player gets the next level and starts it', async ({ page }) => {
        await gotoApp(page);
        await seedProgress(page, { entitled: true });

        await page.locator('#levelsMenuBtn').click();
        await expect(page.locator('#levelsScreen')).toBeVisible();

        await openLastFreeLevel(page);
        const draw = await forceDraw(page);
        expect(draw.button).toContain(`Next Level (${GATED})`);

        await page.locator('#playAgain').click();
        await expect
            .poll(() => page.evaluate(() => window.__shapeKeeperActiveGame?.currentLevel ?? null))
            .toBe(GATED);
        await expect(page.getByTestId('unlock-gate')).toBeHidden();
    });

    test('with the paywall disabled every level is enterable', async ({ page }) => {
        await page.addInitScript(() => {
            window.PAYWALL_ENABLED = false;
        });
        await gotoApp(page);
        await seedProgress(page);

        expect(await page.evaluate(() => window.PAYWALL_ENABLED)).toBe(false);

        await page.locator('#levelsMenuBtn').click();
        await expect(page.locator('#levelsScreen')).toBeVisible();
        await expect(page.locator(`[data-level="${GATED}"]`)).toHaveClass(/level-btn unlocked/);

        await openLastFreeLevel(page);
        const draw = await forceDraw(page);
        expect(draw.button).toContain(`Next Level (${GATED})`);
    });
});
