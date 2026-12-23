import { renderStandardEmail } from './shared';

/** Every value must already be HTML-escaped. */
export function renderPayslipEmailTemplate(input: {
  recipientFirstName: string;
  companyName: string;
  periodLabel: string;
}): string {
  return renderStandardEmail({
    title: 'Your payslip',
    heading: 'Your payslip',
    bodyHtml: `
      <p>Hi ${input.recipientFirstName},</p>
      <p>
        Your payslip for <strong>${input.periodLabel}</strong> from
        <strong>${input.companyName}</strong> is attached to this email as a PDF.
      </p>
      <p>If anything looks wrong, please contact your HR team.</p>
    `,
  });
}
