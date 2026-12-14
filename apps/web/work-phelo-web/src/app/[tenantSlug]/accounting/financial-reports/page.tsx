'use client';

import { useRouter, useParams } from 'next/navigation';
import { TrendingUp, Scale, BookOpen, Clock, ClockAlert, Target, ListTree } from 'lucide-react';
import { useAccountingAccess } from '@/hooks/accounting/useAccountingAccess';
import { ReportCard } from '@/components/molecules/shared/ReportCard';
import { ReportPackDownload } from '@/components/organisms/accounting/ReportPackDownload';

export default function FinancialReportsPage() {
  const router = useRouter();
  const { can } = useAccountingAccess();
  const { tenantSlug } = useParams<{ tenantSlug: string }>();

  const base = `/${tenantSlug}/accounting/financial-reports`;

  return (
    <div className="flex flex-col gap-6 py-6 pr-6 pl-(--page-pl) min-h-0 overflow-y-auto flex-1">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <h2 className="text-base font-semibold text-gray-900">Financial Reports</h2>
        <ReportPackDownload />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
        <ReportCard
          icon={<TrendingUp className="w-6 h-6" />}
          iconClassName="bg-blue-600 text-blue-100"
          title="Profit & Loss Statement"
          description="Income and expenditure over a period."
          onClick={() => router.push(`${base}/profit-and-loss`)}
        />

        <ReportCard
          icon={<Scale className="w-6 h-6" />}
          iconClassName="bg-purple-600 text-purple-100"
          title="Balance Sheet"
          description="Financial position at a point in time."
          onClick={() => router.push(`${base}/balance-sheet`)}
        />

        <ReportCard
          icon={<BookOpen className="w-6 h-6" />}
          iconClassName="bg-emerald-600 text-emerald-100"
          title="Cash Flow Statement"
          description="Shows the inflow and outflow of cash over a period."
          onClick={() => router.push(`${base}/cash-flow-statement`)}
        />

        <ReportCard
          icon={<BookOpen className="w-6 h-6" />}
          iconClassName="bg-amber-600 text-amber-100"
          title="Trial Balance"
          description="Lists all account balances to verify debits equal credits."
          onClick={() => router.push(`${base}/trial-balance`)}
        />

        <ReportCard
          icon={<Clock className="w-6 h-6" />}
          iconClassName="bg-cyan-600 text-cyan-100"
          title="Aged Receivable"
          description="Tracks outstanding customer invoices by age."
          onClick={() => router.push(`${base}/aged-receivable`)}
        />

        <ReportCard
          icon={<ClockAlert className="w-6 h-6" />}
          iconClassName="bg-rose-600 text-rose-100"
          title="Aged Payable"
          description="Tracks outstanding vendor invoices by age."
          onClick={() => router.push(`${base}/aged-payable`)}
        />

        <ReportCard
          icon={<ListTree className="w-6 h-6" />}
          iconClassName="bg-teal-600 text-teal-100"
          title="Account Activity"
          description="Transactions for any mix of accounts, groups and types."
          onClick={() => router.push(`${base}/account-activity`)}
        />

        {can('accounting.budgets:VIEW') && (
          <ReportCard
            icon={<Target className="w-6 h-6" />}
            iconClassName="bg-indigo-600 text-indigo-100"
            title="Budget Report"
            description="Compares budgeted amounts with actuals over a period."
            onClick={() => router.push(`${base}/budget-report`)}
          />
        )}
      </div>
    </div>
  );
}
