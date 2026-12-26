import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import electron from 'vite-plugin-electron/simple';
import path from 'node:path';
import { devConfigEnv, readDevConfigFile } from './electron/DevConfig';



const electronExternal = [
    'electron',
    'node-pty',
    'ws',
    'bonjour-service',
];

export default defineConfig(({ command }) => {
    // `npm run dev` only: dev.json at the root (docs/dev-config.md). Electron
    // inherits this process's environment, so that's how it's handed on.
    const dev = command === 'serve' ? readDevConfigFile(__dirname) : {};
    process.env[devConfigEnv] = JSON.stringify(dev);
    // Fresh (see electron/Profile.ts): its own build output and dep cache, so
    // it can run alongside a normal dev run without rebuilding (and so
    // restarting) that one's Electron.
    const fresh = dev.fresh === true;
    // Separate: the same, but its data is kept (docs/dev-config.md).
    const separate = dev.separate === true;
    const apart = fresh || separate;
    if (apart) {
        process.env.OVERLORD_PROFILE = fresh ? 'fresh' : 'dev';
    } else {
        delete process.env.OVERLORD_PROFILE;
    }
    const electronOut = fresh ? 'dist-electron-fresh' : separate ? 'dist-electron-dev' : 'dist-electron';
    if (command === 'serve' && Object.keys(dev).length) {
        console.log(`[dev.json] ${JSON.stringify(dev)}`);
    }

    return {
        cacheDir: fresh ? 'node_modules/.vite-fresh' : separate ? 'node_modules/.vite-dev' : 'node_modules/.vite',
        plugins: [
            vue(),
            electron({
                main: {
                    entry: 'electron/Main.ts',
                    // A fresh run starts its own build (a normal one starts the app's main).
                    onstart: apart
                        ? ({ startup }) => startup([`${electronOut}/Main.js`, '--no-sandbox'])
                        : undefined,
                    vite: {
                        build: {
                            outDir: electronOut,
                            rollupOptions: {
                                external: electronExternal,
                                output: {
                                    inlineDynamicImports: true,
                                },
                            },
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
            },
        },
    };
});
