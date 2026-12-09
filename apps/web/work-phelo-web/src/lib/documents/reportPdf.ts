import type { DocumentTemplate } from '@/components/molecules/settings/document-template/templateConfig';
import { captureLetterhead, type LetterheadBands } from './captureLetterhead';

const PLAIN_MARGIN_MM = 14;

type Orientation = 'portrait' | 'landscape';

/**
 * A tabular report PDF. With a template, every page carries the company's letterhead,
 * footer and watermark; without one it is a plain page headed by the company name. The
 * text stays real text, so it can be selected and searched.
 *
 * The returned section draws on the first page. `addSection` starts another report on a
 * new page of the same file, which may have a different orientation.
 */
export async function createReportPdf({
  orientation,
  template,
}: {
  orientation: Orientation;
  template: DocumentTemplate | null;
}) {
  const [{ default: jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const format = template?.paper ?? 'a4';
  const doc = new jsPDF({ orientation, unit: 'mm', format });
  // jsPDF's built-in faces closest to the template's sans / serif choice.
  const font = template?.font === 'serif' ? 'times' : 'helvetica';

  // The letterhead is drawn to the page's width, so each orientation captures its own.
  const captured = new Map<Orientation, LetterheadBands | null>();
  const pageSize = () => ({
    width: doc.internal.pageSize.getWidth(),
    height: doc.internal.pageSize.getHeight(),
  });
  const pageOrientation = (): Orientation => {
    const { width, height } = pageSize();
    return width > height ? 'landscape' : 'portrait';
  };

  /** Stamps every page once the content is laid out, then downloads the file. */
  const save = (filename: string) => {
    const pages = doc.getNumberOfPages();
    const generated = `Generated ${new Date().toLocaleString()}`;

    for (let page = 1; page <= pages; page++) {
      doc.setPage(page);
      const shape = pageOrientation();
      const bands = captured.get(shape) ?? null;
      const { width: pageWidth, height: pageHeight } = pageSize();
      const side = bands ? bands.paddingMm : PLAIN_MARGIN_MM;
      const footerHeight = bands?.footer.heightMm ?? 0;
      const textY = pageHeight - (bands ? footerHeight + 3 : 8);
      if (bands) {
        // The alias stores each image once however many pages repeat it.
        const stamp = (image: HTMLCanvasElement, alias: string, y: number, height: number) =>
          doc.addImage(image, 'PNG', 0, y, pageWidth, height, `${alias}-${shape}`, 'FAST');
        stamp(bands.header.image, 'letterhead', 0, bands.header.heightMm);
        stamp(bands.footer.image, 'footer', pageHeight - footerHeight, footerHeight);
        // Faint and transparent, so it sits over the table without hiding it.
        if (bands.watermark) stamp(bands.watermark, 'watermark', 0, pageHeight);
      }
      doc.setFont(font, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(140, 140, 140);
      doc.text(generated, side, textY);
      if (!template || template.showPageNumbers) {
        doc.text(`Page ${page} of ${pages}`, pageWidth - side, textY, { align: 'right' });
      }
    }
    doc.save(`${filename}.pdf`);
  };

  /** The drawing tools for a report starting on the current page. */
  const section = async () => {
    const shape = pageOrientation();
    const { width: pageWidth, height: pageHeight } = pageSize();
    if (!captured.has(shape)) {
      captured.set(
        shape,
        template ? await captureLetterhead(template, pageWidth, pageHeight) : null,
      );
    }
    const bands = captured.get(shape) ?? null;
    const side = bands ? bands.paddingMm : PLAIN_MARGIN_MM;
    const headerHeight = bands?.header.heightMm ?? 0;
    const margin = {
      left: side,
      right: side,
      top: bands ? headerHeight + 4 : PLAIN_MARGIN_MM,
      bottom: bands ? bands.footer.heightMm + 9 : 16,
    };

    /** Writes the report's title block; returns where the table starts. */
    const heading = (title: string, metaLines: string[], companyName: string) => {
      const centre = pageWidth / 2;
      let y = bands ? headerHeight + 8 : 16;
      doc.setFont(font, 'bold');
      // The letterhead already identifies the company.
      if (!bands && companyName) {
        doc.setFontSize(13);
        doc.text(companyName, centre, y, { align: 'center' });
        y += 7;
      }
      doc.setFontSize(16);
      doc.text(title, centre, y, { align: 'center' });
      y += 6;
      doc.setFont(font, 'normal');
      doc.setFontSize(10);
      doc.setTextColor(90, 90, 90);
      for (const line of metaLines) {
        doc.text(line, centre, y, { align: 'center' });
        y += 5;
      }
      doc.setTextColor(0, 0, 0);
      return y + 3;
    };

    return { doc, autoTable, font, margin, heading, save, addSection };
  };

  async function addSection(next: Orientation) {
    doc.addPage(format, next);
    return section();
  }

  return section();
}

export type ReportPdf = Awaited<ReturnType<typeof createReportPdf>>;
