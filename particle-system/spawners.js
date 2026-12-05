import { GAME_CONSTANTS } from '../constants.js';
import { prefersReducedMotion } from '../utils.js';

export function spawnSparkleEmojis(system, x, y, count = 3, cellSize = 20) {
    if (prefersReducedMotion()) return;
    const target = system.game?.animationSystem?.sparkleEmojis || system.sparkleEmojis;
    if (!Array.isArray(target)) return;
    for (let i = 0; i < count; i++) {
        const offsetRange = cellSize * 1.5;
        const randomX = x + (Math.random() - 0.5) * offsetRange;
        const randomY = y + (Math.random() - 0.5) * offsetRange;
        const emojiIndex = Math.floor(Math.random() * GAME_CONSTANTS.SPARKLE_EMOJIS.length);
        const emoji = GAME_CONSTANTS.SPARKLE_EMOJIS[emojiIndex];

        target.push({
            x: randomX,
            y: randomY,
            emoji,
            startTime: Date.now() + Math.random() * 150,
            duration: GAME_CONSTANTS.ANIMATION_KISS_DURATION + Math.random() * 300,
            scale: 0.4 + Math.random() * 0.4,
        });
    }
}

export function createMultiplierParticles(system, x, y) {
    if (prefersReducedMotion()) return;
    const sparkCount = GAME_CONSTANTS.PARTICLE_COUNT_MULTIPLIER_SPARKS;
    for (let i = 0; i < sparkCount; i++) {
        const angle = (Math.PI * 2 * i) / sparkCount;
        const speed = 2 + Math.random() * 3;

        const p = system.pool ? system.pool.acquire() : { trail: [] };
        if (!p) break;
        p.x = x;
        p.y = y;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed - 1;
        p.color = '#FFD700';
        p.size = 2 + Math.random() * 3;
        p.life = 1.0;
        p.decay = 0.01 + Math.random() * 0.01;
        if (Array.isArray(p.trail)) p.trail.length = 0;
        else p.trail = [];
        p.spark = true;
        p.smoke = false;
        system.particles.push(p);
    }

    const smokeCount = GAME_CONSTANTS.PARTICLE_COUNT_MULTIPLIER_SMOKE;
    for (let i = 0; i < smokeCount; i++) {
        const p = system.pool ? system.pool.acquire() : { trail: [] };
        if (!p) break;
        p.x = x + (Math.random() - 0.5) * 20;
        p.y = y;
        p.vx = (Math.random() - 0.5) * 0.5;
        p.vy = -1 - Math.random() * 1.5;
        p.color = '#888888';
        p.size = 5 + Math.random() * 5;
        p.life = 1.0;
        p.decay = 0.008;
        if (Array.isArray(p.trail)) p.trail.length = 0;
        else p.trail = [];
        p.spark = false;
        p.smoke = true;
        system.particles.push(p);
    }
}
