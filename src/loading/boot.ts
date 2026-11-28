import { showLoadingScreen } from './LoadingScreen.js';

// Runs before the app's own code (see index.html), so the dance is up while
// the rest loads; the app takes it away with dismissLoadingScreen().
const host = document.getElementById('loading-screen');
if (host) {
    showLoadingScreen(host);
}
