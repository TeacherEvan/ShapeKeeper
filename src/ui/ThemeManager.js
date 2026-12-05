/**
 * ShapeKeeper Theme Manager
 * Handles dark/light theme switching with localStorage persistence
 * @module ui/ThemeManager
 */

const STORAGE_KEY = 'shapekeeper_theme';
const DEFAULT_THEME = 'dark';
const VALID_THEMES = new Set(['dark', 'light']);

function readStoredTheme() {
    if (typeof localStorage === 'undefined') return DEFAULT_THEME;
    try {
        const stored = localStorage.getItem(STORAGE_KEY);
        return VALID_THEMES.has(stored) ? stored : DEFAULT_THEME;
    } catch {
        return DEFAULT_THEME;
    }
}

function writeStoredTheme(theme) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {
        // Storage may be blocked or full; keep in-memory theme attribute.
    }
}

function updateThemeMeta(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
        meta.setAttribute('content', theme === 'light' ? '#f7f4ec' : '#0b0e14');
    }
}

export function initializeTheme() {
    const savedTheme = readStoredTheme();
    document.documentElement.setAttribute('data-theme', savedTheme);
    updateThemeButton(savedTheme);
    updateThemeMeta(savedTheme);
}

function dispatchThemeChanged(theme) {
    if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('shapekeeper:themeChanged', { detail: { theme } }));
    }
}

/**
 * Toggle between light and dark themes
 */
export function toggleTheme() {
    const currentTheme = document.documentElement.getAttribute('data-theme') || DEFAULT_THEME;
    const newTheme = currentTheme === 'light' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', newTheme);
    writeStoredTheme(newTheme);
    updateThemeButton(newTheme);
    updateThemeMeta(newTheme);
    dispatchThemeChanged(newTheme);
}

/**
 * Update theme toggle button icon
 * @param {string} theme - Current theme ('light' or 'dark')
 */
function updateThemeButton(theme) {
    const themeToggle = document.getElementById('themeToggle');
    if (themeToggle) {
        themeToggle.textContent = theme === 'light' ? '🌙' : '☀️';
        themeToggle.setAttribute(
            'aria-label',
            theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'
        );
        themeToggle.title = theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode';
    }
}

/**
 * Get current theme
 * @returns {string} Current theme
 */
export function getCurrentTheme() {
    return document.documentElement.getAttribute('data-theme') || DEFAULT_THEME;
}
