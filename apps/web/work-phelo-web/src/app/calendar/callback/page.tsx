'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button } from '@/components/atoms/Button';
import { useCompleteCalendarConnection } from '@/hooks/marketing/useCalendarConnection';
import { useToast } from '@/hooks/useToast';
import { CALENDAR_RETURN_KEY } from '@/lib/calendarReturn';
import { extractError } from '@/lib/extractError';

/** Google and Microsoft send the browser here after the user allows (or refuses) access. */
export default function CalendarCallbackPage() {
  return (
    <Suspense>
      <CalendarCallback />
    </Suspense>
  );
}

function CalendarCallback() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const { mutateAsync: complete } = useCompleteCalendarConnection();
  const [failure, setFailure] = useState<string | null>(null);
  // The code works once, so it must not be sent again when effects re-run.
  const sent = useRef(false);

  const code = params.get('code');
  const state = params.get('state');

  function goBack() {
    router.replace(sessionStorage.getItem(CALENDAR_RETURN_KEY) ?? '/');
  }

  useEffect(() => {
    if (!code || !state || sent.current) return;
    sent.current = true;
    complete({ code, state })
      .then(() => {
        toast.success('Calendar connected');
        goBack();
      })
      .catch((error) => setFailure(extractError(error, 'Could not connect the calendar')));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once for this code
  }, [code, state]);

  const message = !code || !state ? 'The calendar was not connected.' : failure;

  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-sm text-gray-700">{message ?? 'Connecting your calendar…'}</p>
      {message && <Button onClick={goBack}>Go back</Button>}
    </main>
  );
}
