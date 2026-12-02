// End-to-end gate runs against real git repositories built in a temp folder,
// the way CI uses it: a merge commit whose first parent is base, a name-status
// listing written to a file, and the gate CLI reading the repository as data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, symlinkSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import { sample, tinyCity, spec } from '../../../test/schedule-fixtures.mjs';

const GATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'gate.mjs');
const SCHEDULE = join(dirname(fileURLToPath(import.meta.url)), '..', 'schedule.mjs');
const FINAL = join(dirname(fileURLToPath(import.meta.url)), '..', 'final.mjs');

const hasGit = process.env.RESCUE_ROUTES_NO_GIT !== '1' && spawnSync('git', ['--version']).status === 0;

const project = {
  slug: 'test-project',
  check_name: 'desk-check',
  slots: [{ pattern: '^schedules/(?<item>f[0-9]{3})\\.json$', item_id: '{item}', max_bytes: 65536 }],
  protected: ['tools/**', '.github/**', 'desk/**', 'package.json'],
};

const BASE_SCHEDULE = sample('f001');
BASE_SCHEDULE.routes[0].stops = BASE_SCHEDULE.routes[0].stops.filter(s => s.order === 'o001');
BASE_SCHEDULE.notes = 'Start with o001 on volunteer v01.';
const P002_ITEM = { item_id: 'f002', slot_path: 'schedules/f002.json', spec };

function makeRepo(prChange, proj = project, baseSchedule = BASE_SCHEDULE) {
  const root = mkdtempSync(join(tmpdir(), 'desk-gate-'));
  const repo = join(root, 'repo');
  mkdirSync(repo);
  const env = {
    ...process.env,
    HOME: root,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 't',
    GIT_AUTHOR_EMAIL: 't@example.invalid',
    GIT_COMMITTER_NAME: 't',
    GIT_COMMITTER_EMAIL: 't@example.invalid',
  };
  const git = (...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
  git('init', '-q', '-b', 'main', '--template=');
  mkdirSync(join(repo, 'schedules'));
  writeFileSync(join(repo, 'schedules', 'f001.json'), JSON.stringify(baseSchedule));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'pr');
  prChange(repo, git);
  git('add', '-A');
  git('commit', '-q', '-m', 'pr');
  git('checkout', '-q', '--detach', 'main');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'pr');
  const scratch = join(root, 'scratch');
  mkdirSync(scratch);
  writeFileSync(join(scratch, 'name-status.z'), execFileSync('git', ['diff', '--name-status', '-z', '--no-renames', 'HEAD^1', 'HEAD'], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] }));
  writeFileSync(join(root, 'project.json'), JSON.stringify(proj));
  return { root, repo, scratch };
}

function runGate({ root, repo, scratch }, title, facts = {}) {
  const r = spawnSync(process.execPath, [GATE, '--repo', join(repo, '.git'), '--name-status', join(scratch, 'name-status.z'), '--project', join(root, 'project.json'), '--out', scratch], {
    env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR ?? tmpdir(), HOME: root, ...(title === undefined ? {} : { PR_TITLE: title }), ...facts },
    encoding: 'utf8',
  });
  return r;
}

// The two steps after the gate, as the workflow runs them: the schedule step only
// when the gate passed, the verdict step always.
function runRest({ root, scratch }, gateStatus, { existing, specs, city = tinyCity() } = {}) {
  const opts = { env: { PATH: process.env.PATH }, encoding: 'utf8' };
  const baseSchedules = join(root, 'base-schedules');
  const baseSpecs = join(root, 'desk','items');
  mkdirSync(baseSchedules, { recursive: true });
  mkdirSync(baseSpecs, { recursive: true });
  mkdirSync(join(root, 'instances'), { recursive: true });
  writeFileSync(join(root, 'desk/legacy.json'), '[]');
  writeFileSync(join(root, 'instances/tiny.json'), JSON.stringify(city));
  for (const [name, text] of Object.entries(existing ?? { 'f001.json': JSON.stringify(BASE_SCHEDULE) })) {
    writeFileSync(join(baseSchedules, name), text);
  }
  for (const [name, text] of Object.entries(specs ?? {
    'f001.json': JSON.stringify({ item_id: 'f001', slot_path: 'schedules/f001.json', spec }),
    'f002.json': JSON.stringify(P002_ITEM),
    'f004.json': JSON.stringify({ item_id: 'f004', slot_path: 'schedules/f004.json', spec }),
  })) {
    writeFileSync(join(baseSpecs, name), text);
  }
  const schedule =
    gateStatus === 0
      ? spawnSync(process.execPath, [SCHEDULE, '--gate', join(scratch, 'gate.json'), '--existing', baseSchedules, '--specs', baseSpecs, '--out', scratch], opts)
      : null;
  const final = spawnSync(process.execPath, [FINAL, '--out', scratch, '--stage', 'schedule'], opts);
  return { schedule, final };
}

