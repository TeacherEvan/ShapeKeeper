import { afterEach, describe, expect, it } from 'vitest';
import './donation-wise.js';

const GOOD_URL = 'https://wise.com/pay/me/ewaldtb';

function mountWiseBlock() {
    document.body.innerHTML = `
        <section id="wiseDonation" hidden>
            <a id="wiseDonationLink" href="#">Open Wise tip link</a>
        </section>
    `;
}

function runGuard() {
    window.ShapeKeeperConfigureWiseTip();
}

describe('donation-wise.js', () => {
    afterEach(() => {
        delete window.WISE_DONATION_URL;
        document.body.innerHTML = '';
    });

    it('reveals the Wise block for a valid wise.com pay link', () => {
        mountWiseBlock();
        window.WISE_DONATION_URL = GOOD_URL;
        runGuard();

        const section = document.getElementById('wiseDonation');
        const link = document.getElementById('wiseDonationLink');
        expect(section.hidden).toBe(false);
        expect(link.href).toBe(GOOD_URL);
    });

    it('hides the block for a lookalike host', () => {
        mountWiseBlock();
        window.WISE_DONATION_URL = 'https://wise.com.evil.example/pay/me/ewaldtb';
        runGuard();

        expect(document.getElementById('wiseDonation').hidden).toBe(true);
    });

    it('hides the block for a non-HTTPS URL', () => {
        mountWiseBlock();
        window.WISE_DONATION_URL = 'http://wise.com/pay/me/ewaldtb';
        runGuard();

        expect(document.getElementById('wiseDonation').hidden).toBe(true);
    });

    it('hides the block when no URL is configured', () => {
        mountWiseBlock();
        runGuard();

        expect(document.getElementById('wiseDonation').hidden).toBe(true);
    });
});
