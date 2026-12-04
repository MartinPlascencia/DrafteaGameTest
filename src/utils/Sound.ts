import { Howl, Howler } from "howler";

class Sound {
    private static instance: Sound;
    private _sounds: Map<string, Howl>;
    private _active: boolean = true;
    private _volume: number = 1.0;

    private constructor() {
        this._sounds = new Map();
    }

    public get active(): boolean {
        return this._active;
    }

    /** Master volume (0..1) for every sound, including the ones already playing. */
    public setVolume(volume: number): void {
        this._volume = volume;
        Howler.volume(volume);
    }

    public get volume(): number {
        return this._volume;
    }

    public setActive(active: boolean): void {
        this._active = active;
        Howler.mute(!active);
    }

    public static getInstance(): Sound {
        if (!Sound.instance) {
            Sound.instance = new Sound();
        }
        return Sound.instance;
    }

    async loadSound(key: string, url: string): Promise<void> {
        return new Promise((resolve, reject) => {
            const sound = new Howl({
                src: [url],
                preload: true,
                onload: () => {
                    this._sounds.set(key, sound);
                    resolve();
                },
                onloaderror: (id, error) => {
                    console.error(`Failed to load sound "${key}" from URL: ${url}`, error);
                    reject(error);
                }
            });
        });
    }

    /** `volume` is this sound's own volume (0..1); the master volume is applied on top of it. */
    public playSound(key: string, loop: boolean = false, volume: number = 1): void {
        if (!this._active) {
            return;
        }

        const sound = this._sounds.get(key);
        if (!sound) {
            console.error(`Sound "${key}" not found!`);
            return;
        }

        sound.loop(loop);
        sound.volume(volume);
        sound.play();
    }

    public stopSound(key: string): void {
        const sound = this._sounds.get(key);
        if (sound) {
            sound.stop();
        }
    }

    public stopAllSounds(): void {
        Howler.stop();
    }

    /** Freezes all audio where it is (used when the game pauses / the tab is hidden). */
    public suspend(): void {
        if (Howler.usingWebAudio && Howler.ctx) {
            Howler.ctx.suspend();
        } else {
            Howler.mute(true);
        }
    }

    /** Continues audio after suspend(). */
    public resume(): void {
        if (Howler.usingWebAudio && Howler.ctx) {
            Howler.ctx.resume();
        } else {
            Howler.mute(!this._active);
        }
    }
}

export default Sound.getInstance();
export { Sound };
