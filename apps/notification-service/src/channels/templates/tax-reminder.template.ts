import { renderPrimaryButton, renderStandardEmail } from './shared';

export interface TaxReminderEmailLine {
  code: string;
  name: string;
  period: string;
  dueDate: string;
  amount: string;
}

/** Every value must already be HTML-escaped. */
export function renderTaxReminderTemplate(input: {
  recipientFirstName: string;
  companyName: string;
  dueToday: boolean;
  lines: TaxReminderEmailLine[];
  taxPageUrl?: string;
}): string {
  const cell = 'padding:8px 6px; border-bottom:1px solid #eee;';
  const rows = input.lines
    .map(
      (line) => `
        <tr>
          <td style="${cell}"><strong>${line.code}</strong><br />${line.name}</td>
          <td style="${cell}">${line.period}</td>
          <td style="${cell}">${line.dueDate}</td>
          <td style="${cell} text-align:right; white-space:nowrap;">${line.amount}</td>
        </tr>`,
    )
    .join('');
  const heading = input.dueToday ? 'Tax due today' : 'Tax payment reminder';

  return renderStandardEmail({
    title: heading,
    heading,
    bodyHtml: `
      <p>Hi ${input.recipientFirstName},</p>
      <p>
        <strong>${input.companyName}</strong> has tax
        ${input.dueToday ? '<strong>due today</strong>' : 'coming due'} that has not been paid in full.
      </p>
      <table style="width:100%; border-collapse:collapse; margin:15px 0; font-size:13px; color:#555;">
        <tr style="text-align:left;">
          <th style="${cell}">Tax</th>
          <th style="${cell}">Period</th>
          <th style="${cell}">Due</th>
          <th style="${cell} text-align:right;">Owed</th>
        </tr>${rows}
      </table>
      ${
        input.taxPageUrl
          ? `<p style="margin:30px 0;">${renderPrimaryButton('View Tax Types →', input.taxPageUrl)}</p>`
          : ''
      }
      <p style="color:#777;">
        These figures are as of the day this reminder was prepared. Payments recorded after that are not included.
      </p>
    `,
  });
}
