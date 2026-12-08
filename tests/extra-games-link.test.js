import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const INDEX_HTML = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');

describe('main menu Extra Games dashboard button', () => {
    it('renders #extraGamesBtn inside #mainMenuScreen pointing securely to Kiepie Quad', () => {
        document.body.innerHTML = INDEX_HTML;
        const menuScreen = document.getElementById('mainMenuScreen');
        expect(menuScreen).not.toBeNull();

        const extraBtn = menuScreen.querySelector('#extraGamesBtn');
        expect(extraBtn).not.toBeNull();
        expect(extraBtn.getAttribute('data-testid')).toBe('extra-games-button');
        expect(extraBtn.getAttribute('href')).toBe('https://kiepie-quad-web.vercel.app');
        expect(extraBtn.getAttribute('target')).toBe('_blank');

        const relTokens = (extraBtn.getAttribute('rel') || '').split(/\s+/).filter(Boolean);
        expect(relTokens).toContain('noopener');
        expect(relTokens).toContain('noreferrer');

        expect(extraBtn.textContent.trim()).toContain('EXTRA GAMES');
        expect(extraBtn.getAttribute('aria-label')).toMatch(/^Extra Games/);
    });

    it('preserves the exact 3 primary/secondary CTA buttons inside .menu-options', () => {
        document.body.innerHTML = INDEX_HTML;
        const buttons = Array.from(
            document.querySelectorAll('#mainMenuScreen .menu-options .menu-btn')
        ).map((el) => el.id);
        expect(buttons).toEqual(['levelsMenuBtn', 'createGameBtn', 'joinGameBtn']);
    });
});
