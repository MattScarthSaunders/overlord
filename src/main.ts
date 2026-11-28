import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';
import { installCursors } from './cursor/cursors.js';

installCursors();

// Let the loading screen (index.html) paint before mounting the app, which
// takes the page's thread for a moment.
requestAnimationFrame(() => {
    window.setTimeout(() => {
        createApp(App).mount('#app');
    });
});
