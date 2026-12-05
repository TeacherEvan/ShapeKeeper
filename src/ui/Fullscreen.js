/**
 * Fullscreen utilities for ShapeKeeper
 * @module ui/Fullscreen
 */

/**
 * Request fullscreen mode
 */
export function requestFullscreen() {
    const elem = document.documentElement;
    if (elem.requestFullscreen) {
        Promise.resolve(elem.requestFullscreen()).catch(() => {});
    } else if (elem.webkitRequestFullscreen) {
        elem.webkitRequestFullscreen();
    }
}

/**
 * Exit fullscreen mode
 */
export function exitFullscreen() {
    if (document.fullscreenElement && document.exitFullscreen) {
        Promise.resolve(document.exitFullscreen()).catch(() => {});
    } else if (document.webkitFullscreenElement && document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
    }
}
