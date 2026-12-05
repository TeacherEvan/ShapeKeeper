export const POPULATE_PLAYER_INDEX = -1;

function cryptoRandomUnit(): number {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
        const buf = new Uint32Array(1);
        globalThis.crypto.getRandomValues(buf);
        return buf[0] / 0x100000000;
    }
    throw new Error('CSPRNG unavailable for game multiplier/timeout RNG');
}

export function normalizeLineKey(r1: number, c1: number, r2: number, c2: number): string {
    if (r1 < r2 || (r1 === r2 && c1 < c2)) {
        return `${r1},${c1}-${r2},${c2}`;
    }
    return `${r2},${c2}-${r1},${c1}`;
}

export function getAllLineKeys(gridSize: number): string[] {
    const lines: string[] = [];
    if (!Number.isInteger(gridSize) || gridSize < 2) return lines;

    // Horizontal lines
    for (let r = 0; r < gridSize; r++) {
        for (let c = 0; c < gridSize - 1; c++) {
            lines.push(`${r},${c}-${r},${c + 1}`);
        }
    }
    // Vertical lines
    for (let r = 0; r < gridSize - 1; r++) {
        for (let c = 0; c < gridSize; c++) {
            lines.push(`${r},${c}-${r + 1},${c}`);
        }
    }
    return lines;
}

export function pickRandomFreeLine(
    allLines: string[],
    drawnLines: Set<string> | string[],
    rng: () => number = cryptoRandomUnit
): string | null {
    const drawnSet = drawnLines instanceof Set ? drawnLines : new Set(drawnLines);
    const free = allLines.filter((line) => !drawnSet.has(line));
    if (free.length === 0) return null;
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0;
    return free[Math.floor(clamped * free.length)] || null;
}

export function generateMultiplier(rng: () => number = cryptoRandomUnit):
    | { type: 'multiplier'; value: number }
    | undefined {
    const raw = rng();
    const rand = (Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 1 - Number.EPSILON) : 0) * 100;

    if (rand < 60) return { type: 'multiplier', value: 2 };
    if (rand < 80) return { type: 'multiplier', value: 3 };
    if (rand < 90) return { type: 'multiplier', value: 4 };
    if (rand < 95) return { type: 'multiplier', value: 5 };
    return { type: 'multiplier', value: 10 };
}
