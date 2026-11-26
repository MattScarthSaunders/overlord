import { createApp } from 'vue';
import App from './App.vue';
import './styles.css';
import { installCursors } from './cursor/cursors.js';

installCursors();

createApp(App).mount('#app');
