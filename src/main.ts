import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';
import { installCursors } from './cursor/cursors.js';
import { trackLevel } from './progress/level.js';

installCursors();
trackLevel();

// Let the loading screen (index.html) paint before mounting the app, which
// takes the page's thread for a moment.
requestAnimationFrame(() => {
    window.setTimeout(() => {
        createApp(App).mount('#app');
    });
});
