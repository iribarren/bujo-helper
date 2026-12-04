import {defineConfig} from 'vitest/config';

// Unit tests run in jsdom so DOM helpers (applyDom) can be tested.
export default defineConfig({
    test: {
        environment: 'jsdom',
        include: ['src/**/*.test.ts'],
        // main.test.ts loads the whole app in beforeAll, which can take more
        // than the default 10 s on GitHub's Windows runners.
        hookTimeout: 60_000,
    },
});
