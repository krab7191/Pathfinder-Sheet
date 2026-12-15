import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

// The Rust API. In development Vite proxies these paths to it, so the browser
// sees a single origin and the session cookie and CSRF Origin check behave as
// in production (where the Rust server serves the built app itself).
const apiOrigin = process.env.API_ORIGIN ?? 'http://127.0.0.1:8000';
const proxiedPaths = ['/api', '/login', '/logout', '/healthz'];

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Single-page app: every unknown path serves index.html and the client router takes over.
			adapter: adapter({ fallback: 'index.html', strict: true })
		})
	],
	server: {
		host: process.env.WEB_HOST ?? '127.0.0.1',
		port: Number(process.env.WEB_PORT ?? 5173),
		// Fail loudly if the port is taken instead of silently moving to another one.
		strictPort: true,
		proxy: Object.fromEntries(
			proxiedPaths.map((path) => [path, { target: apiOrigin, changeOrigin: false }])
		)
	},
	test: {
		expect: { requireAssertions: true },
		coverage: {
			provider: 'v8',
			// Unit-coverage gate: everything under src/lib. Route files are thin
			// wiring covered by the Playwright e2e suite (docs/DECISIONS.md D17).
			include: ['src/lib/**/*.{ts,svelte}'],
			exclude: ['src/lib/**/*.{test,spec}.ts', 'src/lib/index.ts'],
			thresholds: { lines: 100, functions: 100, branches: 100, statements: 100 },
			reporter: ['text', 'html', 'lcov'],
			reportsDirectory: 'coverage'
		},
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'client',
					browser: {
						enabled: true,
						provider: playwright(),
						instances: [{ browser: 'chromium', headless: true }]
					},
					// Any free port for the browser test server, so parallel runs
					// (mutation testing, two terminals) never collide on a fixed one.
					api: { port: 0 },
					include: ['src/**/*.svelte.{test,spec}.{js,ts}'],
					exclude: ['src/lib/server/**']
				}
			},
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
