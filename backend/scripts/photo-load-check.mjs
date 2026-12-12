import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { access, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as sleep } from 'node:timers/promises';

const API = 'http://127.0.0.1:8417';
const WEB = 'http://127.0.0.1:4417';
const PHOTO_COUNT = 12;
const ROUNDS = 8;
const REQUEST_MS = 2_500;
const CHAT = '/conversations/c-1/messages';
const state = process.env.PRIVATE_MEDIA_ROOT ?? '';
assert.equal(basename(state), 'private');
assert.match(
  relative(join(homedir(), '.local/state/toprepet'), dirname(state)),
  /^[0-9a-f]{16}-check\.[a-zA-Z0-9]{8}$/,
);
const image = Buffer.from(process.env.PHOTO_LOAD_SAMPLE ?? '', 'base64');
assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');

async function req(path, { status = 200, json, cookie, body } = {}) {
  assert.match(path, /^\/(?!\/)/);
  assert(!path.includes('\\'));
  const started = performance.now();
  const response = await fetch(API + path, {
    method: json === undefined && body === undefined ? 'GET' : 'POST',
    body: json === undefined ? body : JSON.stringify(json),
    headers: {
      Origin: WEB,
      ...(json === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  assert.equal(response.status, status, path);
  const data = await response.json();
  const ms = performance.now() - started;
  assert(
    ms < REQUEST_MS,
    `${path}: ${ms.toFixed(1)} ms exceeded ${REQUEST_MS} ms`,
  );
  return { data, ms, headers: response.headers };
}

async function login(email, role) {
  const { headers, data } = await req('/auth/login', {
    json: { email, password: 'demo' },
  });
  assert.equal(data.role, role);
  const cookie = headers
    .getSetCookie()
    .map((entry) => entry.split(';', 1)[0])
    .join('; ');
  assert(cookie, `missing session for ${role}`);
  const persistent = await req('/auth/me', { cookie });
  assert.equal(persistent.data.role, role);
  return cookie;
}

function statusPath({ thread, photo }) {
  assert.match(thread, /^at-[\w-]+$/);
  assert.match(photo, /^ap-[\w-]+$/);
  return `/assistant/threads/${thread}/photo/${photo}`;
}

async function eventually(limitMs, fn, description) {
  const end = performance.now() + limitMs;
  while (performance.now() < end) {
    const result = await fn();
    if (result) return result;
    await sleep(250);
  }
  throw new Error(description);
}

function marker(name) {
  return access(join(state, name)).then(
    () => true,
    () => false,
  );
}

await eventually(
  5_000,
  () => marker('photo-load-ready'),
  'isolated photo load worker is not running',
);
const [student, tutor] = await Promise.all([
  login('olga@mail.ru', 'student'),
  login('ekaterina@toprepet.ru', 'tutor'),
]);
const jobs = [];
const samples = { catalog: [], send: [], read: [] };
const release = join(state, 'photo-load-release');

async function upload() {
  const { data } = await req('/assistant/threads', {
    cookie: student,
    json: {},
    status: 201,
  });
  const thread = data.thread.id;
  assert.match(thread, /^at-[\w-]+$/);
  const body = new FormData();
  body.set(
    'file',
    new Blob([image], { type: 'image/png' }),
    'synthetic-equation.png',
  );
  const accepted = await req(`/assistant/threads/${thread}/photo`, {
    cookie: student,
    body,
    status: 202,
  });
  return { thread, photo: accepted.data.id };
}

async function jobStatus(job) {
  const { data } = await req(statusPath(job), { cookie: student });
  assert.equal(data.id, job.photo);
  assert(
    ['queued', 'running', 'done'].includes(data.status),
    `photo ${job.photo}: ${data.status}`,
  );
  return data;
}

function queue() {
  return Promise.all(jobs.map(jobStatus));
}

async function round(i) {
  const catalog = async () => {
    const { data, ms } = await req('/tutors');
    assert(
      data.items.some(({ id }) => id === 'ekaterina-morozova'),
      'seeded tutor missing from catalog',
    );
    samples.catalog.push(ms);
  };
  const chat = async () => {
    const [sender, recipient] = i % 2 ? [tutor, student] : [student, tutor];
    // No phone-like digit sequences in the message: contact filtering is part of the chat.
    const token = randomUUID().replace(/[^a-f]/g, 'a');
    const text = `Проверка очереди фото ${token}`;
    const sent = await req(CHAT, {
      cookie: sender,
      json: { text },
      status: 201,
    });
    assert.equal(sent.data.text, text);
    assert.equal(sent.data.authorId, i % 2 ? 'u-tutor' : 'u-student');
    samples.send.push(sent.ms);
    const received = await req(CHAT, { cookie: recipient });
    assert(
      received.data.some(
        (m) =>
          m.id === sent.data.id &&
          m.text === text &&
          m.authorId === sent.data.authorId &&
          m.conversationId === 'c-1',
      ),
      'recipient did not fetch the new message',
    );
    samples.read.push(received.ms);
  };
  await Promise.all([catalog(), chat()]);
}

try {
  jobs.push(await upload());
  await eventually(
    5_000,
    () => marker('photo-load-running'),
    'worker did not enter the first provider call',
  );
  for (let i = 1; i < PHOTO_COUNT; i++) jobs.push(await upload());
  assert.equal(new Set(jobs.map(({ photo }) => photo)).size, PHOTO_COUNT);
  const active = await queue();
  assert.equal(active.filter(({ status }) => status === 'running').length, 1);
  assert.equal(
    active.filter(({ status }) => status === 'queued').length,
    PHOTO_COUNT - 1,
  );
  const started = performance.now();
  for (let i = 0; i < ROUNDS; i++) await round(i);
  const foregroundMs = performance.now() - started;
  assert(foregroundMs < 8_000, 'foreground batch exceeded 8 seconds');
  assert.deepEqual(
    (await queue()).map(({ status }) => status),
    active.map(({ status }) => status),
  );

  await writeFile(release, '', { flag: 'wx' });
  const drainStarted = performance.now();
  // Poll one job at a time instead of flooding all status endpoints and
  // accidentally measuring the application's global authenticated throttle.
  await eventually(
    5_000,
    async () => (await jobStatus(jobs[0])).status === 'done',
    'the first job did not finish during drain',
  );
  const partial = await queue();
  assert(
    partial.some(({ status }) => status !== 'done'),
    'no partial progress observed while draining the queue',
  );
  await round(ROUNDS);
  const draining = await queue();
  assert(
    draining.some(({ status }) => status !== 'done'),
    'drain completed before the foreground round ended',
  );
  await eventually(
    15_000,
    async () => (await jobStatus(jobs.at(-1))).status === 'done',
    'last queued job did not reach done',
  );
  const completed = await queue();
  assert(
    completed.every(({ status }) => status === 'done'),
    'not all jobs reached done',
  );
  const drainMs = performance.now() - drainStarted;
  assert(drainMs < 15_000, 'queue drain exceeded 15 seconds');
  await Promise.all(
    completed.map(async ({ messages }, i) => {
      assert.equal(messages.length, 2);
      assert.equal(messages[0].role, 'user');
      assert.equal(messages[1].role, 'assistant');
      assert.equal(messages[1].source, 'template');
      assert.match(messages[1].text, /x = 5 − 2 = 3/);
      const thread = await req(`/assistant/threads/${jobs[i].thread}`, {
        cookie: student,
      });
      assert.equal(thread.data.pendingPhotoId, null);
      assert.equal(
        thread.data.messages.length,
        3,
        'expected only greeting, photo and solution',
      );
      assert.deepEqual(
        thread.data.messages.slice(1).map(({ id }) => id),
        messages.map(({ id }) => id),
      );
    }),
  );
  const metrics = Object.fromEntries(
    Object.entries(samples).map(([name, values]) => [
      name,
      {
        count: values.length,
        minMs: +Math.min(...values).toFixed(1),
        maxMs: +Math.max(...values).toFixed(1),
      },
    ]),
  );
  console.log(
    JSON.stringify(
      {
        environment:
          'loopback only, local PostgreSQL, staged stub with 450 ms simulated provider wait',
        running: 1,
        queued: PHOTO_COUNT - 1,
        heldRounds: ROUNDS,
        foregroundMs: +foregroundMs.toFixed(1),
        drainRound: {
          doneBefore: partial.filter(({ status }) => status === 'done').length,
          pendingAfter: draining.filter(({ status }) => status !== 'done')
            .length,
        },
        completed: completed.length,
        drainMs: +drainMs.toFixed(1),
        metrics,
      },
      null,
      2,
    ),
  );
} catch (error) {
  await writeFile(release, '', { flag: 'a' });
  throw error;
}
