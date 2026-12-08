/**
 * ShapeKeeper Welcome Screen Animation
 * Implements flocking behavior (boids algorithm) with spatial partitioning for performance
 * Enhanced with modern visual effects: connection lines, mouse interaction, particle trails
 *
 * @module ui/WelcomeAnimation
 */

import { LevelsProgress, getVisibleSpriteCount } from './LevelsProgress.js';
import { SpriteFireworksManager, advanceSpriteLifecycle } from './SpriteFireworks.js';
import { SPRITE_PALETTES, hexToRgbChannels } from './sprite-palette.js';
import { SpriteSparks, triggerHaptic } from './sprite-sparks.js';
import { drawSphereSprite } from './sprite-sphere.js';
import { SpriteTrail, TRAIL_CAPACITY, TRAIL_MAX_SEGMENT } from './sprite-trail.js';

/**
 * All sprite physics were tuned per *frame* at 60 Hz. Stepping on a fixed
 * clock keeps 90/120/144 Hz phones from running the playground at 1.5-2.4x
 * speed (and with half-length motion trails).
 */
export const PHYSICS_STEP_MS = 1000 / 60;
/** Accept frames up to this early so 60 Hz timer jitter never drops a step. */
const STEP_JITTER_MS = 2;
/** Catch-up cap after a hitch: never spiral into a burst of updates. */
const MAX_STEPS_PER_FRAME = 2;
/** Pointer travel (px) beyond which a press is a swipe, not a tap. */
export const TAP_SLOP_PX = 14;
/** Number of musical zones across the screen; mirrors the pentatonic scale. */
const NOTE_ZONES = 10;
/** Scale a grabbed sprite swells to; the spring overshoots it on release. */
const GRAB_SCALE = 1.7;

/** Spectrum hue (degrees) for a screen x, quantised to the sound's note zones. */
export function hueForX(x, width) {
    if (!(width > 0)) return 0;
    const zone = Math.min(NOTE_ZONES - 1, Math.max(0, Math.floor((x / width) * NOTE_ZONES)));
    return Math.round((zone / (NOTE_ZONES - 1)) * 300);
}

/** Aurora band data for background shimmer effect. */
const AURORA_BANDS = 4;
const AURORA_SPEED = 0.015; // px per frame at 60Hz

export class WelcomeAnimation {
    constructor() {
        this.canvas = document.getElementById('welcomeCanvas');
        this.ctx = this.canvas.getContext('2d');
        this.floatingParticles = [];
        const levelsState = LevelsProgress.getState();
        // Sprites shown on home and side screens strictly reflect collected count (min 1, max 300).
        this.particleCount = getVisibleSpriteCount(levelsState);
        this.animationFrameId = null;
        this.isDimmed = false;
        this.fireworksManager = new SpriteFireworksManager();
        this.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.isEasterEggActive = LevelsProgress.isEasterEggUnlocked();
        this.spatialPartitionGrid = null;
        this.partitionCellSize = 140;
        this.mousePosition = { x: -1000, y: -1000 };
        this.mouseInfluenceRadius = 200;
        this.connectionDistance = 140;
        this.particleTypes = ['sphere'];
        // Full-spectrum sprite ink, one family per hue band. Lives in
        // ui/sprite-palette so the hue/contrast contract is unit-testable.
        this.colorPalette = SPRITE_PALETTES;
        // Canvas clear colour + constellation link ink per theme. These mirror the
        // cosmic substrate tokens in styles/cosmic-identity.css so the animated
        // canvas never tints the page off-brand.
        this.canvasTint = { light: '247, 244, 236', dark: '11, 14, 20' };
        this.constellationInk = { light: '29, 78, 216', dark: '245, 183, 39' };

        this.activePointers = new Map();
        this.grabbedSprites = new Map();
        this.ripples = [];
        this.sparks = new SpriteSparks();
        this.stepAccumulator = 0;
        this._nextParticleId = 0;
        this._neighborBuffer = [];
        this._boundListeners = [];
        this.celestialStars = [];
        this.isPaused = false;
        this.isScreenPaused = false;
        this.isDestroyed = false;
        this._motionMediaQuery =
            typeof window !== 'undefined' && typeof window.matchMedia === 'function'
                ? window.matchMedia('(prefers-reduced-motion: reduce)')
                : null;
        this.reducedMotion = Boolean(this._motionMediaQuery?.matches);
        this.onInteractionCallback = null;

        // Aurora shimmer state
        this.auroraBands = [];
        this.initAuroraBands();

        this.initializeCanvas();
        this.createParticles();
        if (this.reducedMotion) {
            this.renderParticles();
        } else {
            this.startAnimationLoop();
        }

        this._addListener(window, 'resize', () => this.handleViewportResize());
        this._addListener(this.canvas, 'mousemove', (e) => this.handleMouseMove(e));
        this._addListener(this.canvas, 'mouseleave', () => this.handleMouseLeave());
        this._addListener(this.canvas, 'touchmove', (e) => this.handleTouchMove(e), {
            passive: true,
        });
        this._addListener(this.canvas, 'touchend', () => this.handleMouseLeave());
        this._addListener(this.canvas, 'pointerdown', (e) => this.handlePointerDown(e));
        this._addListener(window, 'pointermove', (e) => this.handlePointerMove(e));
        this._addListener(window, 'pointerup', (e) => this.handlePointerUp(e));
        this._addListener(window, 'pointercancel', (e) => this.handlePointerUp(e));

        this._addListener(document, 'visibilitychange', () => {
            if (document.hidden) {
                this.pause();
            } else if (!this.isScreenPaused && !this.reducedMotion) {
                this.resume();
            }
        });

        this._addListener(window, 'shapekeeper:themeChanged', () => {
            this.recolorForCurrentTheme();
        });

        this._addListener(window, 'shapekeeper:screenChanged', (e) => {
            const screenId = e?.detail?.screenId;
            if (!screenId) return;
            if (screenId === 'mainMenuScreen') {
                if (this.canvas?.id !== 'welcomeCanvas') {
                    this.transitionToMainMenu();
                }
                this.isScreenPaused = false;
                if (!this.reducedMotion && !document.hidden) {
                    this.resume();
                } else {
                    this.renderParticles();
                }
            } else if (screenId === 'gameScreen') {
                this.isScreenPaused = false;
                if (!this.reducedMotion && !document.hidden) {
                    this.resume();
                }
            } else {
                this.isScreenPaused = true;
                this.pause();
            }
        });

        if (
            this._motionMediaQuery &&
            typeof this._motionMediaQuery.addEventListener === 'function'
        ) {
            this._addListener(this._motionMediaQuery, 'change', (e) => {
                this.reducedMotion = Boolean(e?.matches);
                if (this.reducedMotion) {
                    this.pause();
                    this.renderParticles();
                } else if (!this.isScreenPaused && !document.hidden) {
                    this.resume();
                }
            });
        }
    }

