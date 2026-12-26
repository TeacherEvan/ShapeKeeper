import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXTRA_GAMES, SUPPORT_HUB_URL } from '../src/ui/ExtraGamesPanel.js';

const INDEX_HTML = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

describe('main menu Extra Games window', () => {
    it('renders #extraGamesBtn inside #mainMenuScreen as a dialog trigger', () => {
        document.body.innerHTML = INDEX_HTML;
        const menuScreen = document.getElementById('mainMenuScreen');
        expect(menuScreen).not.toBeNull();

        const extraBtn = menuScreen.querySelector('#extraGamesBtn');
        expect(extraBtn).not.toBeNull();
        expect(extraBtn.getAttribute('data-testid')).toBe('extra-games-button');
        expect(extraBtn.tagName).toBe('BUTTON');
        expect(extraBtn.getAttribute('type')).toBe('button');
        expect(extraBtn.getAttribute('aria-haspopup')).toBe('dialog');
        expect(extraBtn.getAttribute('aria-controls')).toBe('extraGamesOverlay');
        expect(extraBtn.textContent.trim()).toContain('EXTRA GAMES');
        expect(extraBtn.getAttribute('aria-label')).toMatch(/^Extra Games/);
    });

    it('the panel is a hidden modal with a grid, a close button and a support link', () => {
        document.body.innerHTML = INDEX_HTML;
        const overlay = document.getElementById('extraGamesOverlay');
        expect(overlay).not.toBeNull();
        expect(overlay.hidden).toBe(true);
        expect(overlay.getAttribute('role')).toBe('dialog');
        expect(overlay.getAttribute('aria-modal')).toBe('true');
        expect(overlay.querySelector('#extraGamesGrid')).not.toBeNull();
        expect(overlay.querySelector('#extraGamesCloseBtn')).not.toBeNull();

        const support = overlay.querySelector('#extraGamesSupportLink');
        expect(support).not.toBeNull();
        expect(support.getAttribute('href')).toBe(SUPPORT_HUB_URL);
    });

    it('lists Kiepie Quad plus the sibling games, each opening securely in a new tab', () => {
        const ids = EXTRA_GAMES.map((g) => g.id);
        expect(ids).toEqual([
            'kiepie-quad',
            'budget-boss',
            'phonics-fun',
            'moms-dragonfly',
            'ppf-quizbuddy',
            'mathmaster',
        ]);
        for (const game of EXTRA_GAMES) {
            expect(game.url.startsWith('https://')).toBe(true);
            expect(game.name.length).toBeGreaterThan(0);
            expect(game.tagline.length).toBeGreaterThan(0);
        }
        expect(EXTRA_GAMES.find((g) => g.id === 'kiepie-quad').url).toBe(
            'https://kiepie-quad-web.vercel.app'
        );
        expect(EXTRA_GAMES.find((g) => g.id === 'mathmaster').url).toBe(
            'https://math-master-html.vercel.app'
        );
    });

    it('renders a card per game with rel="noopener noreferrer" when initialised', async () => {
        document.body.innerHTML = INDEX_HTML;
        const mod = await import('../src/ui/ExtraGamesPanel.js');
        const panel = mod.initializeExtraGamesPanel();
        expect(panel).not.toBeNull();

        const grid = document.getElementById('extraGamesGrid');
        const cards = grid.querySelectorAll('.extra-game-card');
        expect(cards.length).toBe(EXTRA_GAMES.length);
        cards.forEach((card, i) => {
            expect(card.getAttribute('href')).toBe(EXTRA_GAMES[i].url);
            const rel = (card.getAttribute('rel') || '').split(/\s+/);
            expect(rel).toContain('noopener');
            expect(rel).toContain('noreferrer');
            expect(card.getAttribute('target')).toBe('_blank');
        });

        panel.open();
        expect(document.getElementById('extraGamesOverlay').hidden).toBe(false);
        panel.close();
        expect(document.getElementById('extraGamesOverlay').hidden).toBe(true);
    });

    it('preserves the exact 3 primary/secondary CTA buttons inside .menu-options', () => {
        document.body.innerHTML = INDEX_HTML;
        const buttons = Array.from(
            document.querySelectorAll('#mainMenuScreen .menu-options .menu-btn')
        ).map((el) => el.id);
        expect(buttons).toEqual(['levelsMenuBtn', 'createGameBtn', 'joinGameBtn']);
    });
});
