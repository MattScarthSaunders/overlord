type Listener = (scrollX: number) => void;

const listeners = new Set<Listener>();
let scrollX = 0;

export function setParallaxScroll(next: number) {
    scrollX = next;
    for (const listener of listeners) {
        listener(scrollX);
    }
}

export function getParallaxScroll() {
    return scrollX;
}

export function onParallaxScroll(listener: Listener) {
    listeners.add(listener);
    listener(scrollX);
    return () => {
        listeners.delete(listener);
    };
}
