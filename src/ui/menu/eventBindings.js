/**
 * Screen-specific event binding helpers for the menu runtime.
 *
 * The monolithic `bindMenuEventHandlers` has been decomposed into three
 * domain controller modules (see src/ui/menu/):
 *   - localSetupEvents.js   local game setup (AI, timer, grid, start/load)
 *   - lobbyEvents.js        room create/join, open-lobby browser, invites
 *   - sessionEvents.js      session lifecycle (start/leave/exit/rematch)
 *
 * This file remains the single composition entry point imported by
 * MenuNavigation.js, preserving the public `bindMenuEventHandlers(deps)` API.
 */

import { exitFullscreen, requestFullscreen } from '../Fullscreen.js';
import { toggleTheme } from '../ThemeManager.js';
import { bindGameControlsPanel, createGameControlsPanel } from '../GameControlsPanel.js';
import { maybeShowOzowDonationPrompt, handleOzowReturn } from '../OzowDonation.js';
import { maybeShowPayPalDonationPrompt, handlePayPalReturn } from '../PayPalDonation.js';
import { showToast } from '../Toast.js';

import { renderLevelsGrid } from '../LevelsScreen.js';
import { showScreen } from '../ScreenTransition.js';

import { bindLocalSetupEvents } from './localSetupEvents.js';
import { bindLobbyEvents } from './lobbyEvents.js';
import { bindSessionEvents } from './sessionEvents.js';

export function bindMenuEventHandlers(deps) {
    // Generic main-menu wiring (not owned by any single domain module).
    document.getElementById('themeToggle')?.addEventListener('click', toggleTheme);

    document.getElementById('supportBtn')?.addEventListener('click', async () => {
        const { soundManager } = deps.getState()?.game || {};
        try {
            // Show both Ozow and PayPal donation options
            await maybeShowOzowDonationPrompt({
                level: 5, // Force show on manual trigger
                soundManager,
                force: true,
            });
            // The Ozow modal will handle the selection; if user dismisses, we could show PayPal
            // For now, the support button triggers Ozow as primary (SA-local), PayPal as future option
        } catch (error) {
            console.error('[Support] Donation prompt failed:', error);
            showToast('Could not open donation prompt', 'error');
        }
    });

    // Handle Ozow return URL on page load
    handleOzowReturn();

    // Handle PayPal return URL on page load
    handlePayPalReturn();

    document.getElementById('levelsMenuBtn')?.addEventListener('click', () => {
        renderLevelsGrid(deps);
        showScreen('levelsScreen');
    });

    document.getElementById('localPlayBtn')?.addEventListener('click', () => {
        showScreen('localSetupScreen');
    });

    document.getElementById('backToMenuFromLevels')?.addEventListener('click', () => {
        showScreen('mainMenuScreen');
    });

    // Domain controllers.
    bindLocalSetupEvents(deps);
    bindLobbyEvents(deps);
    bindSessionEvents(deps);
}
