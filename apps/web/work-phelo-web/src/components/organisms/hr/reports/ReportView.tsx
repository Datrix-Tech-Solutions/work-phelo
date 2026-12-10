'use client';

import { ReportChartGrid } from '@/components/organisms/hr/reports/ReportChartGrid';
import { ReportPivotBlock } from '@/components/organisms/hr/reports/ReportPivotBlock';
import { ReportTableBlock } from '@/components/organisms/hr/reports/ReportTableBlock';
import { ReportBlock, ReportSpec } from '@/types/reports';

interface ReportViewProps {
  spec: ReportSpec;
  /** Called when charts are dragged into a new order. */
  onReorder: (blocks: ReportBlock[]) => void;
}

/** Draws a report: its table, or its charts, which can be moved around. */
export function ReportView({ spec, onReorder }: ReportViewProps) {
  if (spec.type === 'TABLE') {
    const [block] = spec.blocks;
    if (!block) return null;
    if (block.pivot) return <ReportPivotBlock block={block} period={spec.period} />;
    // A changed report starts again on page one with its own sort.
    return (
      <ReportTableBlock
        key={JSON.stringify([block, spec.period])}
        block={block}
        period={spec.period}
      />
    );
  }

  return <ReportChartGrid blocks={spec.blocks} period={spec.period} onReorder={onReorder} />;
}
