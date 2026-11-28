import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import electron from 'vite-plugin-electron/simple';
import path from 'node:path';

const handAliases = {
    '@hand/protocol': path.resolve(__dirname, 'hand/packages/protocol/src/index.ts'),
    '@hand/store': path.resolve(__dirname, 'hand/packages/store/src/index.ts'),
    '@hand/brand': path.resolve(__dirname, 'hand/packages/brand/src/index.ts'),
};

// `npm run dev:fresh` (see electron/Profile.ts): its own build output and dep
// cache, so it can run alongside a normal dev run without rebuilding (and so
// restarting) that one's Electron.
const fresh = process.env.AGENT_CONTROLLER_PROFILE === 'fresh';
const electronOut = fresh ? 'dist-electron-fresh' : 'dist-electron';

const electronExternal = [
    'electron',
    '@cursor/sdk',
    'node-pty',
    'express',
    'ws',
    'cors',
    'dotenv',
    'google-auth-library',
    'bonjour-service',
];

export default defineConfig({
    cacheDir: fresh ? 'node_modules/.vite-fresh' : 'node_modules/.vite',
    plugins: [
        vue(),
        electron({
            main: {
                entry: 'electron/Main.ts',
                // A fresh run starts its own build (a normal one starts the app's main).
                onstart: fresh
                    ? ({ startup }) => startup([`${electronOut}/Main.js`, '--no-sandbox'])
                    : undefined,
                vite: {
                    resolve: {
                        alias: handAliases,
                    },
                    build: {
                        outDir: electronOut,
                        rollupOptions: {
                            external: electronExternal,
                            output: {
                                inlineDynamicImports: true,
                            },
                        },
                    },
                    ssr: {
                        noExternal: [
                            '@hand/protocol',
                            '@hand/store',
                            '@hand/brand',
                        ],
                    },
                },
            },
            preload: {
                input: 'electron/Preload.ts',
                vite: {
                    build: {
                        outDir: electronOut,
                    },
                },
            },
        }),
    ],
    resolve: {
        alias: {
            '@': path.resolve(__dirname, 'src'),
            ...handAliases,
        },
    },
});
