import { defineConfig, devices } from '@playwright/test';
import { E2E_PASSWORD_HASH, E2E_USER } from './e2e/credentials';

// Run through `make e2e`: it creates a fresh database and builds the app first.
// Playwright starts the real Rust server (serving the built SPA, exactly like
// production) and stops it when the run ends, so nothing is left running.
const port = Number(process.env.E2E_PORT ?? 8010);
const baseURL = `http://127.0.0.1:${port}`;
const ci = !!process.env.CI;
const binary = `../target/debug/charsheet-server${process.platform === 'win32' ? '.exe' : ''}`;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: ci,
	retries: ci ? 2 : 0,
	reporter: ci
		? [['github'], ['html', { open: 'never' }]]
		: [['list'], ['html', { open: 'never' }]],
	use: {
		baseURL,
		trace: 'retain-on-failure',
		screenshot: 'only-on-failure'
	},
	projects: [
		{ name: 'desktop', use: { ...devices['Desktop Chrome'] } },
		{ name: 'mobile', use: { ...devices['Pixel 7'] } }
	],
	webServer: {
		command: binary,
		url: `${baseURL}/healthz`,
		reuseExistingServer: false,
		timeout: 60_000,
		stdout: 'ignore',
		stderr: 'pipe',
		gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
		env: {
			CHARSHEET_NO_DOTENV: '1',
			DATABASE_URL:
				process.env.E2E_DATABASE_URL ??
				'postgres://charsheet:charsheet@127.0.0.1:55433/charsheet_e2e',
			BIND: `127.0.0.1:${port}`,
			STATIC_DIR: 'build',
			COOKIE_SECURE: 'false',
			RUST_LOG: 'warn',
			CHARSHEET_BOOTSTRAP_USERNAME: E2E_USER,
			CHARSHEET_BOOTSTRAP_PASSWORD_HASH: E2E_PASSWORD_HASH
		}
	}
});
