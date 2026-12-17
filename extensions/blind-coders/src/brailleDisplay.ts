/**
  * Live braille display output — the transport layer.
  *
  * Researched first, and the honest shape of it is this: there is NO
  * VS Code extension API that drives a refreshable braille display, and
  * no public Windows API that lets an app push dot patterns to one
  * either. On Windows the display is owned by the screen reader —
  * Narrator, NVDA or JAWS — which drives it over USB HID (usage page
  * 0x41, one dot byte per cell, ISO/TR 11548-1) or a vendor driver.
  * Windows 11's newer builds make HID displays plug-and-play with
  * Narrator; older setups need the "Accessibility – Braille support"
  * component installed and the display added by manufacturer in
  * Narrator settings. On Linux the owner is BRLTTY, and an application
  * talks to it through BrlAPI: `brlapi_enterTtyMode()` then
  * `brlapi_writeDots()` with one dot byte per cell — the server does
  * no contraction, the client translates (liblouis or, here, the
  * formatter in brailleCells.ts).
  *
  * So this module does not pretend to own hardware. It defines the
  * `BrailleDisplay` interface every transport implements, a
  * `BrailleSession` that owns the panning window and the cell->source
  * routing map, and three transports:
  *
  * - `ScreenReaderBrailleDisplay` — the path that works on real
  *   Windows today: the extension hands braille cells to a sink (the
  *   live braille document in braille.ts) and the screen reader routes
  *   that text to the display. The display width is unknown to the
  *   extension, so `cellCount` is -1 and the user sets
  *   `blindCoders.brailleDisplayWidth` to match their hardware.
  * - `BrlApiBrailleDisplay` — Linux: encodes the window as dot bytes
  *   and hands them to an injected sink. The sink is the seam where a
  *   BrlAPI client (a small helper speaking libbrlapi) plugs in; this
  *   extension ships no native BrlAPI binding, so on a machine without
  *   one the transport reports unavailable instead of pretending.
  * - `HidBrailleDisplay` — the raw frame format for a USB HID display
  *   (usage page 0x41): one dot byte per cell, padded/truncated to the
  *   display's cell count. It only connects when a device object is
  *   injected — a VS Code extension has no HID access of its own, so
  *   without a native host it reports unavailable with the exact
  *   reason. `buildHidBrailleReport` is pure and unit-tested: the
  *   frame is right, the hardware handshake is what still needs a
  *   real Windows PC and a real display.
  *
  * Nothing here is tested against a live display — this VM has none —
  * and the tests say so: they cover the formatter, the session, the
  * frame bytes and the wiring, and the live-display test is marked
  * needs-real-Windows in docs/PLAN.md.
  */

import {
  cellsToDotBytes,
  translateToBraille,
  type BrailleGrade,
  type BrailleTranslation,
} from './brailleCells';

export type BrailleTransportKind = 'screen-reader' | 'brlapi' | 'hid';

/** The result of connecting to, or writing to, a display. */
export interface BrailleDisplayStatus {
  connected: boolean;
  transport: BrailleTransportKind | 'none';
  /** Human-readable: what happened, or what is missing. */
  detail: string;
}

/** A refreshable braille display, however it is reached. */
export interface BrailleDisplay {
  /** Display name shown to the user. */
  readonly name: string;
  /** Cells per row, or -1 when the extension cannot know the width. */
  readonly cellCount: number;
  readonly isConnected: boolean;
  connect(): Promise<BrailleDisplayStatus>;
  disconnect(): Promise<void>;
  /** Show `cells` with the cursor (if any) on cell `cursorCell`. */
  write(cells: string, cursorCell: number): Promise<BrailleDisplayStatus>;
}

/** Where a screen-reader display's cells go (the live document). */
export type BrailleSink = (
  cells: string,
  cursorCell: number,
) => void | Promise<void>;

/** Where a BrlAPI display's dot frames go (the BrlAPI client). */
export type DotsSink = (dots: Uint8Array) => void | Promise<void>;

