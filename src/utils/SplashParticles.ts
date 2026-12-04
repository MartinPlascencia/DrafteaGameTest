import { Container, Sprite, Assets, DestroyOptions, Texture } from "pixi.js";
import { ParticlesData } from "../types/game";
import gsap from "gsap";

type Particle = {
    sprite: Sprite;
    vx: number;
    vy: number;
    rotation: number;
    ignoreGravity: boolean;
    alive: boolean;
    /** Frame animation, per particle (several bursts with different textures can be alive at once). */
    animation: { prefix: string; frameCount: number; frameTime: number; frame: number; step: 1 | -1 } | null;
    /** Tweens owned by this particle (fade, coin flip), killed when it is recycled. */
    timers: gsap.core.Tween[];
    /** Next frame of the animation, killed when it is recycled. */
    frameCall: gsap.core.Tween | null;
};

/**
 * Bursts of sprites flying out from a point, with gravity, optional frame animation (e.g. a
 * spinning coin: type "animation", frameId "coin_" -> coin_00, coin_01...) and fade-out.
 * Screen-space: add it to the scene unscaled and give positions in its local space.
 * Call updateParticles(deltaTime) every frame.
 */
export default class SplashParticles extends Container {
    private _particles: Particle[] = [];
    private _pool: Particle[] = [];
    private _pendingBursts: Set<gsap.core.Tween> = new Set();

    public showSplashParticles(data: ParticlesData, position: { x: number; y: number }): void {
        const isAnimation = data.type === "animation";
        const prefix = data.frameId || data.id;
        const frameCount = data.numberOfFrames || 16;
        const frameTime = data.frameRate ? 1 / data.frameRate : 0.02;

        const isPortrait = window.innerHeight > window.innerWidth;
        const particlesScale = isPortrait ? data.scale.portrait : data.scale.landscape;

        for (let i = 0; i < data.numberOfParticles; i++) {
            const particle = this._getParticle();
            const sprite = particle.sprite;
            sprite.alpha = 1;
            sprite.rotation = data.randomAngle ? Math.random() * Math.PI * 2 : 0;
            sprite.scale.set(particlesScale.from + Math.random() * (particlesScale.to - particlesScale.from));
            sprite.position.set(position.x, position.y);

            const angle = Math.random() * 2 * Math.PI;
            const speed = data.speed * Math.random() * 3;
            particle.vx = Math.cos(angle) * speed;
            particle.vy = Math.sin(angle) * speed;
            particle.rotation = isAnimation ? 0 : Math.random() * 0.1;
            particle.ignoreGravity = data.ignoreGravity || false;
            particle.alive = true;

            if (isAnimation) {
                // Each particle gets its own start frame, speed and direction, so no two spin alike.
                const variation = data.frameRateVariation ?? 0;
                particle.animation = {
                    prefix,
                    frameCount,
                    frameTime: frameTime / (1 + (Math.random() * 2 - 1) * variation),
                    frame: Math.floor(Math.random() * frameCount),
                    step: data.randomDirection && Math.random() < 0.5 ? -1 : 1,
                };
                this._animateParticle(particle);
            } else {
                particle.animation = null;
                sprite.texture = Assets.get<Texture>(data.id);
            }

            if (data.isCoin) {
                particle.timers.push(gsap.to(sprite.scale, { x: 0, yoyo: true, repeat: -1, duration: 0.2 }));
            }

            this._particles.push(particle);

            if (data.disappearSeconds) {
                const { min, max } = data.disappearSeconds;
                particle.timers.push(gsap.to(sprite, {
                    alpha: 0,
                    duration: 0.4,
                    delay: min + Math.random() * (max - min),
                    onComplete: () => this._recycle(particle),
                }));
            }
        }
    }

    public showMultipleSplashParticles(
        data: ParticlesData,
        position: { x: number; y: number },
        numberOfTimes: number,
        timeBetween: number
    ): void {
        for (let i = 0; i < numberOfTimes; i++) {
            const call = gsap.delayedCall(i * timeBetween, () => {
                this._pendingBursts.delete(call);
                this.showSplashParticles(data, position);
            });
            this._pendingBursts.add(call);
        }
    }

    /** Stops bursts that haven't started yet (the particles already flying finish normally). */
    public cancelPendingBursts(): void {
        this._pendingBursts.forEach(call => call.kill());
        this._pendingBursts.clear();
    }

    public updateParticles(deltaTime: number): void {
        const bottom = window.innerHeight * 1.2;
        for (let i = this._particles.length - 1; i >= 0; i--) {
            const p = this._particles[i];
            p.sprite.x += p.vx * 0.7 * deltaTime;
            p.sprite.y += p.vy * deltaTime;
            p.sprite.rotation += p.rotation * deltaTime;
            if (!p.ignoreGravity) p.vy += 0.2 * deltaTime; // gravity

            if (p.sprite.y > bottom) this._recycle(p);
        }
    }

    public destroy(options?: DestroyOptions): void {
        this.cancelPendingBursts();
        [...this._particles].forEach(p => this._recycle(p));
        super.destroy(options);
    }

    private _animateParticle(particle: Particle): void {
        const animation = particle.animation;
        if (!particle.alive || !animation) return;
        const index = animation.frame < 10 ? `0${animation.frame}` : `${animation.frame}`;
        const texture = Assets.get<Texture>(animation.prefix + index);
        if (texture) particle.sprite.texture = texture;
        animation.frame = (animation.frame + animation.step + animation.frameCount) % animation.frameCount;
        particle.frameCall = gsap.delayedCall(animation.frameTime, () => this._animateParticle(particle));
    }

    /** Back to the pool. Safe to call twice (off-screen and fade-out can both trigger it). */
    private _recycle(particle: Particle): void {
        if (!particle.alive) return;
        particle.alive = false;
        particle.timers.forEach(timer => timer.kill());
        particle.timers = [];
        particle.frameCall?.kill();
        particle.frameCall = null;
        particle.animation = null;
        gsap.killTweensOf(particle.sprite.scale);
        particle.sprite.alpha = 0;
        const index = this._particles.indexOf(particle);
        if (index !== -1) this._particles.splice(index, 1);
        this._pool.push(particle);
    }

    private _getParticle(): Particle {
        const pooled = this._pool.pop();
        if (pooled) return pooled;
        const sprite = new Sprite();
        sprite.eventMode = 'none';
        sprite.anchor.set(0.5);
        this.addChild(sprite);
        return { sprite, vx: 0, vy: 0, rotation: 0, ignoreGravity: false, alive: false, animation: null, timers: [], frameCall: null };
    }
}
