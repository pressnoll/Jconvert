import { LIMITS, assertPixels } from './formats.js';

// Preserve PDF page appearance explicitly as images, not pretend-editable text.
export async function pdfPagesToWord(pdf, progress) {
  const { Document, Packer, Paragraph, ImageRun, HorizontalPositionRelativeFrom,
    VerticalPositionRelativeFrom, TextWrappingType, SectionType, PageOrientation } = await import('docx');
  const sections = [];
  let total = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    progress(`Preserving page ${number} of ${pdf.numPages}`, (number - 1) / pdf.numPages);
    const page = await pdf.getPage(number);
    const size = page.getViewport({ scale: 1 });
    if (Math.max(size.width, size.height) > 1584) throw new Error('This PDF has pages larger than Word’s 22-inch page limit. Keep the original PDF to preserve its size.');
    const viewport = page.getViewport({ scale: 2 });
    assertPixels(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const canvas = new OffscreenCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    try {
      await page.render({ canvasContext: canvas.getContext('2d'), viewport, background: 'white' }).promise;
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      total += blob.size;
      if (total > LIMITS.bufferedOutputBytes / 2) throw new Error('The preserved pages exceed the 128 MiB image budget. Split the PDF into smaller documents.');
      const data = new Uint8Array(await blob.arrayBuffer());
      sections.push({
        properties: { type: SectionType.NEXT_PAGE, page: {
          size: { width: Math.round(Math.min(size.width,size.height) * 20), height: Math.round(Math.max(size.width,size.height) * 20), orientation: size.width > size.height ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
          margin: { top: 0, right: 0, bottom: 0, left: 0, header: 0, footer: 0 },
        } },
        children: [new Paragraph({ spacing: { before: 0, after: 0 }, children: [new ImageRun({
          type: 'png', data, transformation: { width: size.width * 4 / 3, height: size.height * 4 / 3 },
          altText: { title: `PDF page ${number}`, description: 'Original page appearance. Text on this page is an image and is not editable.', name: `Page ${number}` },
          floating: {
            horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
            verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
            wrap: { type: TextWrappingType.NONE }, behindDocument: true, allowOverlap: true,
          },
        })] })],
      });
    } finally {
      canvas.width = canvas.height = 0;
      page.cleanup();
    }
  }
  progress('Packaging the preserved pages into Word', null);
  return Packer.toBlob(new Document({ sections }));
}
