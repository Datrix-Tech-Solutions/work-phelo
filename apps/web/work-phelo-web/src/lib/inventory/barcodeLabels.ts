import JsBarcode from 'jsbarcode';

export interface BarcodeLabel {
  /** The EAN-13 to draw. */
  code: string;
  /** Printed above the bars: the item's name. */
  title: string;
  /** Printed below them: the variant and SKU. */
  subtitle: string;
  copies: number;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** The bars and digits for one code, as an SVG string. */
export function barcodeSvg(code: string): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  JsBarcode(svg, code, {
    format: 'EAN13',
    width: 2,
    height: 60,
    fontSize: 14,
    margin: 4,
    displayValue: true,
  });
  return svg.outerHTML;
}

/** A printable page: one label per copy, laid out in a wrapping grid. Text is escaped. */
export function buildLabelsHtml(labels: BarcodeLabel[]): string {
  const cells = labels
    .flatMap((l) => {
      const cell = `<div class="label"><div class="title">${escapeHtml(l.title)}</div>${barcodeSvg(
        l.code,
      )}<div class="sub">${escapeHtml(l.subtitle)}</div></div>`;
      return Array.from({ length: Math.max(1, Math.floor(l.copies)) }, () => cell);
    })
    .join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Barcode labels</title><style>
    body { margin: 8mm; font-family: Arial, sans-serif; }
    .grid { display: flex; flex-wrap: wrap; gap: 4mm; }
    .label { width: 55mm; padding: 2mm; border: 1px dashed #bbb; text-align: center; break-inside: avoid; }
    .title { font-size: 11px; font-weight: bold; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .sub { font-size: 10px; color: #444; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    svg { width: 100%; height: auto; }
    @media print { .label { border-color: transparent; } }
  </style></head><body><div class="grid">${cells}</div></body></html>`;
}

/** Prints the labels through the browser's print dialog, from a hidden frame (no pop-up). */
export function printLabels(labels: BarcodeLabel[]) {
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  frame.srcdoc = buildLabelsHtml(labels);
  frame.onload = () => {
    frame.contentWindow?.focus();
    frame.contentWindow?.print();
    setTimeout(() => frame.remove(), 1000);
  };
  document.body.appendChild(frame);
}

/** The bars of an EAN-13 as a string of modules: '1' is black, '0' is white. */
function ean13Modules(code: string): string {
  const out: { encodings?: { data: string }[] } = {};
  // Given a plain object, JsBarcode hands back the encoding instead of drawing it.
  JsBarcode(out, code, { format: 'EAN13', flat: true });
  return (out.encodings ?? []).map((e) => e.data).join('');
}

/**
 * Downloads the labels as an A4 PDF, 3 across and 8 down. Bars are drawn as vectors so they stay
 * sharp enough to scan at any zoom.
 */
export async function downloadLabelsPdf(labels: BarcodeLabel[], fileName = 'barcode-labels.pdf') {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const columns = 3;
  const rows = 8;
  const cellWidth = 66;
  const cellHeight = 35;
  const left = (210 - columns * cellWidth) / 2;
  const top = (297 - rows * cellHeight) / 2;
  const moduleWidth = 0.4;

  /** One line of text, shortened with an ellipsis to fit the label. */
  const fit = (text: string) => {
    if (doc.getTextWidth(text) <= cellWidth - 6) return text;
    let cut = text;
    while (cut && doc.getTextWidth(`${cut}...`) > cellWidth - 6) cut = cut.slice(0, -1);
    return `${cut}...`;
  };

  let index = 0;
  for (const label of labels) {
    const modules = ean13Modules(label.code);
    for (let copy = 0; copy < label.copies; copy++, index++) {
      const slot = index % (columns * rows);
      if (index > 0 && slot === 0) doc.addPage();
      const x = left + (slot % columns) * cellWidth;
      const y = top + Math.floor(slot / columns) * cellHeight;
      const centre = x + cellWidth / 2;

      doc.setFont('helvetica', 'bold').setFontSize(9);
      doc.text(fit(label.title), centre, y + 6, { align: 'center' });

      const start = centre - (modules.length * moduleWidth) / 2;
      doc.setFillColor(0, 0, 0);
      // Neighbouring black modules are drawn as one bar.
      for (const bar of modules.matchAll(/1+/g))
        doc.rect(start + bar.index * moduleWidth, y + 8, bar[0].length * moduleWidth, 17, 'F');

      doc.setFont('helvetica', 'normal').setFontSize(9);
      doc.text(label.code, centre, y + 28.5, { align: 'center' });
      doc.setFontSize(8);
      doc.text(fit(label.subtitle), centre, y + 32.5, { align: 'center' });
    }
  }
  doc.save(fileName);
}
