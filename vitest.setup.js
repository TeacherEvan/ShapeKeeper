// Vitest setup file - provides localStorage polyfill for jsdom
// jsdom doesn't implement localStorage by default, so we add a simple in-memory implementation

function createStoragePolyfill() {
    let store = new Map();
    return {
        getItem: (key) => {
            const k = String(key);
            return store.has(k) ? store.get(k) : null;
        },
        setItem: (key, value) => {
            store.set(String(key), String(value));
        },
        removeItem: (key) => {
            store.delete(String(key));
        },
        clear: () => {
            store = new Map();
        },
        get length() {
            return store.size;
        },
        key: (index) => {
            const keys = Array.from(store.keys());
            return index >= 0 && index < keys.length ? keys[index] : null;
        },
    };
}

Object.defineProperty(global, 'localStorage', {
    value: createStoragePolyfill(),
    writable: true,
    configurable: true,
});

// Also polyfill sessionStorage for completeness
Object.defineProperty(global, 'sessionStorage', {
    value: createStoragePolyfill(),
    writable: true,
    configurable: true,
});

// Ensure globalThis.process exists for modules that read process.env
if (typeof globalThis.process === 'undefined') {
    globalThis.process = { env: {} };
} else if (!globalThis.process.env) {
    globalThis.process.env = {};
}

// Mock crypto.getRandomValues if not available
if (typeof global.crypto === 'undefined') {
    global.crypto = {
        getRandomValues: (arr) => {
            for (let i = 0; i < arr.length; i++) {
                arr[i] = Math.floor(Math.random() * 256);
            }
            return arr;
        },
        randomUUID: () =>
            'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
                const r = (Math.random() * 16) | 0;
                const v = c === 'x' ? r : (r & 0x3) | 0x8;
                return v.toString(16);
            }),
    };
} else if (!global.crypto.getRandomValues) {
    global.crypto.getRandomValues = (arr) => {
        for (let i = 0; i < arr.length; i++) {
            arr[i] = Math.floor(Math.random() * 256);
        }
        return arr;
    };
}