/** A HID braille device, supplied by a native host. */
export interface HidBrailleDevice {
  readonly cellCount: number;
  writeReport(report: Uint8Array): void | Promise<void>;
}

/** Default display width when the hardware width is unknown. */
export const DEFAULT_BRAILLE_WIDTH = 40;
/** Smallest / largest width the setting accepts. */
export const MIN_BRAILLE_WIDTH = 10;
export const MAX_BRAILLE_WIDTH = 80;

/** Clamp a configured display width into the accepted range. */
export function clampBrailleWidth(width: number): number {
  if (!Number.isFinite(width)) {
    return DEFAULT_BRAILLE_WIDTH;
  }
  return Math.max(
    MIN_BRAILLE_WIDTH,
    Math.min(MAX_BRAILLE_WIDTH, Math.floor(width)),
  );
}

/**
  * Which transport the extension would use on this platform. Windows
  * and macOS go through the screen reader (Narrator/NVDA/JAWS, or
  * VoiceOver) — the OS owns the display there. Linux goes through
  * BrlAPI, the BRLTTY client API.
  */
export function selectBrailleTransport(
  platform: string,
): BrailleTransportKind {
  return platform === 'linux' ? 'brlapi' : 'screen-reader';
}

/** One sentence a user can act on, for the transport on this platform. */
export function describeBrailleTransport(platform: string): string {
  if (platform === 'linux') {
    return 'Linux: BRLTTY owns the display — this text also reaches it through your screen reader (Orca).';
  }
  if (platform === 'darwin') {
    return 'macOS: VoiceOver sends this to your braille display.';
  }
  return 'Windows: your screen reader (Narrator, NVDA or JAWS) sends this to your braille display.';
}

/**
  * A pan window over translated braille cells, plus the routing map
  * back to the source text. Pure — unit-testable without VS Code.
  * The source is kept as lines so a cell can be routed back to the
  * exact line and column it came from.
  */
export class BrailleSession {
  private translation: BrailleTranslation = {
    cells: '',
    map: [],
    grade: 'computer',
  };
  /** Joined source text (lines joined with one space). */
  private sourceText = '';
  /** Start offset of each source line inside `sourceText`. */
  private lineStarts: number[] = [];
  private _windowStart = 0;

  constructor(public cellCount: number = DEFAULT_BRAILLE_WIDTH) {
    this.cellCount = clampBrailleWidth(cellCount);
  }

  /** Load new source text. Lines are joined with one space for display. */
  setText(lines: string[], grade: BrailleGrade): void {
    this.sourceText = lines.join(' ');
    this.lineStarts = [];
    let offset = 0;
    for (const line of lines) {
      this.lineStarts.push(offset);
      offset += line.length + 1;
    }
    this.translation = translateToBraille(this.sourceText, grade);
    this._windowStart = 0;
  }

  get grade(): BrailleGrade {
    return this.translation.grade;
  }

  get totalCells(): number {
    return this.translation.cells.length;
  }

  get isEmpty(): boolean {
    return this.totalCells === 0;
  }

  get windowStart(): number {
    return this._windowStart;
  }

  /** Cells currently visible on the display. */
  windowCells(): string {
    return this.translation.cells.slice(
      this._windowStart,
      this._windowStart + this.cellCount,
    );
  }

  /** 1-based cell range of the visible window, for the status line. */
  windowRange(): { start: number; end: number } {
    if (this.totalCells === 0) {
      return { start: 0, end: 0 };
    }
    return {
      start: this.windowStart + 1,
      end: Math.min(this._windowStart + this.cellCount, this.totalCells),
    };
  }

  get atStart(): boolean {
    return this._windowStart === 0;
  }

  get atEnd(): boolean {
    return this._windowStart + this.cellCount >= this.totalCells;
  }

