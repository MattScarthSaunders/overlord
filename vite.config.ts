import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import electron from 'vite-plugin-electron/simple';
import path from 'node:path';

const handAliases = {
    '@hand/protocol': path.resolve(__dirname, 'hand/packages/protocol/src/index.ts'),
    '@hand/store': path.resolve(__dirname, 'hand/packages/store/src/index.ts'),
    '@hand/brand': path.resolve(__dirname, 'hand/packages/brand/src/index.ts'),
};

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
    plugins: [
        vue(),
        electron({
            main: {
                entry: 'electron/Main.ts',
                vite: {
                    resolve: {
                        alias: handAliases,
                    },
                    build: {
                        outDir: 'dist-electron',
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
                        outDir: 'dist-electron',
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
