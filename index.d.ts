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

export interface Finding {
  check: string;
  selector: string;
  message: string;
  text?: string;
  /** The control that was pressed, for what changed while the page was watched. */
  interactionSelector?: string;
  elapsedMs?: number;
}

export interface Exclusion {
  reason: string;
  control?: number;
  selector?: string;
}

export interface UxMeasurements {
  findings: Finding[];
  excluded: Exclusion[];
  width: number;
  height: number;
  roles: Record<string, unknown>;
  categories: Record<string, unknown>;
  legends: Record<string, unknown>;
  geometry: Record<string, unknown>;
}

export interface RouteResult {
  findings: Finding[];
  resets: {control: string | number; repetition: number; reason: string}[];
  excluded: Exclusion[];
  /** How many controls were pressed. */
  controls: number;
  ux?: Omit<UxMeasurements, 'findings' | 'excluded'>;
}

export type RouteOptions = Pick<UiChecksOptions, 'baseURL' | 'ux' | 'expectedChanges' | 'tolerance' | 'errorDistance' | 'errorSelector'
  | 'componentSelector' | 'minimumIconGap' | 'maximumColumnWaste' | 'minimumWasteWidth' | 'tableInset' | 'repetitions' | 'observationMs'
  | 'touchTargetMinimum' | 'uxTargetMinimum' | 'pairGapSpaces' | 'setup'> & {
  route: string;
  /** Every route with a test of its own. A link that leads to one is not inspected again. */
  routes?: string[];
  interactions?: Interaction[];
  touch?: boolean;
  onDiscovered?: (controls: number, loadMs: number) => void | Promise<void>;
};

export interface Network {
  readonly name: string;
  readonly latencyMs: number;
  readonly downloadBytesPerSecond: number;
  readonly uploadBytesPerSecond: number;
}

export interface SettingsOptions {
  /** Selectors of operational controls that are no settings. */
  allow?: string[];
  /** Regular expressions for the labels of such controls. */
  allowLabels?: string[];
  additionalTerms?: string[];
}

export interface SettingsFinding {
  selector: string;
  tag: string;
  type: string;
  role?: string | null;
  label: string;
  testId?: string;
  reason: string;
}

export interface Side {
  pixels: Uint8Array;
  measurements: unknown;
}

export const defaultMatrix: readonly Geometry[];
export const network3G: Network;
export const keyboardDefaults: Readonly<Record<'ringPadding' | 'focusSettleMs' | 'activationMs' | 'extraTabs' | 'maximumActivations' | 'scrollSettleMs' | 'scrollSettleChecks', number>>;
export const timeoutPolicy: Readonly<Record<'baseMs' | 'actionMs' | 'perControlOverheadMs' | 'maximumMs' | 'loadMs' | 'keyboardMs' | 'screenshotMs', number>>;
export function defineUiChecks(options: UiChecksOptions): void;
export function builtRoutes(directory: string): string[];
export function auditRoute(page: Page, options: RouteOptions): Promise<RouteResult>;
export function auditUx(page: Page, options?: Pick<UiChecksOptions, 'tolerance' | 'componentSelector' | 'uxTargetMinimum' | 'pairGapSpaces'>
  & {touch?: boolean; reference?: RouteResult['ux']}): Promise<UxMeasurements>;
export function auditPointer(page: Page, selector: string, options?: {touch?: boolean; settleMs?: number; tolerance?: number}):
  Promise<{findings: Finding[]; samples: {state: string; x: number; y: number; width: number; height: number; appearance: string[]}[]}>;
export function profileGeometries(matrix: readonly Geometry[]): Geometry[];
export function sessionWindowShift<Entry extends {value: number; startTime: number}>(entries: readonly Entry[]): {value: number; entries: Entry[]};
export function pairSheet<Pair extends {before: Side; after: Side}>(candidates: readonly Pair[]): {pairs: Pair[]; dropped: number};
export function findSettingsControls(page: Page, options?: SettingsOptions): Promise<SettingsFinding[]>;
export function expectNoSettingsControls(page: Page, options: SettingsOptions & {ready: Locator | ((page: Page) => Promise<void>)}): Promise<void>;
