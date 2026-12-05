import {AssetsManifest, Assets} from 'pixi.js';
export default class LoadAssets {

    public async loadManifest(manifest: AssetsManifest): Promise<void> {
        return new Promise((resolve, reject) => {
            // preferWorkers: false: images load on the main thread, so the <link rel="preload"> copies in
            // index.html are reused (a worker can't see them) and they show up in the page's own
            // resource timings (StartupTimings). Decoding still happens off the main thread
            // (createImageBitmap), and this game only loads a handful of images.
            Assets.init({ manifest, preferences: { preferWorkers: false } }).then(() => {
                resolve();
            }).catch((error) => {
                console.error('Error loading manifest:', error);
                reject(error);
            });
        });
    }

    public async loadBundle(bundleName: string, progressCallback?: (progress: number) => void): Promise<void> {
        return new Promise((resolve, reject) => {
            Assets.loadBundle(bundleName, progress => {
                progressCallback && progressCallback(progress);
            }).then(async () => {
                resolve();
            }).catch((error) => {
                console.error(`Error loading bundle:${bundleName}`, error);
                reject(error);
            });
        });
    }
}