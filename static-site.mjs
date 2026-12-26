import {defineConfig} from '@playwright/test';
import {builtRoutes,defineUiChecks} from './index.mjs';

const port = 46123;
// The checks mostly wait for the page, so a two-core runner keeps four of them going.
const workers = 4;
const previewStartMs = 60_000;
const baseURL = `http://127.0.0.1:${port}`;
const executablePath = process.env.CHROMIUM_PATH;

/** The Playwright config of a static site: serves the built site with its own preview command. */
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.ui.ts',
  outputDir: 'test-results/playwright',
  fullyParallel: true,
  workers,
  reporter: 'list',
  use: {baseURL,launchOptions:{executablePath}},
  webServer: {
    command: `npm run preview -- --host 127.0.0.1 --port ${port}`,
    url: baseURL,
    timeout: previewStartMs,
  },
});

/** Registers every check, the app semantics included, on every page in the built site's directory. */
export function checkStaticSite({directory = 'dist',interactions,expectedChanges,setup} = {}) {
  defineUiChecks({
    baseURL,executablePath,interactions,expectedChanges,setup,
    routes: builtRoutes(directory),
    ux: true,
    outputDir: 'test-results/ui-checks',
  });
}
