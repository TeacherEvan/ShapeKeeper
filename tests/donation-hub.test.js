// Donation hub contract: donate.html is the shared tip page for all TeacherEvan
// games. A ?game=<id> tag must re-label the page and point the back link home.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const DONATE = fs.readFileSync(path.resolve(process.cwd(), 'donate.html'), 'utf8');
const HUB = fs.readFileSync(path.resolve(process.cwd(), 'scripts/donation-hub.js'), 'utf8');

describe('donation hub attribution', () => {
    it('loads the hub script CSP-safely and keeps the no-inline-script rule', () => {
        expect(DONATE).toContain('src="/scripts/donation-hub.js"');
        const noComments = DONATE.replace(/<!--[\s\S]*?-->/g, '');
        const inline = noComments.match(/<script(?![^>]*src=)[^>]*>[\s\S]*?<\/script>/g) || [];
        expect(inline).toEqual([]);
    });

    it('exposes the attribution slot, back link and the two copy blocks', () => {
        expect(DONATE).toContain('id="hubAttribution"');
        expect(DONATE).toContain('id="donateBackLink"');
        expect(DONATE).toContain('data-shapekeeper-copy');
        expect(DONATE).toContain('data-hub-copy');
        expect(HUB).toContain("params.get('game')");
        expect(HUB).toContain("dataset.visible = 'true'");
    });

    it('maps every sibling game that links here to a real destination', () => {
        for (const host of [
            'https://kiepie-quad-web.vercel.app',
            'https://budget-bitch-green.vercel.app',
            'https://phonics-fun-theta.vercel.app',
            'https://mom-s-dragonfly.vercel.app',
            'https://quiz-buddy-pp-ftense.vercel.app',
            'https://math-master-html.vercel.app',
        ]) {
            expect(HUB).toContain(host);
        }
    });

    it('keeps ShapeKeeper wording when no game tag is present', () => {
        expect(DONATE).toContain('Support ShapeKeeper');
        expect(HUB).toContain("if (!key || key === 'shapekeeper') return;");
    });
});