test('real git: a single added schedule passes gate and is extracted as data', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f002.json'), '{"id":"f002"}'));
  try {
    const r = runGate(ctx, 'f002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: schedules\/f002\.json -> f002/m);
    assert.equal(readFileSync(join(ctx.scratch, 'submission.json'), 'utf8'), '{"id":"f002"}');
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.item_id, 'f002');
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a symlink in the slot is rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => symlinkSync('/etc/passwd', join(repo, 'schedules', 'f002.json')));
  try {
    const r = runGate(ctx, 'f002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*regular file/m);
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.equal(v.accepted, false);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: modifying an existing schedule is rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f001.json'), '{"id":"f001","x":1}'));
  try {
    const r = runGate(ctx, 'f001');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*must be added/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a file name with a command substitution is rejected and nothing runs', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', '$(touch PWNED).json'), '{}'));
  try {
    const r = runGate(ctx, 'f002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*path/m);
    assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
    assert.equal(existsSync(join(ctx.scratch, 'PWNED')), false);
    assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: two files are rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => {
    writeFileSync(join(repo, 'schedules', 'f002.json'), '{}');
    writeFileSync(join(repo, 'package.json'), '{}');
  });
  try {
    const r = runGate(ctx, 'f002');
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: .*exactly one file/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('gate CLI fails closed when the title is missing', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f002.json'), '{}'));
  try {
    const r = runGate(ctx, undefined);
    assert.notEqual(r.status, 0);
    assert.match(r.stdout, /^REJECTED: /m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

// Removals by the desk.
const DESK_BOT_ID = '363262555';
const withBot = { ...project, desk_bot_id: Number(DESK_BOT_ID) };
const deskEnv = () => ({ PR_AUTHOR_ID: DESK_BOT_ID, PR_HEAD_REPO: 'loopfunder/rescue-routes', PR_BASE_REPO: 'loopfunder/rescue-routes', PR_HEAD_REF: 'desk/remove-f001-0a1b2c3d' });
const removeP001 = (repo) => rmSync(join(repo, 'schedules', 'f001.json'));

test('real git: a removal by the desk is accepted end to end (gate, schedule step, verdict)', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo(removeP001, withBot);
  try {
    const r = runGate(ctx, 'remove f001', deskEnv());
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /^GATE OK: removal of schedules\/f001\.json -> f001$/m);
    const gate = JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8'));
    assert.equal(gate.kind, 'remove');
    assert.equal(gate.path, 'schedules/f001.json');
    assert.equal(gate.item_id, 'f001');
    assert.equal(gate.file, undefined, 'nothing is extracted for a removal');
    assert.equal(existsSync(join(ctx.scratch, 'submission.json')), false);
    const { schedule, final } = runRest(ctx, r.status);
    assert.equal(schedule.status, 0, schedule.stdout + schedule.stderr);
    assert.match(schedule.stdout, /^ACCEPTED: removal of schedules\/f001\.json by the desk$/m);
    const v = JSON.parse(readFileSync(join(ctx.scratch, 'verdict.json'), 'utf8'));
    assert.deepEqual([v.stage, v.accepted, v.kind], ['schedule', true, 'remove']);
    assert.equal(final.status, 0, final.stdout + final.stderr);
    assert.match(final.stdout, /^ACCEPTED: f001$/m);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a removal fails the check when any one condition fails', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const cases = [
    ['wrong author id', withBot, { PR_AUTHOR_ID: '1' }, /author/],
    ['missing desk_bot_id', project, {}, /desk_bot_id/],
    ['a fork as head', withBot, { PR_HEAD_REPO: 'mallory/rescue-routes' }, /head repository/],
    ['a branch not starting with desk/remove-', withBot, { PR_HEAD_REF: 'remove-f001' }, /branch/],
    ['facts missing from env', withBot, { PR_AUTHOR_ID: undefined, PR_HEAD_REPO: undefined, PR_BASE_REPO: undefined, PR_HEAD_REF: undefined }, /author/],
    ['a malformed author id', withBot, { PR_AUTHOR_ID: `${DESK_BOT_ID}\n::error::forged` }, /author/],
    ['a malformed branch', withBot, { PR_HEAD_REF: 'desk/remove-$(touch PWNED)' }, /branch/],
  ];
  for (const [name, proj, override, reason] of cases) {
    const ctx = makeRepo(removeP001, proj);
    try {
      const env = { ...deskEnv(), ...override };
      for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
      const r = runGate(ctx, 'f001', env);
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      assert.equal(r.stdout.trim().split('\n').filter((l) => l.startsWith('REJECTED')).length, 1, name);
      assert.ok(!/^::/m.test(r.stdout), `${name}: no workflow command can be started from the output`);
      assert.equal(existsSync(join(ctx.scratch, 'gate.json')), false, name);
      assert.equal(existsSync(join(ctx.root, 'PWNED')), false);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
      assert.match(final.stdout, /^REJECTED: /m);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: two deleted files, a deleted non-slot file, and a delete plus an add are rejected', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const cases = [
    ['two deleted files', (repo) => (writeFileSync(join(repo, 'schedules', 'f002.json'), '{}'), null), (repo) => (rmSync(join(repo, 'schedules', 'f001.json')), rmSync(join(repo, 'schedules', 'f002.json'))), /exactly one file/],
    ['a deleted file outside a slot', (repo) => writeFileSync(join(repo, 'NOTES.md'), 'x'), (repo) => rmSync(join(repo, 'NOTES.md')), /not a slot/],
    ['a delete plus an add', null, (repo) => (rmSync(join(repo, 'schedules', 'f001.json')), writeFileSync(join(repo, 'schedules', 'f002.json'), '{}')), /exactly one file/],
  ];
  for (const [name, extraBase, change, reason] of cases) {
    const ctx = makeRepo((repo, git) => {
      if (extraBase) {
        extraBase(repo);
        git('add', '-A');
        git('commit', '-q', '-m', 'more base');
        git('checkout', '-q', 'main');
        git('merge', '-q', '--ff-only', 'pr');
        git('checkout', '-q', 'pr');
      }
      change(repo);
    }, withBot);
    try {
      const r = runGate(ctx, 'f001', deskEnv());
      assert.notEqual(r.status, 0, name);
      assert.match(r.stdout, reason, name);
      const { final } = runRest(ctx, r.status);
      assert.notEqual(final.status, 0, name);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: an ordinary added schedule passes end to end (gate, schedule check, final)', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  // The outbound delivery ends where a second donation is ready for the return trip.
  const city = tinyCity();
  city.orders.push({
    id: 'o003', weight_kg: 5, pickup_loc: 2, dropoff_loc: 0, service_min: 1,
    pickup_window: [366, 375], dropoff_window: [370, 380], max_transit_min: 8,
  });
  const text = JSON.stringify({
    id: 'f004', instance: 'tiny', title: 'Return trip collection',
    notes: 'Delivery at the depot.',
    routes: [{
      volunteer: 'v01',
      stops: [
        { order: 'o002', action: 'pickup', arrive_min: 362 },
        { order: 'o002', action: 'dropoff', arrive_min: 365 },
        { order: 'o003', action: 'pickup', arrive_min: 366 },
        { order: 'o003', action: 'dropoff', arrive_min: 371 },
      ],
    }],
  });
  for (const facts of [{}, deskEnv(), { PR_AUTHOR_ID: 'junk', PR_HEAD_REPO: 'mallory/fork', PR_BASE_REPO: '', PR_HEAD_REF: 'main' }]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f004.json'), text), withBot);
    try {
      const r = runGate(ctx, 'f004', facts);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^GATE OK: schedules\/f004\.json -> f004/m);
      assert.equal(JSON.parse(readFileSync(join(ctx.scratch, 'gate.json'), 'utf8')).kind, 'add');
      const rest = runRest(ctx, r.status, { city });
      assert.equal(rest.schedule.status, 0, rest.schedule.stdout + rest.schedule.stderr);
      assert.match(rest.schedule.stdout, /^ACCEPTED: f004 \(instance=tiny, rescued=12kg, orders=2\/3, drive=8min\)$/m);
      assert.equal(rest.final.status, 0, rest.final.stdout + rest.final.stderr);
      assert.match(rest.final.stdout, /^ACCEPTED: f004$/m);
      // and the title rule still applies
      const bad = runGate(ctx, 'f003', facts);
      assert.notEqual(bad.status, 0);
      assert.match(bad.stdout, /title/);
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: the former positive fixture is a seed trim on the shared order', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f002.json'), JSON.stringify(sample('f002'))));
  try {
    const r = runGate(ctx, 'f002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { schedule, final } = runRest(ctx, r.status);
    const reason = 'REJECTED: too similar to schedules/f001.json: shared orders follow the same routes after trimming a creator seed';
    assert.equal(schedule.status, 1, schedule.stdout + schedule.stderr);
    assert.equal(schedule.stdout.trim(), reason);
    assert.equal(final.status, 1, final.stdout + final.stderr);
    assert.equal(final.stdout.trim(), reason);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('real git: a placeholder or a co-located exchange fails at schedule admission', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const peer = sample('f001');
  const alternate = sample('f004');
  for (const stop of alternate.routes[0].stops)
    stop.order = stop.order === 'o001' ? 'o002' : 'o001';
  for (const [notes, reason] of [['A', /notes need one complete route statement/],
    ['Pool order o001 with o002 on volunteer v01.', /0 of 3 driven legs differ/]]) {
    const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules/f004.json'), JSON.stringify({ ...alternate, notes })), project, peer);
    try {
      const gate = runGate(ctx, 'f004');
      assert.equal(gate.status, 0, gate.stdout);
      const { schedule, final } = runRest(ctx, gate.status, { existing: { 'f001.json': JSON.stringify(peer) } });
      for (const verdict of [schedule, final]) {
        assert.equal(verdict.status, 1, verdict.stdout);
        assert.match(verdict.stdout, reason);
      }
    } finally {
      rmSync(ctx.root, { recursive: true, force: true });
    }
  }
});

test('real git: a relabeled copy of a merged schedule passes the gate but fails the check', { skip: !hasGit && 'Git integration disabled or Git unavailable' }, () => {
  const original = sample('f001');
  const copy = sample('f002', 'v02');
  const ctx = makeRepo((repo) => writeFileSync(join(repo, 'schedules', 'f002.json'), JSON.stringify(copy)), project, original);
  try {
    const r = runGate(ctx, 'f002');
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const { schedule, final } = runRest(ctx, r.status, { existing: { 'f001.json': JSON.stringify(original) } });
    assert.notEqual(schedule.status, 0, schedule.stdout);
    const reason = 'REJECTED: too similar to schedules/f001.json: 0 of 5 route links differ; need 12 percent';
    assert.equal(schedule.stdout.trim(), reason);
    assert.notEqual(final.status, 0);
    assert.equal(final.stdout.trim(), reason);
  } finally {
    rmSync(ctx.root, { recursive: true, force: true });
  }
});

test('the schedule step refuses a gate.json of an unknown kind', () => {
  const root = mkdtempSync(join(dirname(SCHEDULE), '..', '..', 'scratch-schedule-'));
  try {
    for (const gate of [{ kind: 'weird', item_id: 'f001' }, { kind: 'remove', item_id: 'f001' }, { kind: 'remove', path: 'schedules/f001.json' }]) {
      writeFileSync(join(root, 'gate.json'), JSON.stringify(gate));
      const r = spawnSync(process.execPath, [SCHEDULE, '--gate', join(root, 'gate.json'), '--out', root], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
      assert.notEqual(r.status, 0, JSON.stringify(gate));
      assert.match(r.stdout, /^REJECTED: /m);
      assert.equal(JSON.parse(readFileSync(join(root, 'verdict.json'), 'utf8')).accepted, false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
