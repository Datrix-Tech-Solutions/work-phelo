const endpoint = '/api/v1/hr/leave/assistance/own-annual-balance';

/**
 * @param {AbortSignal} signal
 * @param {typeof fetch} [request]
 */
export async function loadOwnLeaveBalance(signal, request = fetch) {
  try {
    const response = await request(endpoint, {
      method: 'GET',
      credentials: 'same-origin',
      redirect: 'error',
      cache: 'no-store',
      signal,
    });
    if (signal.aborted || !response.ok) return null;
    const payload = await response.json();
    if (
      signal.aborted ||
      !payload ||
      Object.keys(payload).length !== 4 ||
      payload.status !== 'available' ||
      !Number.isInteger(payload.year) ||
      !Number.isSafeInteger(payload.availableDays) ||
      payload.availableDays < 0 ||
      typeof payload.asOf !== 'string'
    )
      return null;
    const date = new Date(payload.asOf);
    if (
      !Number.isFinite(date.getTime()) ||
      date.toISOString() !== payload.asOf ||
      date.getUTCFullYear() !== payload.year
    )
      return null;
    return {
      year: Number(payload.year),
      availableDays: Number(payload.availableDays),
      asOf: payload.asOf,
    };
  } catch {
    return null;
  }
}
