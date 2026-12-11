'use client';

import { use } from 'react';
import { AnalyticsView } from '@/components/organisms/analytics/AnalyticsView';

export default function HrAnalyticsPage({ params }: { params: Promise<{ tenantSlug: string }> }) {
  const { tenantSlug } = use(params);
  return <AnalyticsView tenantSlug={tenantSlug} home="hr" />;
}