  /** Move the window one display-width forward. False at the end. */
  panForward(): boolean {
    if (this.atEnd) {
      return false;
    }
    this._windowStart = Math.min(
      this._windowStart + this.cellCount,
      Math.max(0, this.totalCells - this.cellCount),
    );
    return true;
  }

  /** Move the window one display-width back. False at the start. */
  panBack(): boolean {
    if (this.atStart) {
      return false;
    }
    this._windowStart = Math.max(0, this._windowStart - this.cellCount);
    return true;
  }

  /**
    * Route a cell (0-based, in the whole translation) back to the
    * source line and column it came from. Sign cells (capital, number,
    * shift prefix) route to the character they mark. Returns undefined
    * for an out-of-range cell or an empty session.
    */
  routeToCell(
    cellIndex: number,
  ): { line: number; character: number } | undefined {
    if (
      !Number.isInteger(cellIndex) ||
      cellIndex < 0 ||
      cellIndex >= this.translation.map.length
    ) {
      return undefined;
    }
    const sourceIndex = this.translation.map[cellIndex];
    if (sourceIndex < 0) {
      return undefined;
    }
    let line = 0;
    for (let i = 0; i < this.lineStarts.length; i++) {
      if (this.lineStarts[i] <= sourceIndex) {
        line = i;
      } else {
        break;
      }
    }
    return { line, character: sourceIndex - this.lineStarts[line] };
  }

  /** "cells 41–80 of 110 · computer braille" for the status line. */
  statusText(): string {
    const range = this.windowRange();
    return (
      `cells ${range.start}–${range.end} of ${this.totalCells} · ` +
      `${this.grade === 'grade1' ? 'grade 1 braille' : 'computer braille'}`
    );
  }
}

/**
  * The Windows path: cells go to a sink (the live braille document),
  * and the screen reader — Narrator, NVDA or JAWS — routes them to
  * the hardware. Connecting always succeeds: there is no hardware
  * handshake for the extension to fail, and failing here would only
  * hide the text from a display that is actually working.
  */
export class ScreenReaderBrailleDisplay implements BrailleDisplay {
  readonly name = 'Screen reader (Narrator / NVDA / JAWS)';
  readonly cellCount = -1;
  private connected = false;

  constructor(private readonly sink: BrailleSink) {}

  get isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<BrailleDisplayStatus> {
    this.connected = true;
    return {
      connected: true,
      transport: 'screen-reader',
      detail:
        'Showing braille cells as text. Your screen reader sends them to your display — no driver setup in the extension.',
    };
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async write(
    cells: string,
    cursorCell: number,
  ): Promise<BrailleDisplayStatus> {
    if (!this.connected) {
      return {
        connected: false,
        transport: 'screen-reader',
        detail: 'Braille display is not connected. Say "show braille" first.',
      };
    }
    try {
      await this.sink(cells, cursorCell);
    } catch {
      return {
        connected: false,
        transport: 'screen-reader',
        detail: 'Could not show the braille cells. Say "show braille" to try again.',
      };
    }
    return {
      connected: true,
      transport: 'screen-reader',
      detail: 'Cells shown.',
    };
  }
}

/**
  * The Linux path: cells are encoded as dot bytes and handed to an
  * injected sink — the seam where a BrlAPI client plugs in. The client
  * is expected to call `brlapi_enterTtyMode()` once, then
  * `brlapi_writeDots()` per frame. This extension ships no native
  * BrlAPI binding, so without a sink the transport is unavailable
  * rather than silently dropping frames.
  */
export class BrlApiBrailleDisplay implements BrailleDisplay {
  readonly name = 'BRLTTY (BrlAPI)';
  readonly cellCount: number;
  private connected = false;

  constructor(
    private readonly writeDots: DotsSink | undefined,
    cellCount: number = DEFAULT_BRAILLE_WIDTH,
    private readonly platform: string = process.platform,
  ) {
    this.cellCount = clampBrailleWidth(cellCount);
  }

