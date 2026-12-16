import { createPdfExtractor } from '../services/pdfText.js';

// Smallest valid one-page PDF with a text layer, built with correct offsets
const makePdf = (text) => {
  const stream = `BT /F1 12 Tf 10 100 Td (${text}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((body, i) => {
    const offset = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return offset;
  });
  const xref = pdf.length;
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  return Buffer.from(`${pdf}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
};

describe('PDF text extraction in a worker', () => {
  it('returns the text of a PDF', async () => {
    await expect(createPdfExtractor()(makePdf('Hello resume'))).resolves.toBe('Hello resume');
  });

  it('keeps the pdf.js error name for invalid files', async () => {
    await expect(createPdfExtractor()(Buffer.from('not a pdf'))).rejects.toMatchObject({
      name: 'InvalidPDFException',
    });
  });

  it('queues above the concurrency limit and rejects when the queue is full', async () => {
    const extract = createPdfExtractor({ concurrency: 1, maxQueued: 1 });
    const results = await Promise.allSettled([1, 2, 3].map((n) => extract(makePdf(`job ${n}`))));

    expect(results.map((r) => r.value ?? r.reason.name)).toEqual(['job 1', 'job 2', 'PdfBusyError']);
  });

  describe('PDF_WORKERS', () => {
    const original = process.env.PDF_WORKERS;
    afterEach(() => {
      if (original === undefined) delete process.env.PDF_WORKERS;
      else process.env.PDF_WORKERS = original;
    });

    const settle = async (extract) =>
      (await Promise.allSettled([1, 2, 3].map((n) => extract(makePdf(`job ${n}`))))).map(
        (r) => r.value ?? r.reason.name,
      );

    it('sets the default concurrency (PDF_WORKERS=1 runs one parse, queues one, rejects the rest)', async () => {
      process.env.PDF_WORKERS = '1';
      expect(await settle(createPdfExtractor({ maxQueued: 1 }))).toEqual(['job 1', 'job 2', 'PdfBusyError']);
    });

    it('allows that many parses at once (PDF_WORKERS=3 with no queue)', async () => {
      process.env.PDF_WORKERS = '3';
      expect(await settle(createPdfExtractor({ maxQueued: 0 }))).toEqual(['job 1', 'job 2', 'job 3']);
    });

    it('falls back to 2 for a missing, zero or non-numeric value', async () => {
      for (const value of [undefined, '0', 'abc']) {
        if (value === undefined) delete process.env.PDF_WORKERS;
        else process.env.PDF_WORKERS = value;
        expect(await settle(createPdfExtractor({ maxQueued: 0 }))).toEqual(['job 1', 'job 2', 'PdfBusyError']);
      }
    });

    it('lets an explicit concurrency option win over the environment', async () => {
      process.env.PDF_WORKERS = '3';
      expect(await settle(createPdfExtractor({ concurrency: 1, maxQueued: 0 }))).toEqual([
        'job 1',
        'PdfBusyError',
        'PdfBusyError',
      ]);
    });
  });

  it('terminates a parse that runs too long and frees the slot', async () => {
    const extract = createPdfExtractor({ concurrency: 1, timeoutMs: 1 });

    await expect(extract(makePdf('slow'))).rejects.toMatchObject({ name: 'PdfTimeoutError' });
    await expect(extract(makePdf('slow'))).rejects.toMatchObject({ name: 'PdfTimeoutError' });
  });
});
