import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';
import { installCursors } from './cursor/cursors.js';

installCursors();

// Let the loading screen (src/loading/boot.ts) paint its first frame before
// mounting the app, which takes the main thread for a moment.
requestAnimationFrame(() => {
    window.setTimeout(() => {
        createApp(App).mount('#app');
    });
});
