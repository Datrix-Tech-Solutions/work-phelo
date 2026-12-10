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
