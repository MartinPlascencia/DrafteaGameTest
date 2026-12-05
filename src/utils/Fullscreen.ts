/**
 * Full screen on phones. Browsers only allow it right after a tap, so call it from a button's
 * onClick (the START button). Desktop is left alone (pointer: fine), and where the browser has no
 * Fullscreen API for pages (Safari on iPhone) it does nothing.
 */
export function enterFullscreenOnPhones(): void {
    if (typeof document === 'undefined' || document.fullscreenElement) return;
    if (!window.matchMedia?.('(pointer: coarse)').matches) return;
    const root = document.documentElement;
    if (!root.requestFullscreen) return;
    root.requestFullscreen({ navigationUI: 'hide' }).catch(error => {
        console.warn('[Fullscreen] Not allowed here:', error);
    });
}
