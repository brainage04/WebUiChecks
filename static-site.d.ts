import type {PlaywrightTestConfig} from '@playwright/test';
import type {UiChecksOptions} from './index.js';

declare const config: PlaywrightTestConfig;
export default config;

export function checkStaticSite(options?: Pick<UiChecksOptions, 'interactions' | 'expectedChanges' | 'setup'> & {directory?: string}): void;
