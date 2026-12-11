const HR_SECTIONS_WITH_OWN_MENU = [
  'payroll',
  'appraisal',
  'leave',
  'recruitment',
  'projects',
  'timesheet',
];

export const AI_PAGE_SEGMENT = 'workphelo-ai';

/** The WorkPhelo AI page that keeps the side menu of the page the user is on. */
export function aiPagePath(
  pathname: string,
  access: { accounting: boolean; marketing: boolean },
): string | null {
  const [, tenant, module, section] = pathname.split('/');
  if (!tenant || tenant === 'platform') return null;

  const to = (...parts: string[]) => `/${[tenant, ...parts, AI_PAGE_SEGMENT].join('/')}`;
  switch (module) {
    case 'hr':
      return HR_SECTIONS_WITH_OWN_MENU.includes(section ?? '') ? to('hr', section!) : to('hr');
    case 'operations':
      return to('operations');
    // Their layouts turn away anyone who does not use the module, so those users go to HR's.
    case 'accounting':
      return access.accounting ? to('accounting') : to('hr');
    case 'marketing':
      return access.marketing ? to('marketing') : to('hr');
    default:
      return to();
  }
}
