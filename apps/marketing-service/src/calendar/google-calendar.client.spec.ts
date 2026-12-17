import { GoogleCalendarClient } from './google-calendar.client';

const event = {
  title: 'Appointment: Accra Brewing Co.',
  description: '',
  start: new Date('2099-10-20T09:00:00Z'),
  end: new Date('2099-10-20T10:00:00Z'),
  tentative: false,
};

const reply = (status: number, body: object = {}) =>
  new Response(JSON.stringify(body), { status });

describe('GoogleCalendarClient', () => {
  const client = new GoogleCalendarClient();
  let fetchMock: jest.SpyInstance;
  type Call = [string, { method: string; body: string }];
  const calls = () => fetchMock.mock.calls as Call[];
  const methods = () => calls().map(([, init]) => init.method);
  const bodyOf = (index: number) =>
    JSON.parse(calls()[index][1].body) as { id?: string; status?: string };
  // A response body can be read once, so every call needs its own.
  const always = (status: number, body: object = {}) =>
    fetchMock.mockImplementation(() => Promise.resolve(reply(status, body)));

  beforeEach(() => {
    fetchMock = jest.spyOn(global, 'fetch');
  });
  afterEach(() => jest.restoreAllMocks());

  it('creates with a stable id derived from the transaction id', async () => {
    always(200, { id: 'ignored' });
    await client.create('t', event, 'conn:appt');
    await client.create('t', event, 'conn:appt');
    expect(bodyOf(0).id).toMatch(/^[0-9a-f]{64}$/);
    expect(bodyOf(1).id).toBe(bodyOf(0).id);
  });

  it('treats a repeated id as the same event and updates it', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(409))
      .mockResolvedValueOnce(reply(200, { status: 'confirmed' }));
    await client.create('t', event, 'conn:appt');
    expect(methods()).toEqual(['POST', 'PATCH']);
  });

  it('adds a fresh event when the earlier one was deleted', async () => {
    fetchMock
      .mockResolvedValueOnce(reply(409))
      .mockResolvedValueOnce(reply(200, { status: 'cancelled' }))
      .mockResolvedValueOnce(reply(200, { id: 'fresh' }));
    await expect(client.create('t', event, 'conn:appt')).resolves.toBe('fresh');
    expect(bodyOf(2)).not.toHaveProperty('id');
  });

  it.each([404, 410])('reports an event gone on %i', async (status) => {
    always(status);
    await expect(client.update('t', 'ev', event)).resolves.toBe(false);
    await expect(client.delete('t', 'ev')).resolves.toBeUndefined();
  });

  it('marks a pending appointment tentative', async () => {
    always(200, { status: 'tentative' });
    await client.update('t', 'ev', { ...event, tentative: true });
    expect(bodyOf(0).status).toBe('tentative');
  });

  it('fails on other errors', async () => {
    always(500);
    await expect(client.delete('t', 'ev')).rejects.toThrow('500');
  });
});
