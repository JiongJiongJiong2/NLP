import type { ArtifactWorkspace } from '../workspace.js';
import { parseCommitteeObject } from '../../strategies/mediator/strategy.js';

export const bookingCase = 'Book a free one-hour slot, cancel it as its owner, then query and book the same room and slot as a second user. Expected: cancellation stays recorded and the slot is free.';
export const dashboardCase = 'Use a date range containing an active one-hour booking and a cancelled booking. Compare room counts, hours, cancellations and peak times with those records. Change the range and compare again.';

export interface QaFinding {
  status: 'issue' | 'source-reviewed' | 'unverified';
  observed: string;
  file?: string;
  sha256?: string;
  excerpt?: string;
}

// Use actual workspace bytes even if a previous stage failed before submission.
export function softwareEvidence(workspace: ArtifactWorkspace): string {
  const files = workspace.list();
  const entries = files.slice(0, 60).map(f => f.path.slice(0, 200));
  const sources = files.filter(f => /\.(?:html?|[cm]?js|ts|json|md|py)$/i.test(f.path));
  const highlights = /localStorage|sessionStorage|indexedDB|\.push\(|fetch\(|<script|\.listen\(|sqlite|cancel|available|function isBooked|bookings?\s*[:=]/i;
  const excerpts = [];
  let remaining = 9000;
  for (const f of sources) {
    if (!remaining) break;
    const content = workspace.read(f.path);
    const lines = content.split(/\r?\n/);
    const selected = lines.map((line, i) => ({ line, number: i + 1 }))
      .filter(({ line }) => content.length <= 3600 || highlights.test(line)).slice(0, 90);
    const text = selected.map(({ line, number }) => number + ' ' + line.trim().slice(0, 300)).join('\n')
      .slice(0, Math.min(remaining, 4200));
    if (text) { excerpts.push({ path: f.path, text }); remaining -= text.length; }
  }
  return JSON.stringify({ files: entries, totalFiles: files.length, excerpts });
}

export function readQaFinding(answer: string, workspace: ArtifactWorkspace): QaFinding {
  const check = parseCommitteeObject(answer).check;
  const unknown: QaFinding = { status: 'unverified', observed: 'QA supplied no verifiable source reference for the case.' };
  if (!check || typeof check !== 'object') return unknown;
  const row = check as Record<string, unknown>;
  if (typeof row.observed !== 'string' || !row.observed.trim()) return unknown;
  if (row.status === 'unverified') return { status: 'unverified', observed: row.observed };
  if (row.status !== 'issue' && row.status !== 'source-reviewed') return unknown;
  const file = workspace.list().find(f => f.path === row.file);
  if (!file || typeof row.excerpt !== 'string' || !row.excerpt.trim() || !workspace.read(file.path).includes(row.excerpt)) return unknown;
  return { status: row.status, observed: row.observed, file: file.path, sha256: file.sha256, excerpt: row.excerpt };
}