    /** Initialize aurora shimmer bands for background depth. */
    initAuroraBands() {
        const w = this.logicalWidth || 800;
        const h = this.logicalHeight || 600;
        let seed = ((Math.round(w) * 73856093) ^ (Math.round(h) * 19349663)) >>> 0 || 1337;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        this.auroraBands = [];
        for (let i = 0; i < AURORA_BANDS; i++) {
            const hue = Math.round(rand() * 360);
            this.auroraBands.push({
                y: rand() * h,
                height: 40 + rand() * 80,
                hue,
                alpha: 0.02 + rand() * 0.04,
                speed: AURORA_SPEED * (0.7 + rand() * 0.6),
                phase: rand() * Math.PI * 2,
            });
        }
    }

    _addListener(target, type, handler, options) {
        if (!target || typeof target.addEventListener !== 'function') return;
        target.addEventListener(type, handler, options);
        this._boundListeners.push({ target, type, handler, options });
    }

    initializeCanvas() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = window.innerWidth * dpr;
        this.canvas.height = window.innerHeight * dpr;
        this.canvas.style.width = window.innerWidth + 'px';
        this.canvas.style.height = window.innerHeight + 'px';
        if (typeof this.ctx.setTransform === 'function') {
            this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        } else {
            this.ctx.scale(dpr, dpr);
        }
        this.logicalWidth = window.innerWidth;
        this.logicalHeight = window.innerHeight;
        this.initCelestialStars();
        this.initializeSpatialPartitioning();
    }

    /**
     * Seed 48 deterministic pinprick starlight points for the celestial stage.
     * Allocated only on init/resize so the render loop pays zero GC cost.
     */
    initCelestialStars() {
        const w = this.logicalWidth || 800;
        const h = this.logicalHeight || 600;
        let seed = ((Math.round(w) * 73856093) ^ (Math.round(h) * 19349663)) >>> 0 || 1337;
        const rand = () => {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            return seed / 4294967296;
        };

        this.celestialStars = [];
        for (let i = 0; i < 48; i++) {
            this.celestialStars.push({
                x: rand() * w,
                y: rand() * h,
                r: 0.6 + rand() * 0.9,
                alpha: 0.08 + rand() * 0.24,
                phase: rand() * Math.PI * 2,
                gold: i % 5 === 0,
            });
        }
    }

    /**
     * Draw subtle ambient starlight and two concentric rotating astrolabe rings
     * centered on the stage. Uses short ticks only (<= 8px) and respects
     * prefers-reduced-motion as well as the dimmed gameplay canvas state.
     */
    drawCelestialStage(ctx) {
        const w = this.logicalWidth;
        const h = this.logicalHeight;
        if (!(w > 0) || !(h > 0) || !ctx) return;

        const dark = this.isDarkTheme();
        const dimScale = this.isDimmed ? 0.6 : 1;
        const t = this.reducedMotion ? 0 : (this.lastFrameTime || 0) * 0.001;
        const goldRgb = dark ? '245, 183, 39' : '140, 85, 0';
        const cobaltRgb = dark ? '92, 155, 255' : '29, 78, 216';

        for (let i = 0; i < this.celestialStars.length; i++) {
            const s = this.celestialStars[i];
            const twinkle = this.reducedMotion ? 1 : 0.72 + 0.28 * Math.sin(t * 1.4 + s.phase);
            const a = s.alpha * twinkle * dimScale * (dark ? 1 : 0.65);
            ctx.fillStyle = s.gold
                ? `rgba(${goldRgb}, ${a})`
                : dark
                  ? `rgba(226, 232, 240, ${a})`
                  : `rgba(${cobaltRgb}, ${a * 0.85})`;
            ctx.beginPath?.();
            ctx.arc?.(s.x, s.y, s.r, 0, Math.PI * 2);
            ctx.fill?.();
        }

        const cx = w * 0.5;
        const cy = h * 0.5;
        const minDim = Math.min(w, h);
        const rOuter = minDim * 0.44;
        const rInner = minDim * 0.3;
        const angle = this.reducedMotion ? 0 : (this.lastFrameTime || 0) * 0.000045;

        ctx.save?.();
        ctx.translate?.(cx, cy);

        ctx.fillStyle = `rgba(${cobaltRgb}, ${(dark ? 0.035 : 0.03) * dimScale})`;
        ctx.beginPath?.();
        ctx.arc?.(0, 0, rInner * 1.08, 0, Math.PI * 2);
        ctx.fill?.();

        ctx.save?.();
        ctx.rotate?.(angle);
        ctx.setLineDash?.([3, 9]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${goldRgb}, ${(dark ? 0.12 : 0.13) * dimScale})`;
        ctx.beginPath?.();
        ctx.arc?.(0, 0, rOuter, 0, Math.PI * 2);
        ctx.stroke?.();
        ctx.setLineDash?.([]);
        ctx.restore?.();

        ctx.save?.();
        ctx.rotate?.(-angle * 1.4);
        ctx.lineWidth = 1;
        ctx.strokeStyle = `rgba(${cobaltRgb}, ${(dark ? 0.11 : 0.11) * dimScale})`;
        ctx.beginPath?.();
        ctx.arc?.(0, 0, rInner, 0, Math.PI * 2);
        ctx.stroke?.();

        for (let k = 0; k < 6; k++) {
            const theta = (k * Math.PI) / 3;
            const cos = Math.cos(theta);
            const sin = Math.sin(theta);
            ctx.strokeStyle = `rgba(${goldRgb}, ${(dark ? 0.18 : 0.16) * dimScale})`;
            ctx.beginPath?.();
            ctx.moveTo?.(cos * (rInner - 4), sin * (rInner - 4));
            ctx.lineTo?.(cos * (rInner + 4), sin * (rInner + 4));
            ctx.stroke?.();

            ctx.fillStyle = `rgba(${k % 2 === 0 ? goldRgb : cobaltRgb}, ${(dark ? 0.24 : 0.22) * dimScale})`;
            ctx.beginPath?.();
            ctx.arc?.(cos * rInner, sin * rInner, 2.2, 0, Math.PI * 2);
            ctx.fill?.();
        }
        ctx.restore?.();

        ctx.restore?.();
    }

    clearAllParticleTrails() {
        if (!Array.isArray(this.floatingParticles)) return;
        for (const p of this.floatingParticles) {
            p.trail?.clear?.();
        }
    }

    handleViewportResize() {
        this.clearAllParticleTrails();
        this.initializeCanvas();
    }

    initializeSpatialPartitioning() {
        this.gridCols = Math.ceil(this.logicalWidth / this.partitionCellSize);
        this.gridRows = Math.ceil(this.logicalHeight / this.partitionCellSize);
        this.spatialPartitionGrid = Array(this.gridRows)
            .fill(null)
            .map(() =>
                Array(this.gridCols)
                    .fill(null)
                    .map(() => [])
            );
    }

    updateSpatialPartitionGrid() {
        for (let row of this.spatialPartitionGrid) {
            for (let cell of row) {
                cell.length = 0;
            }
        }

        for (let particle of this.floatingParticles) {
            const gridX = Math.floor(particle.x / this.partitionCellSize);
            const gridY = Math.floor(particle.y / this.partitionCellSize);
            if (gridX >= 0 && gridX < this.gridCols && gridY >= 0 && gridY < this.gridRows) {
                this.spatialPartitionGrid[gridY][gridX].push(particle);
            }
        }
    }

    getNeighboringParticles(particle, out = this._neighborBuffer) {
        const gridX = Math.floor(particle.x / this.partitionCellSize);
        const gridY = Math.floor(particle.y / this.partitionCellSize);
        out.length = 0;

        for (let dy = -1; dy <= 1; dy++) {
            const ny = gridY + dy;
            if (ny < 0 || ny >= this.gridRows) continue;
            const row = this.spatialPartitionGrid[ny];
            for (let dx = -1; dx <= 1; dx++) {
                const nx = gridX + dx;
                if (nx < 0 || nx >= this.gridCols) continue;
                const cell = row[nx];
                for (let k = 0; k < cell.length; k++) {
                    out.push(cell[k]);
                }
            }
        }

        return out;
    }

    transitionToGameScreen() {
        const gameCanvas = document.getElementById('gameBackgroundCanvas');
        if (gameCanvas) {
            this.clearAllParticleTrails();
            this.canvas = gameCanvas;
            this.ctx = gameCanvas.getContext('2d');
            this.isDimmed = true;
            this.initializeCanvas();
        }
    }

    transitionToMainMenu() {
        const welcomeCanvas = document.getElementById('welcomeCanvas');
        if (welcomeCanvas) {
            this.clearAllParticleTrails();
            this.canvas = welcomeCanvas;
            this.ctx = welcomeCanvas.getContext('2d');
            this.isDimmed = false;
            this.initializeCanvas();
        }
    }

    moveToGameScreen() {
        this.transitionToGameScreen();
    }
    moveBackToMainMenu() {
        this.transitionToMainMenu();
    }

    /**
     * @param {{spawn?: boolean}} [opts] spawn=true grows the sprite in with an
     *   elastic pop instead of appearing at full size.
     */
    createSingleParticle({ spawn = false } = {}) {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const palette = this.colorPalette[isDark ? 'dark' : 'light'];
        const colorSet = palette[Math.floor(Math.random() * palette.length)];
        const colorVariant = Math.random();
        let color;
        if (colorVariant < 0.4) color = colorSet.primary;
        else if (colorVariant < 0.7) color = colorSet.secondary;
        else color = colorSet.accent;

        return {
            id: ++this._nextParticleId,
            x: Math.random() * this.logicalWidth,
            y: Math.random() * this.logicalHeight,
            vx: (Math.random() - 0.5) * 1.5,
            vy: (Math.random() - 0.5) * 1.5,
            color,
            baseColor: color,
            // Pre-parsed channels: the draw loop builds rgba() strings every
            // frame, so never parse the hex on the hot path.
            rgb: hexToRgbChannels(color),
            size: 3.6 + Math.random() * 2.6,
            baseSize: 3.6 + Math.random() * 2.6,
            type: 'sphere',
            neighborhoodRadius: 120,
            maxSpeed: 1.8,
            maxForce: 0.04,
            trail: new SpriteTrail(TRAIL_CAPACITY),
            pulsePhase: Math.random() * Math.PI * 2,
            pulseSpeed: 0.02 + Math.random() * 0.03,
            pop: spawn && !this.reducedMotion ? 0 : 1,
            popV: 0,
        };
    }

    createParticles() {
        for (let i = 0; i < this.particleCount; i++) {
            this.floatingParticles.push(this.createSingleParticle());
        }
    }

    syncWithLevelsProgress() {
        const state = LevelsProgress.getState();
        this.isEasterEggActive = LevelsProgress.isEasterEggUnlocked(state);
        const targetCount = getVisibleSpriteCount(state);
        this.particleCount = targetCount;
        while (this.floatingParticles.length > targetCount) {
            this.releaseIfGrabbed(this.floatingParticles.pop());
        }
        while (this.floatingParticles.length < targetCount) {
            this.floatingParticles.push(this.createSingleParticle({ spawn: true }));
        }
    }

    setSideScreenActive(active) {
        this.isSideScreenActive = active;
        this.syncWithLevelsProgress();
    }

    /** Drop any pointer still holding a sprite that just left the flock. */
    releaseIfGrabbed(particle) {
        if (!particle?.isGrabbed) return;
        for (const [id, grab] of this.grabbedSprites) {
            if (grab.particle === particle) this.grabbedSprites.delete(id);
        }
        particle.isGrabbed = false;
    }

    recolorForCurrentTheme() {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        const palette = this.colorPalette[isDark ? 'dark' : 'light'];
        if (!Array.isArray(palette) || palette.length === 0) return;

        for (let i = 0; i < this.floatingParticles.length; i++) {
            const p = this.floatingParticles[i];
            const colorSet = palette[i % palette.length];
            const variant = i % 3;
            const nextColor =
                variant === 0
                    ? colorSet.primary
                    : variant === 1
                      ? colorSet.secondary
                      : colorSet.accent;
            p.color = nextColor;
            p.baseColor = nextColor;
            p.rgb = hexToRgbChannels(nextColor);
        }
        if (this.isPaused || this.reducedMotion) {
            this.renderParticles();
        }
    }

    applyFlockingBehavior(particle) {
        let sepX = 0;
        let sepY = 0;
        let alignX = 0;
        let alignY = 0;
        let cohX = 0;
        let cohY = 0;
        let neighborCount = 0;

        const nearbyParticles = this.getNeighboringParticles(particle);

        for (let i = 0; i < nearbyParticles.length; i++) {
            const other = nearbyParticles[i];
            if (other === particle) continue;

            const dx = other.x - particle.x;
            const dy = other.y - particle.y;
            const distSq = dx * dx + dy * dy;
            const maxDistSq = particle.neighborhoodRadius * particle.neighborhoodRadius;

            if (distSq < maxDistSq && distSq > 0) {
                neighborCount++;

                const dist = Math.sqrt(distSq);

                if (dist < 30) {
                    sepX -= dx / dist;
                    sepY -= dy / dist;
                }

                alignX += other.vx;
                alignY += other.vy;

                cohX += other.x;
                cohY += other.y;
            }
        }

        // Mouse/touch influence
        const mouseDx = this.mousePosition.x - particle.x;
        const mouseDy = this.mousePosition.y - particle.y;
        const mouseDistSq = mouseDx * mouseDx + mouseDy * mouseDy;
        const mouseInfluenceRadiusSq = this.mouseInfluenceRadius * this.mouseInfluenceRadius;

        if (mouseDistSq < mouseInfluenceRadiusSq && mouseDistSq > 0) {
            const mouseDist = Math.sqrt(mouseDistSq);
            const influence = 1 - mouseDist / this.mouseInfluenceRadius;
            particle.vx -= (mouseDx / mouseDist) * influence * 0.5;
            particle.vy -= (mouseDy / mouseDist) * influence * 0.5;
        }

        if (neighborCount > 0) {
            alignX /= neighborCount;
            alignY /= neighborCount;

            cohX = cohX / neighborCount - particle.x;
            cohY = cohY / neighborCount - particle.y;
        }

        const separationWeight = 1.8;
        const alignmentWeight = 1.0;
        const cohesionWeight = 0.8;

        particle.vx += sepX * separationWeight * particle.maxForce;
        particle.vy += sepY * separationWeight * particle.maxForce;
        particle.vx += alignX * alignmentWeight * particle.maxForce * 0.1;
        particle.vy += alignY * alignmentWeight * particle.maxForce * 0.1;
        particle.vx += cohX * cohesionWeight * particle.maxForce * 0.01;
        particle.vy += cohY * cohesionWeight * particle.maxForce * 0.01;

        const speed = Math.sqrt(particle.vx * particle.vx + particle.vy * particle.vy);
        if (speed > particle.maxSpeed) {
            particle.vx = (particle.vx / speed) * particle.maxSpeed;
            particle.vy = (particle.vy / speed) * particle.maxSpeed;
        }
    }

    updateParticlePositions() {
        this.updateSpatialPartitionGrid();

        const nowTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
        for (const ptr of this.activePointers.values()) {
            const heldDuration = nowTime - ptr.startTime;
            const travelled = Math.hypot(
                ptr.x - (ptr.startX ?? ptr.x),
                ptr.y - (ptr.startY ?? ptr.y)
            );
            if (!ptr.isSingularity && heldDuration >= 280 && travelled <= TAP_SLOP_PX) {
                ptr.isSingularity = true;
                this.notifyInteraction({ type: 'singularity_start', x: ptr.x, y: ptr.y });
            }
            if (ptr.isSingularity && Math.random() < 0.3) {
                const angle = Math.random() * Math.PI * 2;
                const spawnDist = 35 + Math.random() * 65;
                this.emitSparks(
                    ptr.x + Math.cos(angle) * spawnDist,
                    ptr.y + Math.sin(angle) * spawnDist,
                    this.noteInk(ptr.x),
                    {
                        count: 1,
                        speed: 1.5,
                        driftX: -Math.cos(angle) * 1.8 - Math.sin(angle) * 1.2,
                        driftY: -Math.sin(angle) * 1.8 + Math.cos(angle) * 1.2,
                    }
                );
            }
        }

        for (let particle of this.floatingParticles) {
            this.advancePop(particle);

            // A grabbed sprite is teleported by the pointer: its stored history
            // would smear a diagonal streak across the canvas, so drop it.
            if (particle.isGrabbed) {
                particle.trail.clear();
                continue;
            }

            particle.trail.push(particle.x, particle.y);

            this.applyFlockingBehavior(particle);

            // Magnetic snap: when a sprite is grabbed, nearby particles are gently pulled toward cursor
            const grab = this.grabbedSprites.values().next().value;
            if (grab) {
                const gx = grab.particle.x;
                const gy = grab.particle.y;
                const dx = gx - particle.x;
                const dy = gy - particle.y;
                const dist = Math.hypot(dx, dy);
                const MAGNET_RADIUS = 140;
                if (dist < MAGNET_RADIUS && dist > 15) {
                    const pull = 0.15 * (1 - dist / MAGNET_RADIUS) * 0.8;
                    particle.vx += (dx / dist) * pull;
                    particle.vy += (dy / dist) * pull;
                }
            }

            // Swirl or gravitational singularity around active pointers
            for (const ptr of this.activePointers.values()) {
                const dx = ptr.x - particle.x;
                const dy = ptr.y - particle.y;
                const dist = Math.hypot(dx, dy);

                if (ptr.isSingularity) {
                    if (dist > 8) {
                        const pull = Math.min(2.5, 400 / (dist + 50));
                        const tangentX = -dy / dist;
                        const tangentY = dx / dist;
                        particle.vx += (dx / dist) * pull * 0.12 + tangentX * pull * 0.18;
                        particle.vy += (dy / dist) * pull * 0.12 + tangentY * pull * 0.18;
                    }
                } else if (dist < 250 && dist > 20) {
                    const tangentX = -dy / dist;
                    const tangentY = dx / dist;
                    particle.vx += tangentX * 0.4 + (dx / dist) * 0.15;
                    particle.vy += tangentY * 0.4 + (dy / dist) * 0.15;
                }
            }

            // Ripple repulsion
            for (const ripple of this.ripples) {
                const dx = particle.x - ripple.x;
                const dy = particle.y - ripple.y;
                const dist = Math.hypot(dx, dy);
                if (Math.abs(dist - ripple.radius) < 30 && dist > 0) {
                    // The shove fades with the wave, so late rings only nudge.
                    const push = 1.8 * Math.max(0, 1 - (ripple.t ?? 0));
                    particle.vx += (dx / dist) * push;
                    particle.vy += (dy / dist) * push;
                }
            }

            particle.x += particle.vx;
            particle.y += particle.vy;

            particle.pulsePhase += particle.pulseSpeed;
            particle.size = particle.baseSize * (0.92 + 0.08 * Math.sin(particle.pulsePhase));

            // Edge wrap is a teleport. Restart the trail so the jump is never
            // stroked as a line across the whole canvas.
            if (this.wrapParticleIntoViewport(particle)) {
                particle.trail.clear();
            }
        }

        // Update ripples: ease-out expansion (fast start, soft landing) with a
        // matching fade, instead of a constant-speed linear ring.
        for (let i = this.ripples.length - 1; i >= 0; i--) {
            const r = this.ripples[i];
            r.t = (r.t ?? 0) + 0.03;
            const t = Math.min(1, r.t);
            const eased = 1 - Math.pow(1 - t, 3);
            r.radius = 2 + (r.maxRadius - 2) * eased;
            r.alpha = (r.baseAlpha ?? 0.85) * Math.pow(1 - t, 1.6);
            if (r.t >= 1 || r.alpha <= 0.005) {
                this.ripples.splice(i, 1);
            }
        }

        this.sparks.update();
    }

    /**
     * Damped spring on the sprite's scale: swells when grabbed, overshoots
     * and settles when released, and pops in elastically when spawned.
     */
    advancePop(particle) {
        if (typeof particle.pop !== 'number') {
            particle.pop = 1;
            particle.popV = 0;
        }
        if (this.reducedMotion) {
            particle.pop = 1;
            particle.popV = 0;
            return;
        }
        const target = particle.isGrabbed ? GRAB_SCALE : 1;
        particle.popV = ((particle.popV || 0) + (target - particle.pop) * 0.22) * 0.72;
        particle.pop = Math.max(0, particle.pop + particle.popV);
    }

    isDarkTheme() {
        return document.documentElement.getAttribute('data-theme') === 'dark';
    }

    /** Note-matched ink for ripples/sparks, legible on both theme backdrops. */
    noteInk(x, alpha = 1) {
        const hue = hueForX(x, this.logicalWidth);
        const lightness = this.isDarkTheme() ? 66 : 42;
        return `hsla(${hue}, 100%, ${lightness}%, ${alpha})`;
    }

    emitSparks(x, y, color, opts) {
        if (this.reducedMotion) return;
        this.sparks.burst(x, y, color, opts);
    }

    /**
     * Wrap a sprite that has left the viewport, preserving the overshoot
     * (modulo) instead of snapping it to the opposite edge. Snapping discarded
     * up to maxSpeed px of travel per wrap.
     *
     * @returns {boolean} true when the sprite teleported (trail must be reset).
     */
    wrapParticleIntoViewport(particle) {
        const width = this.logicalWidth;
        const height = this.logicalHeight;
        if (!(width > 0) || !(height > 0)) return false;

        let wrapped = false;
        if (particle.x < 0) {
            particle.x += width;
            wrapped = true;
        } else if (particle.x > width) {
            particle.x -= width;
            wrapped = true;
        }
        if (particle.y < 0) {
            particle.y += height;
            wrapped = true;
        } else if (particle.y > height) {
            particle.y -= height;
            wrapped = true;
        }

        if (particle.x < 0 || particle.x > width)
            particle.x = Math.max(0, Math.min(width, particle.x));
        if (particle.y < 0 || particle.y > height)
            particle.y = Math.max(0, Math.min(height, particle.y));

        return wrapped;
    }

    handleMouseMove(e) {
        const rect = this.canvas.getBoundingClientRect();
        this.mousePosition.x = e.clientX - rect.left;
        this.mousePosition.y = e.clientY - rect.top;
    }

    handleTouchMove(e) {
        if (e.touches.length > 0) {
            const rect = this.canvas.getBoundingClientRect();
            this.mousePosition.x = e.touches[0].clientX - rect.left;
            this.mousePosition.y = e.touches[0].clientY - rect.top;
        }
    }

    handleMouseLeave() {
        this.mousePosition.x = -1000;
        this.mousePosition.y = -1000;
    }

    onInteraction(callback) {
        this.onInteractionCallback = callback;
    }

    notifyInteraction(event) {
        if (typeof this.onInteractionCallback === 'function') {
            this.onInteractionCallback(event);
        }
    }

    hitTestSprite(clientX, clientY) {
        if (!this.canvas) return null;
        const rect = this.canvas.getBoundingClientRect();
        const x = clientX - rect.left;
        const y = clientY - rect.top;
        const hitRadius = 36;
        const hitRadiusSq = hitRadius * hitRadius;

        for (let i = this.floatingParticles.length - 1; i >= 0; i--) {
            const p = this.floatingParticles[i];
            if (p.fireworksState && p.fireworksState.phase !== 'alive') continue;
            const dx = p.x - x;
            const dy = p.y - y;
            if (dx * dx + dy * dy <= hitRadiusSq) {
                return p;
            }
        }
        return null;
    }

    handlePointerDown(e) {
        if (!this.canvas) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const hit = this.hitTestSprite(e.clientX, e.clientY);
        if (hit) {
            hit.isGrabbed = true;
            hit.trail.clear();
            hit.popV = (hit.popV || 0) + 0.25;
            this.emitSparks(x, y, hit.color, { count: 6, speed: 2.2 });
            this.grabbedSprites.set(e.pointerId, {
                particle: hit,
                lastX: x,
                lastY: y,
                vx: 0,
                vy: 0,
                lastTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
            });
            this.notifyInteraction({ type: 'grab', x, y, speed: 2 });
        } else {
            this.activePointers.set(e.pointerId, {
                x,
                y,
                startX: x,
                startY: y,
                startTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
            });
            this.notifyInteraction({ type: 'touch', x, y, speed: 1 });
        }
    }

    handlePointerMove(e) {
        if (!this.canvas) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const grab = this.grabbedSprites.get(e.pointerId);
        if (grab) {
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const dt = Math.max(1, now - grab.lastTime);
            grab.vx = ((x - grab.lastX) / dt) * 16.67;
            grab.vy = ((y - grab.lastY) / dt) * 16.67;
            grab.lastX = x;
            grab.lastY = y;
            grab.lastTime = now;

            grab.particle.x = x;
            grab.particle.y = y;

            const speed = Math.hypot(grab.vx, grab.vy);
            this.notifyInteraction({ type: 'drag', x, y, speed });
        } else if (this.activePointers.has(e.pointerId)) {
            const ptr = this.activePointers.get(e.pointerId);
            const moveDx = x - ptr.x;
            const moveDy = y - ptr.y;
            const moveDist = Math.hypot(moveDx, moveDy);
            ptr.x = x;
            ptr.y = y;
            if (moveDist > 2) {
                this.emitSparks(x, y, this.noteInk(x), {
                    count: 1,
                    speed: 0.8,
                    driftX: -moveDx * 0.08,
                    driftY: -moveDy * 0.08,
                });
            }
            this.notifyInteraction({ type: 'swirl', x, y, speed: 1.2 });
        }
    }

    handlePointerUp(e) {
        if (!this.canvas) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;

        const grab = this.grabbedSprites.get(e.pointerId);
        if (grab) {
            grab.particle.isGrabbed = false;
            // Start a fresh trail from the drop point — never from the grab point.
            grab.particle.trail.clear();
            grab.particle.vx = Math.max(-12, Math.min(12, grab.vx || 0));
            grab.particle.vy = Math.max(-12, Math.min(12, grab.vy || 0));
            this.grabbedSprites.delete(e.pointerId);
            const speed = Math.hypot(grab.vx, grab.vy);
            if (speed > 2) {
                this.emitSparks(x, y, grab.particle.color, {
                    count: Math.min(14, 4 + Math.round(speed)),
                    speed: 2 + speed * 0.3,
                    driftX: grab.vx * 0.25,
                    driftY: grab.vy * 0.25,
                });
            }
            // Haptic feedback on fling
            triggerHaptic(8);
            this.notifyInteraction({ type: 'fling', x, y, speed });
        } else if (this.activePointers.has(e.pointerId)) {
            const ptr = this.activePointers.get(e.pointerId);
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const heldDuration = now - ptr.startTime;
            // A page swipe that starts on empty canvas is quick too: only a press
            // that stayed put (and was not cancelled) counts as a tap.
            const travelled = Math.hypot(
                ptr.x - (ptr.startX ?? ptr.x),
                ptr.y - (ptr.startY ?? ptr.y)
            );
            if (ptr.isSingularity) {
                // Supernova bloom release!
                for (const particle of this.floatingParticles) {
                    if (particle.isGrabbed) continue;
                    const dx = particle.x - ptr.x;
                    const dy = particle.y - ptr.y;
                    const dist = Math.hypot(dx, dy) || 1;
                    if (dist < 360) {
                        const blast = Math.min(14, (1 - dist / 360) * 12 + 3);
                        particle.vx = (dx / dist) * blast;
                        particle.vy = (dy / dist) * blast;
                        particle.popV = (particle.popV || 0) + 0.35;
                    }
                }
                this.ripples.push({
                    x: ptr.x,
                    y: ptr.y,
                    radius: 4,
                    maxRadius: 320,
                    alpha: 1.0,
                    baseAlpha: 1.0,
                    t: 0,
                    hue: hueForX(ptr.x, this.logicalWidth),
                });
                // Secondary inner ripple for depth
                this.ripples.push({
                    x: ptr.x,
                    y: ptr.y,
                    radius: 4,
                    maxRadius: 180,
                    alpha: 0.6,
                    baseAlpha: 0.6,
                    t: 0.15,
                    hue: hueForX(ptr.x, this.logicalWidth),
                });
                this.emitSparks(ptr.x, ptr.y, this.noteInk(ptr.x), { count: 36, speed: 6.5 });
                // Strong haptic for supernova
                triggerHaptic([20, 30, 20]);
                this.notifyInteraction({ type: 'supernova', x: ptr.x, y: ptr.y, speed: 6 });
            } else if (
                heldDuration < 280 &&
                travelled <= TAP_SLOP_PX &&
                e.type !== 'pointercancel'
            ) {
                // Quick tap on empty space -> ripple!
                this.ripples.push({
                    x: ptr.x,
                    y: ptr.y,
                    radius: 2,
                    maxRadius: 180,
                    alpha: 0.85,
                    baseAlpha: 0.85,
                    t: 0,
                    hue: hueForX(ptr.x, this.logicalWidth),
                });
                this.emitSparks(ptr.x, ptr.y, this.noteInk(ptr.x), { count: 10, speed: 3.2 });
                triggerHaptic(6);
                this.notifyInteraction({ type: 'ripple', x: ptr.x, y: ptr.y, speed: 3 });
            }
            this.activePointers.delete(e.pointerId);
        }
    }

    drawParticleShape(ctx, particle, x, y, size, alpha) {
        drawSphereSprite(ctx, particle, x, y, size, alpha, this.isDarkTheme());
    }

    renderShapeGeometry(ctx, _type, size) {
        ctx.beginPath?.();
        ctx.arc?.(0, 0, size, 0, Math.PI * 2);
    }

    /** Resolve a `{ light, dark }` token map against the live document theme. */
    themedInk(tokenMap) {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        return isDark ? tokenMap.dark : tokenMap.light;
    }

    renderParticles() {
        // Clear cleanly so the CSS radial cosmic nebula shines through in both
        // Dark Void and Dawn Light themes; SpriteTrail already renders tapered
        // motion trails via drawTrails().
        if (typeof this.ctx.clearRect === 'function') {
            this.ctx.clearRect(0, 0, this.logicalWidth, this.logicalHeight);
        }

        // The sprite playground is the home screen and both side screens. On
        // the game canvas even a dimmed sprite read as a stray coloured pixel,
        // so gameplay gets a completely clean background (zero wasted strokes).
        if (this.isDimmed) {
            return;
        }

        this.drawAuroraShimmer(this.ctx);
        this.drawCelestialStage(this.ctx);
        const particleAlpha = 0.85;

        // Draw connections first (behind particles)
        this.drawConnections(particleAlpha);

        // Draw particle trails
        this.drawTrails(particleAlpha);

        if (this.ripples.length > 0) this.drawRipples();

        for (const ptr of this.activePointers.values()) {
            if (!ptr.isSingularity) continue;
            const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
            const pulse = Math.sin(now / 140) * 4;
            const hue = hueForX(ptr.x, this.logicalWidth);
            const lightness = this.isDarkTheme() ? 68 : 45;
            this.ctx.save();
            this.ctx.strokeStyle = `hsla(${hue}, 100%, ${lightness}%, 0.65)`;
            this.ctx.lineWidth = 2;
            this.ctx.beginPath();
            this.ctx.arc(ptr.x, ptr.y, 24 + pulse, 0, Math.PI * 2);
            this.ctx.stroke();
            this.ctx.fillStyle = `hsla(${hue}, 100%, ${lightness}%, 0.15)`;
            this.ctx.fill();
            this.ctx.restore();
        }

        // Draw particles
        for (let particle of this.floatingParticles) {
            const eggScale = particle.fireworksState?.scale ?? 1;
            const eggAlpha = particle.fireworksState?.alpha ?? 1;
            if (eggAlpha <= 0.01 || eggScale <= 0.01) continue;

            if (particle.isGrabbed) {
                const orbitR = particle.size * 2.8 * (1 + 0.08 * Math.sin(this.lastFrameTime / 90));
                this.ctx.save();
                this.ctx.globalAlpha = 0.35 * particleAlpha;
                this.ctx.strokeStyle = particle.color;
                this.ctx.lineWidth = 1.2;
                this.ctx.setLineDash?.([4, 5]);
                this.ctx.beginPath();
                this.ctx.arc(particle.x, particle.y, orbitR * 1.28, 0, Math.PI * 2);
                this.ctx.stroke();

                this.ctx.setLineDash?.([]);
                this.ctx.globalAlpha = 0.72 * particleAlpha;
                this.ctx.lineWidth = 2;
                this.ctx.beginPath();
                this.ctx.arc(particle.x, particle.y, orbitR, 0, Math.PI * 2);
                this.ctx.stroke();
                this.ctx.restore();
            }

            const smallFlockBoost = this.floatingParticles.length <= 6 ? 1.22 : 1;
            const drawnSize = particle.size * smallFlockBoost * eggScale * (particle.pop ?? 1);
            this.drawParticleShape(
                this.ctx,
                particle,
                particle.x,
                particle.y,
                drawnSize,
                particleAlpha * eggAlpha
            );
        }

        this.sparks.render(this.ctx, { additive: this.isDarkTheme() });

        if (this.isEasterEggActive && !this.isDimmed) {
            this.fireworksManager.render(this.ctx);
        }
    }

    /** Draw subtle aurora shimmer bands for background atmospheric depth. */
    drawAuroraShimmer(ctx) {
        if (this.reducedMotion) return;
        const w = this.logicalWidth;
        const h = this.logicalHeight;
        if (!(w > 0) || !(h > 0)) return;
        if (typeof ctx.createLinearGradient !== 'function') return;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';

        for (const band of this.auroraBands) {
            // Slow horizontal drift
            band.y = ((band.y + band.speed) % (h + band.height * 2)) - band.height;

            // Pulsing alpha
            const pulse = 0.6 + 0.4 * Math.sin(this.lastFrameTime * 0.0008 + band.phase);
            const alpha = band.alpha * pulse * (this.isDarkTheme() ? 1 : 0.5);

            const gradient = ctx.createLinearGradient(0, band.y, 0, band.y + band.height);
            gradient.addColorStop(0, `hsla(${band.hue}, 70%, ${this.isDarkTheme() ? 55 : 45}%, 0)`);
            gradient.addColorStop(
                0.5,
                `hsla(${band.hue}, 70%, ${this.isDarkTheme() ? 55 : 45}%, ${alpha})`
            );
            gradient.addColorStop(1, `hsla(${band.hue}, 70%, ${this.isDarkTheme() ? 55 : 45}%, 0)`);

            ctx.fillStyle = gradient;
            ctx.fillRect(0, band.y, w, band.height);
        }

        ctx.restore();
    }

    /** Note-coloured double ring with a soft fill; thins as it fades. */
    drawRipples() {
        const ctx = this.ctx;
        ctx.save();
        for (const r of this.ripples) {
            const a = Math.max(0, r.alpha);
            const hue = r.hue ?? hueForX(r.x, this.logicalWidth);
            const lightness = this.isDarkTheme() ? 66 : 42;
            const ink = (alpha) => `hsla(${hue}, 100%, ${lightness}%, ${alpha})`;

            ctx.fillStyle = ink(a * 0.1);
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = ink(a);
            ctx.lineWidth = 0.8 + 2.4 * a;
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
            ctx.stroke();

            ctx.strokeStyle = ink(a * 0.5);
            ctx.lineWidth = 0.6 + 1.2 * a;
            ctx.beginPath();
            ctx.arc(r.x, r.y, r.radius * 0.72, 0, Math.PI * 2);
            ctx.stroke();
        }
        ctx.restore();
    }

    drawConnections(alpha) {
        const fallbackInk = this.themedInk(this.constellationInk);
        const maxDistSq = this.connectionDistance * this.connectionDistance;
        const arcThresholdSq = 72 * 72;
        const t = this.reducedMotion ? 0 : (this.lastFrameTime || 0) * 0.001;
        this.ctx.lineWidth = 0.85;

        for (let i = 0; i < this.floatingParticles.length; i++) {
            const p1 = this.floatingParticles[i];
            if (p1.fireworksState && p1.fireworksState.phase !== 'alive') continue;
            // The link takes its colour from the sprite that owns it, so the
            // constellation spans the whole palette instead of a cyan haze.
            const linkInk = p1.rgb || fallbackInk;
            const nearby = this.getNeighboringParticles(p1);

            for (let j = 0; j < nearby.length; j++) {
                const p2 = nearby[j];
                if (p1 === p2) continue;
                if (p1.id !== undefined && p2.id !== undefined && p1.id >= p2.id) continue;
                if (p2.fireworksState && p2.fireworksState.phase !== 'alive') continue;

                const dx = p2.x - p1.x;
                const dy = p2.y - p1.y;
                const distSq = dx * dx + dy * dy;

                if (distSq < maxDistSq) {
                    const opacity = alpha * 0.36 * (1 - distSq / maxDistSq);
                    this.ctx.strokeStyle = `rgba(${linkInk}, ${opacity})`;
                    this.ctx.beginPath();
                    this.ctx.moveTo(p1.x, p1.y);
                    if (!this.reducedMotion && distSq > 0 && distSq < arcThresholdSq) {
                        const dist = Math.sqrt(distSq);
                        const arcAmp =
                            Math.sin(t * 12 + (p1.id || 1) * 3.1 + (p2.id || 2) * 1.7) *
                            3.2 *
                            (1 - dist / 72);
                        const nx = -dy / dist;
                        const ny = dx / dist;
                        this.ctx.lineTo(
                            (p1.x + p2.x) * 0.5 + nx * arcAmp,
                            (p1.y + p2.y) * 0.5 + ny * arcAmp
                        );
                    }
                    this.ctx.lineTo(p2.x, p2.y);
                    this.ctx.stroke();
                }
            }
        }
    }

    drawTrails(alpha) {
        const ctx = this.ctx;
        const baseTrailAlpha = alpha * 0.3;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        const strokeRun = (run, particle) => {
            if (run.length < 2) return;
            // Calculate average velocity for this run to modulate trail intensity
            let totalVx = 0,
                totalVy = 0,
                velCount = 0;
            if (particle._recentVelocities && particle._recentVelocities.length > 0) {
                for (const v of particle._recentVelocities) {
                    totalVx += v.vx;
                    totalVy += v.vy;
                    velCount++;
                }
            }
            const avgSpeed =
                velCount > 0
                    ? Math.hypot(totalVx / velCount, totalVy / velCount)
                    : particle.maxSpeed * 0.5;
            // Normalize speed (0-1): maxSpeed is ~1.8, so avgSpeed/2.5 gives ~0-0.7 range
            const speedNorm = Math.min(1, avgSpeed / 2.5);

            // Trail opacity scales with speed (slow = faint, fast = vivid)
            const trailAlpha = baseTrailAlpha * (0.3 + 0.7 * speedNorm);
            ctx.globalAlpha = trailAlpha;

            // Trail width tapers from head (1.6px) to tail (0.4px)
            ctx.lineWidth = 1.6;

            // Color shifts toward accent-primary at high velocity
            const isDark = this.isDarkTheme();
            const accentHue = isDark ? 45 : 30; // gold hue
            const speedHue = speedNorm > 0.5 ? accentHue : null;

            ctx.beginPath();
            ctx.moveTo(run[0].x, run[0].y);
            for (let i = 1; i < run.length; i++) {
                const t = i / (run.length - 1); // 0 at tail, 1 at head
                // Taper width
                ctx.lineWidth = 0.4 + 1.2 * t;
                // Color shift at high speed
                if (speedHue !== null && t > 0.6) {
                    const shiftAmt = ((t - 0.6) / 0.4) * speedNorm;
                    ctx.strokeStyle = `hsla(${speedHue}, 90%, ${isDark ? 65 : 45}%, ${trailAlpha * shiftAmt})`;
                } else {
                    ctx.strokeStyle = particle.color;
                }
                ctx.lineTo(run[i].x, run[i].y);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(run[i].x, run[i].y);
            }
        };

        for (let particle of this.floatingParticles) {
            if (particle.fireworksState && particle.fireworksState.phase !== 'alive') continue;
            if (!particle.trail || particle.trail.length < 2) continue;

            // Store recent velocities for trail modulation (last 5 frames)
            if (!particle._recentVelocities) particle._recentVelocities = [];
            particle._recentVelocities.unshift({ vx: particle.vx, vy: particle.vy });
            if (particle._recentVelocities.length > 5) particle._recentVelocities.pop();

            // forEachRun drops teleport segments (edge wrap, drag, resize) so a
            // sprite can never paint a full-span line across the canvas.
            particle.trail.forEachRun((run) => strokeRun(run, particle), TRAIL_MAX_SEGMENT);
        }
        ctx.globalAlpha = 1;
    }

    startAnimationLoop() {
        if (this.isPaused || this.reducedMotion || this.isDestroyed) {
            this.animationFrameId = null;
            return;
        }
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const dtMs = Math.min(100, Math.max(1, now - (this.lastFrameTime || now)));
        this.lastFrameTime = now;

        if (this.isEasterEggActive && !this.isDimmed) {
            for (let particle of this.floatingParticles) {
                const result = advanceSpriteLifecycle(particle, dtMs, Math.random, {
                    width: this.logicalWidth,
                    height: this.logicalHeight,
                });
                if (result.triggerBurst) {
                    this.fireworksManager.spawnBurst(particle.x, particle.y, particle.color);
                    this.notifyInteraction({
                        type: 'firework',
                        x: particle.x,
                        y: particle.y,
                        speed: 2,
                    });
                }
            }
            this.fireworksManager.update(dtMs);
        }

        // Fixed 60 Hz physics: see PHYSICS_STEP_MS. Frames that land between
        // steps (high-refresh displays) skip both update and draw, so motion
        // speed and trail length are identical on every display.
        this.stepAccumulator += dtMs;
        const steps = Math.min(
            MAX_STEPS_PER_FRAME,
            Math.floor((this.stepAccumulator + STEP_JITTER_MS) / PHYSICS_STEP_MS)
        );
        if (steps > 0) {
            this.stepAccumulator = Math.max(0, this.stepAccumulator - steps * PHYSICS_STEP_MS);
            for (let i = 0; i < steps; i++) this.updateParticlePositions();
            this.renderParticles();
        }
        this.animationFrameId = requestAnimationFrame(() => this.startAnimationLoop());
    }

    pause() {
        this.isPaused = true;
        this.stopAnimation();
    }

    resume() {
        if (this.isDestroyed || this.reducedMotion) return;
        if (!this.isPaused && this.animationFrameId !== null) return;
        this.isPaused = false;
        this.lastFrameTime = typeof performance !== 'undefined' ? performance.now() : Date.now();
        this.stepAccumulator = 0;
        this.startAnimationLoop();
    }

    stopAnimation() {
        if (this.animationFrameId) {
            cancelAnimationFrame(this.animationFrameId);
            this.animationFrameId = null;
        }
    }

    destroy() {
        if (this.isDestroyed) return;
        this.isDestroyed = true;
        this.pause();
        for (const { target, type, handler, options } of this._boundListeners) {
            try {
                target.removeEventListener(type, handler, options);
            } catch {
                // ignore
            }
        }
        this._boundListeners = [];
        this.activePointers.clear();
        this.grabbedSprites.clear();
    }

    stop() {
        this.stopAnimation();
    }
    animate() {
        this.startAnimationLoop();
    }
    initDots() {
        this.createParticles();
    }
}
