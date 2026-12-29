#!/usr/bin/env node
// Decides what the daily dependency audit does to its tracking issue.
//
// The scheduled `Dependency audit` workflow (.github/workflows/docs-audit.yml)
// audits the default branch every day. A high-severity advisory has to end up
// where an agent can pick it up, so the tracker is opened with the `ready`
// label. The workflow comments on the tracker only when the set of advisories
// changed — a report that repeats the set of the last report changes nothing —
// and closes the tracker once the audit is green again.
//
// The decision lives here rather than in the workflow YAML so it is
// unit-testable and so the workflow cannot drift from the rule it applies.
//
// The baseline of the comparison is the last *reported* set: the newest
// comment of the audit bot that carries a report, or the issue body when
// there is no such comment. The body is never rewritten, so a session that
// claimed the tracker and refined that body keeps its text.
//
// An audit that fails without naming a high-severity advisory — a registry or
// network error, for example — changes no issue at all and fails the run.
//
// Contract: prints exactly one JSON object on stdout, the operation to
// perform. Diagnostics go to stderr and the exit code is always 0, so a
// failure of the detection never hides the operation.
//
// Usage:
//   node scripts/audit-tracker.mjs --report <audit.json> --tracker <state.json> --audit failed|passed

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildIssueBody, parseAuditJson } from './audit-report.mjs';

export const TRACKER_TITLE = 'Dependency audit: high-severity advisories';

// The label that makes the tracker claimable by a delivery session.
export const READY_LABEL = 'ready';

// The login the workflow posts its comments as, in the REST API form.
export const REPORT_BOT = 'github-actions[bot]';

const MARKER_PATTERN = /<!--\s*audit-report:\s*([^>]*?)\s*-->/;
const ADVISORY_ID_PATTERN = /GHSA-[0-9a-z-]+/g;

const CLOSE_BODY = [
  'The scheduled dependency audit is green again: `pnpm audit --audit-level=high` reports no high-severity advisory.',
  '',
  'The workflow closes this issue automatically.',
].join('\n');

function sortedUnique(ids) {
  return [...new Set(ids)].sort();
}

function sameSet(left, right) {
  if (left.length !== right.length) {
    return false;
  }
  return left.every((value, index) => value === right[index]);
}

// The advisory ids a report names. The marker of a report is authoritative; a
// body written before the marker existed falls back to the ids in the text, so
// a tracker that is already open still yields a usable baseline.
export function parseReportedAdvisories(text) {
  const source = String(text ?? '');
  const marker = MARKER_PATTERN.exec(source);
  if (marker) {
    return sortedUnique(
      marker[1]
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean),
    );
  }
  return sortedUnique(source.match(ADVISORY_ID_PATTERN) ?? []);
}

// Whether a text carries a report at all.
export function carriesReport(text) {
  const source = String(text ?? '');
  if (MARKER_PATTERN.test(source)) {
    return true;
  }
  return (source.match(ADVISORY_ID_PATTERN) ?? []).length > 0;
}

// The text of the last report: the newest comment of the audit bot that
// carries a report, or the issue body when there is no such comment. GitHub
// returns the comments oldest first.
export function selectBaselineText(tracker) {
  const comments = Array.isArray(tracker?.comments) ? tracker.comments : [];
  for (let index = comments.length - 1; index >= 0; index -= 1) {
    const comment = comments[index];
    if (!comment || comment.author !== REPORT_BOT) {
      continue;
    }
    if (!carriesReport(comment.body)) {
      continue;
    }
    return String(comment.body ?? '');
  }
  return String(tracker?.body ?? '');
}

function operation(action, { issueNumber = null, body = null, labels = null, reason = '' } = {}) {
  return { action, issueNumber, body, labels, reason };
}

// Decides the operation on the tracking issue.
//
// `audit` is `failed` or `passed`, `report` is the raw output of
// `pnpm audit --audit-level=high --json`, and `tracker` is the state of the
// open tracker: `{ exists, number, body, comments }`.
export function decideTrackerAction({ audit, report = '', tracker = null } = {}) {
  const exists = Boolean(tracker?.exists);

  if (audit === 'passed') {
    if (!exists) {
      return operation('none', {
        reason: 'the audit is green and no tracker is open',
      });
    }
    return operation('close', {
      issueNumber: tracker.number,
      body: CLOSE_BODY,
      reason: 'the audit is green again',
    });
  }

  const { parsed, advisories } = parseAuditJson(report);
  if (!parsed || advisories.length === 0) {
    return operation('fail', {
      reason: 'the audit failed without naming a high-severity advisory',
    });
  }

  const ids = sortedUnique(advisories.map((advisory) => advisory.id));

  if (!exists) {
    return operation('open', {
      body: buildIssueBody(report),
      labels: [READY_LABEL],
      reason: `the audit found ${advisories.length} high-severity advisories`,
    });
  }

  const baseline = parseReportedAdvisories(selectBaselineText(tracker));
  if (sameSet(baseline, ids)) {
    return operation('none', {
      reason: 'the tracker already names these advisories',
    });
  }

  return operation('comment', {
    issueNumber: tracker.number,
    body: buildIssueBody(report),
    reason: 'the set of advisories changed',
  });
}

function parseArgs(argv) {
  const args = { report: '', tracker: '', audit: '' };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const separator = arg.indexOf('=');
    const flag = separator === -1 ? arg : arg.slice(0, separator);
    const key = flag === '--report' ? 'report' : flag === '--tracker' ? 'tracker' : flag === '--audit' ? 'audit' : null;
    if (!key) {
      continue;
    }
    if (separator === -1) {
      index += 1;
      args[key] = argv[index] ?? '';
    } else {
      args[key] = arg.slice(separator + 1);
    }
  }
  return args;
}

function readFile(file) {
  try {
    return fs.readFileSync(path.resolve(file), 'utf8');
  } catch (error) {
    process.stderr.write(`audit-tracker: cannot read ${file}: ${error.message}\n`);
    return null;
  }
}

function main(argv) {
  const { report: reportPath, tracker: trackerPath, audit } = parseArgs(argv);

  let tracker = null;
  if (trackerPath) {
    const raw = readFile(trackerPath);
    if (raw === null) {
      const failed = operation('fail', {
        reason: 'the state of the tracking issue could not be read',
      });
      process.stdout.write(`${JSON.stringify(failed)}\n`);
      return;
    }
    try {
      tracker = JSON.parse(raw);
    } catch (error) {
      process.stderr.write(`audit-tracker: cannot parse ${trackerPath}: ${error.message}\n`);
      const failed = operation('fail', {
        reason: 'the state of the tracking issue could not be parsed',
      });
      process.stdout.write(`${JSON.stringify(failed)}\n`);
      return;
    }
  }

  const report = reportPath ? (readFile(reportPath) ?? '') : '';
  const result = decideTrackerAction({
    audit: audit === 'passed' ? 'passed' : 'failed',
    report,
    tracker,
  });
  process.stdout.write(`${JSON.stringify(result)}\n`);
}

const invokedDirectly =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main(process.argv.slice(2));
}
