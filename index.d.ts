import type {BrowserContextOptions, Locator, Page} from '@playwright/test';

export interface Geometry {
  width: number;
  height: number;
  zoom: number;
  deviceScaleFactor: number;
  touch?: boolean;
}

export interface Interaction {
  selector: string;
  action: 'click' | 'fill' | 'select' | 'upload' | 'adjust' | 'custom';
  value?: string;
  run?: (page: Page, control: Locator, repetition: number) => Promise<void>;
  /** Selectors of the elements that this control is meant to move or resize. */
  expectedChanges?: string[];
}

export interface UiChecksOptions {
  baseURL: string;
  routes: string[];
  matrix?: readonly Geometry[];
  ux?: boolean;
  executablePath?: string;
  outputDir?: string;
  timeoutMs?: number;
  contextOptions?: BrowserContextOptions;
  setup?: (page: Page, route: string) => Promise<void>;
  interactions?: Record<string, Interaction[]>;
  /** Selectors of the elements that change by themselves, such as a progress message, and what named controls may move. */
  expectedChanges?: (string | {controls: string; changes: string[]})[];
  load?: false | {settleMs?: number; shiftThreshold?: number; loadTimeoutMs?: number; scrollStepMs?: number};
  keyboard?: false | {maximumActivations?: number};
  tolerance?: number;
  errorDistance?: number;
  errorSelector?: string;
  componentSelector?: string;
  minimumIconGap?: number;
  maximumColumnWaste?: number;
  minimumWasteWidth?: number;
  tableInset?: number;
  repetitions?: number;
  observationMs?: number;
  touchTargetMinimum?: number;
  uxTargetMinimum?: number;
  pairGapSpaces?: number;
}

export const defaultMatrix: readonly Geometry[];
export function defineUiChecks(options: UiChecksOptions): void;
export function builtRoutes(directory: string): string[];
