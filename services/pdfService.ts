
import { PDFDocument } from 'pdf-lib';

// Use CDN for PDF.js workers - version must match the script in index.html
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

/**
 * Loads a PDF and renders its pages to images for the UI
 */
export const renderPDFPages = async (file: File): Promise<any[]> => {
  // @ts-ignore
  const pdfjsLib = window['pdfjsLib'];
  if (!pdfjsLib) throw new Error("PDF.js library failed to load.");
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pagesData = [];
  const targetWidth = 800;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const originalViewport = page.getViewport({ scale: 1.0 });
    const scale = targetWidth / originalViewport.width;
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) continue;

    canvas.height = viewport.height;
    canvas.width = viewport.width;
    await page.render({ canvasContext: context, viewport }).promise;
    
    pagesData.push({
      pageNumber: i,
      width: viewport.width,
      height: viewport.height,
      canvasUrl: canvas.toDataURL('image/png'),
      originalWidth: originalViewport.width,
      originalHeight: originalViewport.height
    });
  }
  return pagesData;
};

/**
 * Crops the PDF pages based on user selection
 */
export const cropPDF = async (
  file: File, 
  cropBox: { x: number, y: number, width: number, height: number }, 
  targetPages: 'all' | 'current',
  currentPageIndex: number,
  viewWidth: number,
  viewHeight: number
): Promise<Uint8Array> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const pages = pdfDoc.getPages();
  const applyToIndices = targetPages === 'all' ? pages.map((_, i) => i) : [currentPageIndex];

  for (const idx of applyToIndices) {
    const page = pages[idx];
    const { width, height } = page.getSize();
    const scaleX = width / viewWidth;
    const scaleY = height / viewHeight;
    const pdfX = cropBox.x * scaleX;
    const pdfY = height - (cropBox.y * scaleY) - (cropBox.height * scaleY);
    const pdfWidth = cropBox.width * scaleX;
    const pdfHeight = cropBox.height * scaleY;
    page.setCropBox(pdfX, pdfY, pdfWidth, pdfHeight);
    page.setMediaBox(pdfX, pdfY, pdfWidth, pdfHeight);
  }
  return await pdfDoc.save();
};

/**
 * Splits Ecom label into Label and Invoice using a detected vertical split point
 */
export const splitEcomLabel = async (file: File, anchorYPercent: number): Promise<Uint8Array> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const resultDoc = await PDFDocument.create();
  const originalPages = pdfDoc.getPages();

  for (let i = 0; i < originalPages.length; i++) {
    const page = originalPages[i];
    const { width, height } = page.getSize();
    const splitY = height * (anchorYPercent / 100);
    const buffer = height * 0.01;

    const [labelPage] = await resultDoc.copyPages(pdfDoc, [i]);
    labelPage.setCropBox(0, height - splitY + buffer, width, splitY - buffer);
    labelPage.setMediaBox(0, height - splitY + buffer, width, splitY - buffer);
    resultDoc.addPage(labelPage);

    const [invoicePage] = await resultDoc.copyPages(pdfDoc, [i]);
    invoicePage.setCropBox(0, 0, width, height - splitY - buffer);
    invoicePage.setMediaBox(0, 0, width, height - splitY - buffer);
    resultDoc.addPage(invoicePage);
  }
  return await resultDoc.save();
};

/**
 * Specific Meesho Label Auto Split logic:
 * Takes one page and creates 2 pages: Top Label (790x490) and Bottom Invoice (790x360)
 */
export interface FixedSplitConfig {
  label: { width: number; height: number };
  invoice: { width: number; height: number };
  viewWidth: number;
}

export const splitEcomLabelFixed = async (file: File, config: FixedSplitConfig): Promise<Uint8Array> => {
  const arrayBuffer = await file.arrayBuffer();
  const pdfDoc = await PDFDocument.load(arrayBuffer);
  const resultDoc = await PDFDocument.create();
  const originalPages = pdfDoc.getPages();

  for (let i = 0; i < originalPages.length; i++) {
    const page = originalPages[i];
    const { width, height } = page.getSize();
    const scale = width / config.viewWidth;

    const labelW = config.label.width * scale;
    const labelH = config.label.height * scale;
    const invoiceW = config.invoice.width * scale;
    const invoiceH = config.invoice.height * scale;

    // Label part (Upper)
    // PDF coordinates Y=0 is bottom. Top is Y=height.
    const [labelPage] = await resultDoc.copyPages(pdfDoc, [i]);
    const labelY = height - labelH;
    labelPage.setCropBox(0, Math.max(0, labelY), labelW, labelH);
    labelPage.setMediaBox(0, Math.max(0, labelY), labelW, labelH);
    resultDoc.addPage(labelPage);

    // Invoice part (Bottom)
    const [invoicePage] = await resultDoc.copyPages(pdfDoc, [i]);
    invoicePage.setCropBox(0, 0, invoiceW, invoiceH);
    invoicePage.setMediaBox(0, 0, invoiceW, invoiceH);
    resultDoc.addPage(invoicePage);
  }
  return await resultDoc.save();
};
