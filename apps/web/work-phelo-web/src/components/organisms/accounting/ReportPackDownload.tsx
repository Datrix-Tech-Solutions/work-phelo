'use client';

import { useState } from 'react';
import { Button } from '@/components/atoms/Button';
import { Icons } from '@/components/atoms/icons';
import {
  ReportPeriodFields,
  useReportPeriod,
} from '@/components/molecules/accounting/ReportPeriodFields';
import { Modal } from '@/components/organisms/shared/Modal';
import { useTenant } from '@/hooks';
import { useAccountingConfig } from '@/hooks/accounting/useAccountingConfig';
import { useReportLetterhead } from '@/hooks/accounting/useReportLetterhead';
import { useToast } from '@/hooks/useToast';
import { exportReportPackExcel } from '@/lib/accounting/reportPackExcel';
import { buildReportPack, exportReportPackPdf } from '@/lib/accounting/reportPack';
import { extractError } from '@/lib/extractError';
import { useAuthStore } from '@/store/auth.store';

type Format = 'excel' | 'pdf';

/** The "Download all" button of the Financial Reports page and its period picker. */
export function ReportPackDownload() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <Button
        variant="outline"
        onClick={() => setOpen(true)}
        icon={<Icons.Download className="w-4 h-4" />}
      >
        Download all
      </Button>
      {open && <ReportPackModal onClose={() => setOpen(false)} />}
    </>
  );
}

function ReportPackModal({ onClose }: { onClose: () => void }) {
  const period = useReportPeriod();
  const [busy, setBusy] = useState<Format | null>(null);
  const loadLetterhead = useReportLetterhead();
  const toast = useToast();
  const tenantId = useAuthStore((state) => state.user?.tenantId ?? '');
  const tenant = useTenant(tenantId);
  const config = useAccountingConfig();

  // The company name, base currency and fiscal years all go into the file.
  const preparing = tenant.isLoading || config.isLoading || period.yearsLoading;
  const disabled = !period.range || preparing || busy !== null;

  const download = async (format: Format) => {
    if (!period.range) return;
    setBusy(format);
    try {
      const pack = await buildReportPack({
        ...period.range,
        periodLabel: period.label,
        years: period.years,
        companyName: tenant.data?.name ?? '',
        currency: config.data?.baseCurrency ?? '',
      });
      if (format === 'excel') await exportReportPackExcel(pack.sheets, pack.filename);
      else await exportReportPackPdf(pack, await loadLetterhead());
      onClose();
    } catch (error) {
      console.error('Failed to download the financial reports', error);
      toast.error(`Nothing was downloaded. ${extractError(error)}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Download all reports"
      width="max-w-xl"
      footer={
        <>
          <Button variant="outline" onClick={() => download('excel')} disabled={disabled}>
            {busy === 'excel' ? 'Preparing Excel…' : 'Download Excel'}
          </Button>
          <Button onClick={() => download('pdf')} disabled={disabled}>
            {busy === 'pdf' ? 'Preparing PDF…' : 'Download PDF'}
          </Button>
        </>
      }
    >
      <p className="mt-1 text-sm text-gray-500 leading-relaxed">
        Profit &amp; Loss and Cash Flow cover the period. Balance Sheet, Trial Balance, Aged
        Receivables and Aged Payables are as at its last day.
      </p>
      {/* The fields share one row evenly, overriding the fixed widths they have in report toolbars. */}
      <div className="mt-4 grid items-end gap-3 sm:grid-flow-col sm:auto-cols-fr [&>*]:w-auto [&>*]:min-w-0">
        <ReportPeriodFields period={period} />
      </div>
    </Modal>
  );
}
