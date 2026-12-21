/**
 * Program sets: the programs of one job (e.g. every file in a zip) run in
 * order, each starting from the stock the earlier ones left. Uses the
 * in-browser engine; final stocks are cached per job setup.
 */
import type { JobSetup } from "./api";
import { runInBrowser } from "./engineRun";
import type { StockState } from "./sim/zmap";
import type { InterpretResponse, VerifyStatus } from "./types";

export interface SetRow {
  status: VerifyStatus;
  errors: number;
  warnings: number;
  rapidInStock: number;
  removed: number;
  time: number;
  tool: string;
}

export interface ProgramSetInfo {
  name: string;
  ids: number[];
  filenames: string[];
}

const TYPE_LABEL: Record<string, string> = { flat: "Flat", ball: "Ball", bull: "Bull", face: "Face", drill: "Drill", spot: "Spot", reamer: "Ream", tap: "Tap", counterbore: "C'bore" };

function rowOf(r: InterpretResponse): SetRow {
  const t = r.tools.find((x) => r.moves.some((m) => (m.kind === "feed" || m.kind === "arc") && String(m.tool ?? "none") === x.key)) ?? r.tools[0];
  const tool = t ? `${TYPE_LABEL[t.type] ?? t.type} Ø${t.diameter}${t.corner_radius && t.type === "bull" ? ` R${t.corner_radius}` : ""}` : "–";
  return {
    status: r.summary.status,
    errors: r.summary.errors,
    warnings: r.summary.warnings,
    rapidInStock: r.stock.rapid_in_stock_moves,
    removed: r.stock.removed_volume,
    time: r.summary.time_total,
    tool,
  };
}

const tick = () => new Promise((res) => setTimeout(res, 0));

const SET_KEY = "cami-program-set-v1";

/** Remembers the set (ids and order) so it survives a reload. */
export function saveSetInfo(info: ProgramSetInfo | null) {
  try {
    if (info) localStorage.setItem(SET_KEY, JSON.stringify(info));
    else localStorage.removeItem(SET_KEY);
  } catch {
    /* storage blocked */
  }
}

/** The saved set, keeping only programs that still exist. */
export function loadSetInfo(existing: { id: number }[]): ProgramSetInfo | null {
  try {
    const raw = localStorage.getItem(SET_KEY);
    if (!raw) return null;
    const info = JSON.parse(raw) as ProgramSetInfo;
    const have = new Set(existing.map((p) => p.id));
    const keep = info.ids.map((id, i) => [id, info.filenames[i]] as const).filter(([id]) => have.has(id));
    if (!keep.length) return null;
    return { name: info.name, ids: keep.map(([id]) => id), filenames: keep.map(([, f]) => f) };
  } catch {
    return null;
  }
}

export class SetRunner {
  private key = "";
  private finals = new Map<number, StockState>();
  readonly rows = new Map<number, SetRow>();

  constructor(public info: ProgramSetInfo) {}

  /** Forgets results of the program at `index` and every later one (their start stock changed). */
  private invalidateFrom(index: number) {
    for (const id of this.info.ids.slice(Math.max(0, index))) {
      this.finals.delete(id);
      this.rows.delete(id);
    }
  }

  /** Adds programs at the end of the set; they start from the stock the set has left. */
  append(programs: { id: number; filename: string }[]) {
    const add = programs.filter((p) => !this.info.ids.includes(p.id));
    this.info = { ...this.info, ids: [...this.info.ids, ...add.map((p) => p.id)], filenames: [...this.info.filenames, ...add.map((p) => p.filename)] };
  }

  /** Moves a program one place up (-1) or down (+1) in the run order. */
  move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (index < 0 || j < 0 || j >= this.info.ids.length) return;
    const ids = [...this.info.ids];
    const names = [...this.info.filenames];
    [ids[index], ids[j]] = [ids[j], ids[index]];
    [names[index], names[j]] = [names[j], names[index]];
    this.invalidateFrom(Math.min(index, j));
    this.info = { ...this.info, ids, filenames: names };
  }

  /** Takes a program out of the set (the program itself stays uploaded). */
  remove(index: number) {
    if (index < 0 || index >= this.info.ids.length) return;
    this.invalidateFrom(index);
    this.info = { ...this.info, ids: this.info.ids.filter((_, i) => i !== index), filenames: this.info.filenames.filter((_, i) => i !== index) };
  }

  indexOf(id: number) {
    return this.info.ids.indexOf(id);
  }

  /** Cached results belong to one job setup; a changed setup starts over. */
  private sync(job: JobSetup) {
    const key = JSON.stringify(job);
    if (key !== this.key) {
      this.key = key;
      this.finals.clear();
      this.rows.clear();
    }
  }

  record(index: number, r: InterpretResponse & { finalStock: StockState }) {
    const id = this.info.ids[index];
    this.finals.set(id, r.finalStock);
    this.rows.set(id, rowOf(r));
  }

  private async compute(index: number, job: JobSetup, getText: (id: number) => Promise<string>) {
    const id = this.info.ids[index];
    const start = index > 0 ? this.finals.get(this.info.ids[index - 1]) : undefined;
    const r = runInBrowser(await getText(id), job, { id, filename: this.info.filenames[index] }, start);
    this.record(index, r);
    return r;
  }

  /** Stock that program `index` starts from; runs any earlier program not yet simulated. */
  async startFor(index: number, job: JobSetup, getText: (id: number) => Promise<string>, progress: (i: number) => void): Promise<StockState | undefined> {
    this.sync(job);
    for (let i = 0; i < index; i++) {
      if (this.finals.has(this.info.ids[i])) continue;
      progress(i);
      await tick();
      await this.compute(i, job, getText);
    }
    return index > 0 ? this.finals.get(this.info.ids[index - 1]) : undefined;
  }

  /** Simulates every program of the set (skipping those already done). */
  async runAll(job: JobSetup, getText: (id: number) => Promise<string>, progress: (i: number) => void) {
    const n = this.info.ids.length;
    await this.startFor(n, job, getText, progress);
  }

  /** Full result for one program, starting from the earlier programs' stock. */
  async run(index: number, job: JobSetup, getText: (id: number) => Promise<string>, progress: (i: number) => void) {
    await this.startFor(index, job, getText, progress);
    await tick();
    return this.compute(index, job, getText);
  }
}
