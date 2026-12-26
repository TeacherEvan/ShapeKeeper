/*
 * Shared donation hub attribution (CSP-safe external script).
 *
 * donate.html is the single tip page for every TeacherEvan game. Each game
 * links here as donate.html?game=<id>; this script swaps the ShapeKeeper-only
 * copy for generic hub copy and points the back link at the game the visitor
 * came from. Unknown / missing ids fall back to the ShapeKeeper wording.
 */
(function configureDonationHubAttribution() {
    'use strict';

    var GAMES = {
        shapekeeper: { label: 'ShapeKeeper', url: '/' },
        kiepie: { label: 'Kiepie Quad', url: 'https://kiepie-quad-web.vercel.app' },
        'budget-boss': { label: 'Budget Boss', url: 'https://budget-bitch-green.vercel.app' },
        budgetboss: { label: 'Budget Boss', url: 'https://budget-bitch-green.vercel.app' },
        budgetbitch: { label: 'Budget Boss', url: 'https://budget-bitch-green.vercel.app' },
        phonics: { label: 'Phonics Fun', url: 'https://phonics-fun-theta.vercel.app' },
        'phonics-fun': { label: 'Phonics Fun', url: 'https://phonics-fun-theta.vercel.app' },
        phonicsfun: { label: 'Phonics Fun', url: 'https://phonics-fun-theta.vercel.app' },
        dragonfly: { label: "Mom's Dragonfly", url: 'https://mom-s-dragonfly.vercel.app' },
        'moms-dragonfly': { label: "Mom's Dragonfly", url: 'https://mom-s-dragonfly.vercel.app' },
        momsddragonfly: { label: "Mom's Dragonfly", url: 'https://mom-s-dragonfly.vercel.app' },
        quizbuddy: { label: 'PPF QuizBuddy', url: 'https://quiz-buddy-pp-ftense.vercel.app' },
        'ppf-quizbuddy': { label: 'PPF QuizBuddy', url: 'https://quiz-buddy-pp-ftense.vercel.app' },
        mathmaster: { label: 'Math Master', url: 'https://math-master-html.vercel.app' },
        mathmasterhtml: { label: 'Math Master', url: 'https://math-master-html.vercel.app' },
        'extra-games': { label: 'Extra Games', url: '/' },
    };

    function readGameParam() {
        try {
            var params = new URLSearchParams(window.location.search);
            var raw = (params.get('game') || '').trim().toLowerCase();
            if (!raw || raw.length > 32) return '';
            return Object.prototype.hasOwnProperty.call(GAMES, raw) ? raw : '';
        } catch (_) {
            return '';
        }
    }

    function apply() {
        var key = readGameParam();
        if (!key || key === 'shapekeeper') return;
        var game = GAMES[key];

        var attribution = document.getElementById('hubAttribution');
        if (attribution) {
            attribution.textContent =
                'You came from ' + game.label + ' — thank you for supporting free games.';
            attribution.dataset.visible = 'true';
        }

        var back = document.getElementById('donateBackLink');
        if (back) {
            back.href = game.url;
            back.textContent = '← Back to ' + game.label;
        }

        var title = document.getElementById('donateTitle');
        if (title) title.textContent = 'Support ' + game.label;
        document.title = 'Support ' + game.label;

        var shapeCopy = document.querySelectorAll('[data-shapekeeper-copy]');
        for (var i = 0; i < shapeCopy.length; i += 1) shapeCopy[i].hidden = true;
        var hubCopy = document.querySelectorAll('[data-hub-copy]');
        for (var j = 0; j < hubCopy.length; j += 1) hubCopy[j].hidden = false;
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', apply, { once: true });
    } else {
        apply();
    }
})();
