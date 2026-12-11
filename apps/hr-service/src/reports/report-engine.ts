import {
  CanUse,
  ReportBlock,
  ReportType,
  employeeDataset as employeeDatasetIn,
  validateBlock as validateBlockIn,
} from '@work-phelo/report-engine';
import { REPORT_DATASETS, ReportDataset } from './report-catalog';

/** The shared report engine (`@work-phelo/report-engine`), applied to HR's datasets. */
export * from '@work-phelo/report-engine';

export function validateBlock(
  block: ReportBlock,
  reportType: ReportType,
  canUse: CanUse,
): ReportDataset {
  return validateBlockIn(REPORT_DATASETS, block, reportType, canUse);
}

export function employeeDataset(key: string, canUse: CanUse): ReportDataset {
  return employeeDatasetIn(REPORT_DATASETS, key, canUse);
}