  get isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<BrailleDisplayStatus> {
    if (this.platform !== 'linux') {
      return {
        connected: false,
        transport: 'brlapi',
        detail: 'BrlAPI is Linux-only — BRLTTY does not run on this platform.',
      };
    }
    if (!this.writeDots) {
      return {
        connected: false,
        transport: 'brlapi',
        detail:
          'No BrlAPI client is attached. Start BRLTTY and attach a client that calls brlapi_writeDots, then try again.',
      };
    }
    this.connected = true;
    return {
      connected: true,
      transport: 'brlapi',
      detail:
        'Connected to the BrlAPI sink. Frames go to BRLTTY with brlapi_writeDots.',
    };
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async write(
    cells: string,
    _cursorCell: number,
  ): Promise<BrailleDisplayStatus> {
    if (!this.connected || !this.writeDots) {
      return {
        connected: false,
        transport: 'brlapi',
        detail: 'BrlAPI display is not connected.',
      };
    }
    try {
      await this.writeDots(cellsToDotBytes(cells));
    } catch {
      this.connected = false;
      return {
        connected: false,
        transport: 'brlapi',
        detail: 'BrlAPI write failed. Check BRLTTY is running, then try again.',
      };
    }
    return {
      connected: true,
      transport: 'brlapi',
      detail: 'Dot frame sent to BRLTTY.',
    };
  }
}

/**
  * Build the HID output report for a braille display: one dot byte
  * per cell (ISO/TR 11548-1, the same byte as cellsToDotBytes), padded
  * with blank cells or truncated to the display's cell count. This is
  * the frame a USB HID braille display (usage page 0x41, "8-Dot
  * Braille Cell" usage) expects. Pure — the report bytes are testable
  * without hardware.
  */
export function buildHidBrailleReport(
  cells: string,
  cellCount: number,
): Uint8Array {
  const count = Number.isFinite(cellCount)
    ? Math.max(0, Math.floor(cellCount))
    : 0;
  const report = new Uint8Array(count);
  const dots = cellsToDotBytes(cells);
  report.set(dots.subarray(0, count));
  return report;
}

/**
  * The raw HID path: only connects when a native host supplies a
  * device. A VS Code extension cannot enumerate HID devices itself,
  * so without one this reports unavailable with the exact reason —
  * it never claims a display is connected when none is.
  */
export class HidBrailleDisplay implements BrailleDisplay {
  readonly name = 'HID braille display (USB, usage page 0x41)';
  readonly cellCount: number;
  private connected = false;

  constructor(private readonly device: HidBrailleDevice | undefined) {
    this.cellCount = device?.cellCount ?? -1;
  }

  get isConnected(): boolean {
    return this.connected;
  }

  async connect(): Promise<BrailleDisplayStatus> {
    if (!this.device) {
      return {
        connected: false,
        transport: 'hid',
        detail:
          'No HID braille display found. On Windows 11, connect an HID display (for example Orbit Reader 20 or Focus 40) by USB and let Narrator pick it up — the extension cannot see HID devices on its own.',
      };
    }
    this.connected = true;
    return {
      connected: true,
      transport: 'hid',
      detail: `HID braille display connected (${this.device.cellCount} cells).`,
    };
  }

  async disconnect(): Promise<void> {
    this.connected = false;
  }

  async write(
    cells: string,
    _cursorCell: number,
  ): Promise<BrailleDisplayStatus> {
    if (!this.connected || !this.device) {
      return {
        connected: false,
        transport: 'hid',
        detail: 'HID braille display is not connected.',
      };
    }
    try {
      await this.device.writeReport(
        buildHidBrailleReport(cells, this.device.cellCount),
      );
    } catch {
      this.connected = false;
      return {
        connected: false,
        transport: 'hid',
        detail: 'HID braille write failed. Check the display is connected, then try again.',
      };
    }
    return {
      connected: true,
      transport: 'hid',
      detail: 'HID report sent.',
    };
  }
}
