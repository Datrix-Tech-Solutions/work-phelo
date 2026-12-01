'use client';

import { isAxiosError } from 'axios';
import { useEffect, useState } from 'react';
import { Modal } from '@/components/organisms/shared/Modal';
import { api } from '@/lib/api';

type Entry = { id: string; question: string; answer: string };

type GuidanceState =
  | { status: 'loading' }
  | { status: 'unauthorized' }
  | { status: 'unavailable' }
  | { status: 'ready'; entries: Entry[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readEntries(value: unknown): Entry[] | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 2 ||
    !Array.isArray(value.entries) ||
    value.entries.length > 4
  )
    return undefined;
  const entries: unknown[] = value.entries;
  if (entries.length === 0) return value.version === null ? [] : undefined;
  if (
    typeof value.version !== 'string' ||
    !/^workphelo-in-app-guidance-v[1-9]\d{0,8}$/.test(value.version)
  )
    return undefined;

  const result: Entry[] = [];
  const ids = new Set<string>();
  for (const entry of entries) {
    if (!isRecord(entry) || Object.keys(entry).length !== 3) return undefined;
    const { id, question, answer } = entry;
    if (
      typeof id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,63}$/.test(id) ||
      ids.has(id) ||
      typeof question !== 'string' ||
      question.length === 0 ||
      question.length > 256 ||
      typeof answer !== 'string' ||
      answer.length > 1024 ||
      !answer.trim() ||
      new TextEncoder().encode(answer).length > 1024
    )
      return undefined;
    ids.add(id);
    result.push({ id, question, answer });
  }
  return result;
}

function GuidanceContent() {
  const [state, setState] = useState<GuidanceState>({ status: 'loading' });

  useEffect(() => {
    const controller = new AbortController();
    api
      .get<unknown>('/ai/guidance', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        const entries = readEntries(data);
        setState(entries ? { status: 'ready', entries } : { status: 'unavailable' });
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        const status = isAxiosError(error) ? error.response?.status : undefined;
        setState({
          status: status === 401 || status === 403 ? 'unauthorized' : 'unavailable',
        });
      });
    return () => controller.abort();
  }, []);

  if (state.status === 'loading') return <p role="status">Loading guidance…</p>;
  if (state.status === 'unauthorized')
    return <p role="status">Product guidance requires an eligible signed-in account.</p>;
  if (state.status === 'unavailable')
    return <p role="status">Product guidance is unavailable. Try again later.</p>;
  if (state.entries.length === 0) return <p role="status">Product guidance isn’t available yet.</p>;

  return (
    <div className="flex flex-col gap-3">
      {state.entries.map(({ id, question, answer }) => (
        <details key={id} name="product-guidance" className="rounded-md border border-gray-200 p-3">
          <summary className="cursor-pointer font-medium text-gray-900">{question}</summary>
          <p className="mt-2 whitespace-pre-wrap text-sm text-gray-700">{answer}</p>
        </details>
      ))}
      <p className="text-sm text-gray-500">For other questions, contact your administrator.</p>
    </div>
  );
}

export function ProductGuidancePanel() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="text-sm font-medium text-(--topnav-icon-text,var(--module-btn-bg,var(--color-brand))) hover:underline"
        onClick={() => setOpen(true)}
      >
        Product Guidance
      </button>
      {open && (
        <Modal isOpen onClose={() => setOpen(false)} title="Product Guidance" width="max-w-lg">
          <div className="pt-3 text-sm">
            <GuidanceContent />
          </div>
        </Modal>
      )}
    </>
  );
}
