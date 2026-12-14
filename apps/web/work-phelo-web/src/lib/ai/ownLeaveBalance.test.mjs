import assert from 'node:assert/strict';
import test from 'node:test';
import { loadOwnLeaveBalance } from './ownLeaveBalance.mjs';

const payload = {
  status: 'available',
  year: 2026,
  availableDays: 0,
  asOf: '2026-07-10T12:00:00.000Z',
};
const signal = () => new AbortController().signal;

test('only requests the fixed same-origin no-store endpoint and preserves zero', async () => {
  const optionsSignal = signal();
  assert.deepEqual(
    await loadOwnLeaveBalance(optionsSignal, async (path, options) => {
      assert.equal(path, '/api/v1/hr/leave/assistance/own-annual-balance');
      assert.deepEqual(options, {
        method: 'GET',
        credentials: 'same-origin',
        redirect: 'error',
        cache: 'no-store',
        signal: optionsSignal,
      });
      return Response.json(payload);
    }),
    { year: 2026, availableDays: 0, asOf: payload.asOf },
  );
});

test('withholds rejections, extra private fields, wrong years, and an aborted result', async () => {
  for (const response of [
    Response.json({ detail: 'private data' }, { status: 403 }),
    Response.json({ ...payload, employeeId: 'private' }),
    Response.json({ ...payload, year: 2025 }),
  ])
    assert.equal(await loadOwnLeaveBalance(signal(), async () => response), null);
  const caller = new AbortController();
  assert.equal(
    await loadOwnLeaveBalance(caller.signal, async () => {
      caller.abort();
      return Response.json(payload);
    }),
    null,
  );
});
