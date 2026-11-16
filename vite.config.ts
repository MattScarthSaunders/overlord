import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import electron from 'vite-plugin-electron/simple';
import path from 'node:path';

export default defineConfig({
    plugins: [
        vue(),
        electron({
            main: {
                entry: 'electron/Main.ts',
                vite: {
                    build: {
                        outDir: 'dist-electron',
                        rollupOptions: {
                            external: ['electron', '@cursor/sdk'],
                        },
                    },
                },
            },
            preload: {
                input: 'electron/Preload.ts',
                vite: {
                    build: {
                        outDir: 'dist-electron',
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
});
