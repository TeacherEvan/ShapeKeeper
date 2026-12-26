/**
 * Extra Games panel — the dashboard's window into the sibling TeacherEvan games.
 *
 * The main menu EXTRA GAMES button used to link straight to Kiepie Quad. It now
 * opens this panel so every sibling game is one tap away, together with a single
 * support link that lands on the shared donation hub (donate.html) with a
 * ?game= tag so tips can be attributed.
 *
 * Every game opens in a new tab with rel="noopener noreferrer".
 */

/** Sibling games shown in the panel. Order = display order. */
export const EXTRA_GAMES = [
    {
        id: 'kiepie-quad',
        name: 'Kiepie Quad',
        tagline: 'Quad, pogo brawler, F1 car and a unicorn in a 100×100m combat arena.',
        url: 'https://kiepie-quad-web.vercel.app',
        accent: '#ff7a1a',
    },
    {
        id: 'budget-boss',
        name: 'Budget Boss',
        tagline: 'Privacy-first budgeting that stays on your device.',
        url: 'https://budget-bitch-green.vercel.app',
        accent: '#f5b727',
    },
    {
        id: 'phonics-fun',
        name: 'Phonics Fun',
        tagline: 'Space-themed A–Z letter sounds for young readers.',
        url: 'https://phonics-fun-theta.vercel.app',
        accent: '#7cd4ff',
    },
    {
        id: 'moms-dragonfly',
        name: "Mom's Dragonfly",
        tagline: 'Offline travel companion: nearby places, budget, tickets, reminders.',
        url: 'https://mom-s-dragonfly.vercel.app',
        accent: '#8be9a8',
    },
    {
        id: 'ppf-quizbuddy',
        name: 'PPF QuizBuddy',
        tagline: 'English tense trainer with 90 questions and grammar insights.',
        url: 'https://quiz-buddy-pp-ftense.vercel.app',
        accent: '#c39bff',
    },
    {
        id: 'mathmaster',
        name: 'Math Master',
        tagline: 'Star Wars-themed algebra and arithmetic drills with falling-symbol capture.',
        url: 'https://math-master-html.vercel.app',
        accent: '#ffd166',
    },
];

export const SUPPORT_HUB_URL = 'donate.html?game=extra-games';

const FOCUSABLE =
    'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"]), input, select, textarea';

function buildCard(game) {
    const card = document.createElement('a');
    card.className = 'extra-game-card';
    card.href = game.url;
    card.target = '_blank';
    card.rel = 'noopener noreferrer';
    card.dataset.gameId = game.id;
    card.style.setProperty('--extra-game-accent', game.accent);

    const name = document.createElement('span');
    name.className = 'extra-game-name';
    name.textContent = game.name;

    const tagline = document.createElement('span');
    tagline.className = 'extra-game-tagline';
    tagline.textContent = game.tagline;

    const arrow = document.createElement('span');
    arrow.className = 'extra-game-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '↗';

    card.append(name, tagline, arrow);
    card.setAttribute('aria-label', `${game.name} — opens in a new tab`);
    return card;
}

/**
 * Wire the Extra Games panel.
 * Safe to call on every screen change: listeners are bound once.
 * @returns {{open: () => void, close: () => void, isOpen: () => boolean} | null}
 */
export function initializeExtraGamesPanel() {
    const button = document.getElementById('extraGamesBtn');
    const overlay = document.getElementById('extraGamesOverlay');
    if (!button || !overlay) return null;

    const grid = overlay.querySelector('#extraGamesGrid');
    const closeBtn = overlay.querySelector('#extraGamesCloseBtn');
    let lastFocused = null;

    if (grid && grid.dataset.populated !== 'true') {
        grid.dataset.populated = 'true';
        grid.replaceChildren(...EXTRA_GAMES.map(buildCard));
    }

    const isOpen = () => !overlay.hidden;

    function open() {
        lastFocused = document.activeElement;
        overlay.hidden = false;
        overlay.setAttribute('aria-hidden', 'false');
        const first = overlay.querySelector(FOCUSABLE);
        if (first && typeof first.focus === 'function') first.focus();
        window.dispatchEvent(
            new CustomEvent('shapekeeper:extraGamesOpened', { detail: { open: true } })
        );
    }

    function close() {
        if (overlay.hidden) return;
        overlay.hidden = true;
        overlay.setAttribute('aria-hidden', 'true');
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
        window.dispatchEvent(
            new CustomEvent('shapekeeper:extraGamesOpened', { detail: { open: false } })
        );
    }

    if (button.dataset.extraGamesWired !== 'true') {
        button.dataset.extraGamesWired = 'true';
        button.addEventListener('click', (event) => {
            event.preventDefault();
            open();
        });
    }

    if (closeBtn && closeBtn.dataset.extraGamesWired !== 'true') {
        closeBtn.dataset.extraGamesWired = 'true';
        closeBtn.addEventListener('click', close);
    }

    if (overlay.dataset.extraGamesWired !== 'true') {
        overlay.dataset.extraGamesWired = 'true';
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) close();
        });
        overlay.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                event.preventDefault();
                close();
                return;
            }
            if (event.key !== 'Tab') return;
            const focusables = Array.from(overlay.querySelectorAll(FOCUSABLE));
            if (focusables.length === 0) return;
            const first = focusables[0];
            const last = focusables[focusables.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        });
    }

    return { open, close, isOpen };
}

export default initializeExtraGamesPanel;
