import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildIssueBody } from '../scripts/audit-report.mjs';
import {
  READY_LABEL,
  REPORT_BOT,
  decideTrackerAction,
  parseReportedAdvisories,
  selectBaselineText,
} from '../scripts/audit-tracker.mjs';

function advisory(githubAdvisoryId, moduleName) {
  return {
    id: 1000,
    github_advisory_id: githubAdvisoryId,
    module_name: moduleName,
    vulnerable_versions: '<1.0.0',
    patched_versions: '>=1.0.0',
    severity: 'high',
    title: `An advisory in ${moduleName}`,
    url: `https://github.com/advisories/${githubAdvisoryId}`,
    findings: [{ version: '0.9.0', paths: ['.>astro>pkg'] }],
  };
}

function report(advisories) {
  const entries = {};
  for (const entry of advisories) {
    entries[entry.github_advisory_id] = entry;
  }
  return JSON.stringify({
    advisories: entries,
    metadata: { vulnerabilities: { info: 0, low: 0, moderate: 0, high: advisories.length, critical: 0 } },
  });
}

const ADVISORY_A = advisory('GHSA-aaaa-1111-2222', 'alpha');
const ADVISORY_B = advisory('GHSA-bbbb-3333-4444', 'beta');
const ADVISORY_C = advisory('GHSA-cccc-5555-6666', 'gamma');

const REPORT_A = report([ADVISORY_A]);
const REPORT_B = report([ADVISORY_B]);
const REPORT_C = report([ADVISORY_C]);

const BODY_A = buildIssueBody(REPORT_A);
const BODY_B = buildIssueBody(REPORT_B);
const BODY_C = buildIssueBody(REPORT_C);

function tracker({ body = BODY_A, comments = [], number = 686 } = {}) {
  return { exists: true, number, body, comments };
}

function botComment(body, createdAt = '2026-12-01T00:00:00Z') {
  return { author: REPORT_BOT, createdAt, body };
}

test('a finding without a tracker opens one with the ready label', () => {
  const result = decideTrackerAction({ audit: 'failed', report: REPORT_A, tracker: null });

  assert.equal(result.action, 'open');
  assert.deepEqual(result.labels, [READY_LABEL]);
  assert.match(result.body, /GHSA-aaaa-1111-2222/);
  assert.match(result.body, /<!-- audit-report: GHSA-aaaa-1111-2222 -->/);
});

test('a tracker that already names the advisories is left alone', () => {
  const result = decideTrackerAction({
    audit: 'failed',
    report: REPORT_A,
    tracker: tracker(),
  });

  assert.equal(result.action, 'none');
});

test('a changed set of advisories gets one comment', () => {
  const result = decideTrackerAction({
    audit: 'failed',
    report: REPORT_B,
    tracker: tracker(),
  });

  assert.equal(result.action, 'comment');
  assert.equal(result.issueNumber, 686);
  assert.match(result.body, /GHSA-bbbb-3333-4444/);
});

test('a green audit closes the tracker', () => {
  const result = decideTrackerAction({
    audit: 'passed',
    report: report([]),
    tracker: tracker(),
  });

  assert.equal(result.action, 'close');
  assert.equal(result.issueNumber, 686);
  assert.equal(result.labels, null);
});

test('a green audit without a tracker changes nothing', () => {
  const result = decideTrackerAction({ audit: 'passed', report: report([]), tracker: null });

  assert.equal(result.action, 'none');
  assert.equal(result.body, null);
  assert.equal(result.labels, null);
});

test('the last report of the bot is the baseline, not the body', () => {
  const state = tracker({
    body: BODY_A,
    comments: [botComment(BODY_B, '2026-12-02T00:00:00Z')],
  });

  const same = decideTrackerAction({ audit: 'failed', report: REPORT_B, tracker: state });
  assert.equal(same.action, 'none');

  const changed = decideTrackerAction({ audit: 'failed', report: REPORT_A, tracker: state });
  assert.equal(changed.action, 'comment');
});

test('a newer human comment is not the baseline', () => {
  const state = tracker({
    body: BODY_A,
    comments: [
      botComment(BODY_B, '2026-12-02T00:00:00Z'),
      { author: 'a-human', createdAt: '2026-12-03T00:00:00Z', body: buildIssueBody(REPORT_C) },
    ],
  });

  const same = decideTrackerAction({ audit: 'failed', report: REPORT_B, tracker: state });
  assert.equal(same.action, 'none');

  const changed = decideTrackerAction({ audit: 'failed', report: REPORT_C, tracker: state });
  assert.equal(changed.action, 'comment');
});

test('a comment never touches the labels of a tracker a session has claimed', () => {
  const state = tracker({
    body: BODY_A,
    comments: [botComment(BODY_B, '2026-12-02T00:00:00Z')],
  });

  const result = decideTrackerAction({ audit: 'failed', report: REPORT_C, tracker: state });

  assert.equal(result.action, 'comment');
  assert.equal(result.labels, null);
  assert.equal(state.body, BODY_A);
});

test('an audit that names no advisory changes no issue', () => {
  for (const report of ['not json at all', JSON.stringify({ advisories: {}, metadata: {} })]) {
    for (const state of [null, tracker()]) {
      const result = decideTrackerAction({ audit: 'failed', report, tracker: state });

      assert.equal(result.action, 'fail');
      assert.equal(result.body, null);
      assert.equal(result.labels, null);
      assert.equal(result.issueNumber, null);
    }
  }
});

test('the reported advisories are read from the marker', () => {
  assert.deepEqual(parseReportedAdvisories(BODY_A), ['GHSA-aaaa-1111-2222']);
  assert.deepEqual(parseReportedAdvisories(BODY_B), ['GHSA-bbbb-3333-4444']);
  assert.deepEqual(parseReportedAdvisories(buildIssueBody(report([]))), []);
});

test('a report written before the marker still yields its advisories', () => {
  const legacy = 'The audit found one advisory.\n\n### [GHSA-legacy-0000-0000](https://example.test)\n';

  assert.deepEqual(parseReportedAdvisories(legacy), ['GHSA-legacy-0000-0000']);
});

test('the baseline is the issue body when the bot never commented', () => {
  const state = tracker({ body: BODY_A, comments: [{ author: 'a-human', body: BODY_C }] });

  assert.equal(selectBaselineText(state), BODY_A);
});
