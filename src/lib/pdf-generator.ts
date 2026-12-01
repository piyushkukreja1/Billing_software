import { PDFDocument, PDFFont, PDFPage, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { AppSettings, DEFAULT_APP_SETTINGS, Estimate } from './types';
import { amountToIndianWords, formatINR, formatQuantity } from './money';
import { formatDateDDMMYYYY, getDayOfWeekFromISO } from './date';
import { buildEstimatePdfFilename } from './sanitize';

// Exact A5 Portrait dimensions in PDF points (1 mm = 72 / 25.4 pt)
// 148 mm × 210 mm = 419.5276 pt × 595.2756 pt
export const A5_WIDTH_PT = 419.53;
export const A5_HEIGHT_PT = 595.28;

const MARGIN_X = 28; // ~9.9 mm
const MARGIN_TOP = 26; // ~9.2 mm
const MARGIN_BOTTOM = 26;
const CONTENT_WIDTH = A5_WIDTH_PT - MARGIN_X * 2; // 363.53 pt

// Column widths summing strictly to CONTENT_WIDTH (363.53 pt)
const COL_W = {
  num: 22,
  name: 163.53,
  qty: 44,
  unit: 32,
  rate: 51,
  amount: 51,
};

// Reference photograph monochrome palette
const DARK_GRAY_BG = rgb(0.37, 0.37, 0.37); // #5E5E5E strip/table header
const BORDER_GRAY = rgb(0.55, 0.55, 0.55); // Crisp thin table border
const TEXT_BLACK = rgb(0.08, 0.08, 0.08);
const TEXT_MUTED = rgb(0.25, 0.25, 0.25);
const WHITE = rgb(1, 1, 1);

let cachedFontBytes: { regular: ArrayBuffer; bold: ArrayBuffer } | null = null;

async function loadEmbeddedFonts(): Promise<{ regular: ArrayBuffer; bold: ArrayBuffer }> {
  if (cachedFontBytes) return cachedFontBytes;

  const [regRes, boldRes] = await Promise.all([
    fetch('/fonts/Inter-Regular.otf'),
    fetch('/fonts/Inter-Bold.otf'),
  ]);

  if (!regRes.ok || !boldRes.ok) {
    throw new Error('Could not load embedded estimate fonts.');
  }

  const [regular, bold] = await Promise.all([regRes.arrayBuffer(), boldRes.arrayBuffer()]);
  cachedFontBytes = { regular, bold };
  return cachedFontBytes;
}

/**
 * Word-wraps text cleanly to fit within maxWidth using actual font glyph metrics.
 */
function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const cleaned = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];

  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
      }
      // Break ultra-long single tokens character-by-character if needed
      if (font.widthOfTextAtSize(word, fontSize) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, fontSize) <= maxWidth) {
            chunk += ch;
          } else {
            if (chunk) lines.push(chunk);
            chunk = ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function drawRightAlignedText(
  page: PDFPage,
  text: string,
  rightX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = TEXT_BLACK
) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: rightX - w, y, size, font, color });
}

function drawCenteredText(
  page: PDFPage,
  text: string,
  centerX: number,
  y: number,
  font: PDFFont,
  size: number,
  color = TEXT_BLACK
) {
  const w = font.widthOfTextAtSize(text, size);
  page.drawText(text, { x: centerX - w / 2, y, size, font, color });
}

/**
 * Generates an exact A5 Portrait vector PDF matching the Deepak Electronics reference photograph.
 * Supports multi-page tables with repeated headers, no clipped rows, Indian Rupee symbol,
 * and Indian numbering amount-in-words.
 */
export async function generateEstimatePdfBytes(
  estimate: Estimate,
  settings: AppSettings = DEFAULT_APP_SETTINGS,
  customFonts?: { regular: ArrayBuffer | Uint8Array; bold: ArrayBuffer | Uint8Array }
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const fontBuffers = customFonts ?? (await loadEmbeddedFonts());
  const fontRegular = await pdfDoc.embedFont(fontBuffers.regular, { subset: true });
  const fontBold = await pdfDoc.embedFont(fontBuffers.bold, { subset: true });

  const compact = settings.compact_print_spacing;
  const headingText = settings.default_estimate_heading || 'Estimate';
  const rowFontSize = compact ? 7.5 : 8;
  const lineHeight = compact ? 9.5 : 10.5;
  const cellPadY = compact ? 3.5 : 4.5;
  const cellPadX = 4;
  const tableHeaderH = compact ? 15 : 17;

  const items = estimate.items ?? [];
  const formattedDate = formatDateDDMMYYYY(estimate.estimate_date);
  const derivedDay = getDayOfWeekFromISO(estimate.estimate_date);
  const wordsText = amountToIndianWords(estimate.total);

  pdfDoc.setTitle(`${headingText} - ${estimate.party_name}`);
  pdfDoc.setAuthor(settings.business_name || 'DEEPAK ELECTRONICS');
  pdfDoc.setCreator('Deepak Electronics — Inventory & Estimate Manager');

  const pages: PDFPage[] = [];

  const drawTableHeader = (page: PDFPage, topY: number): number => {
    const bottomY = topY - tableHeaderH;
    page.drawRectangle({
      x: MARGIN_X,
      y: bottomY,
      width: CONTENT_WIDTH,
      height: tableHeaderH,
      color: DARK_GRAY_BG,
      borderColor: BORDER_GRAY,
      borderWidth: 0.6,
    });

    const textY = bottomY + (tableHeaderH - 7.5) / 2 + 1;
    let x = MARGIN_X;

    page.drawText('#', { x: x + cellPadX, y: textY, size: 7.5, font: fontBold, color: WHITE });
    x += COL_W.num;

    page.drawText('Item name', { x: x + cellPadX, y: textY, size: 7.5, font: fontBold, color: WHITE });
    x += COL_W.name;

    drawRightAlignedText(page, 'Quantity', x + COL_W.qty - cellPadX, textY, fontBold, 7.5, WHITE);
    x += COL_W.qty;

    drawCenteredText(page, 'Unit', x + COL_W.unit / 2, textY, fontBold, 7.5, WHITE);
    x += COL_W.unit;

    drawRightAlignedText(page, 'Price/ Unit', x + COL_W.rate - cellPadX, textY, fontBold, 7.5, WHITE);
    x += COL_W.rate;

    drawRightAlignedText(page, 'Amount', x + COL_W.amount - cellPadX, textY, fontBold, 7.5, WHITE);

    return bottomY;
  };

  // --- PAGE 1 HEADER ---
  let page = pdfDoc.addPage([A5_WIDTH_PT, A5_HEIGHT_PT]);
  pages.push(page);
  let cursorY = A5_HEIGHT_PT - MARGIN_TOP;

  // Optional Business Name (hidden by default to match reference photograph)
  if (settings.show_business_name_on_estimate && settings.business_name.trim()) {
    drawCenteredText(
      page,
      settings.business_name.trim(),
      A5_WIDTH_PT / 2,
      cursorY - 9,
      fontBold,
      9.5,
      TEXT_MUTED
    );
    cursorY -= 14;
  }

  // Centered Heading ("Estimate")
  drawCenteredText(page, headingText, A5_WIDTH_PT / 2, cursorY - 12, fontBold, 12.5, TEXT_BLACK);
  cursorY -= 22;

  // Dark gray horizontal strip: Estimate For | Estimate Details
  const stripH = 15;
  page.drawRectangle({
    x: MARGIN_X,
    y: cursorY - stripH,
    width: CONTENT_WIDTH,
    height: stripH,
    color: DARK_GRAY_BG,
  });
  const stripTextY = cursorY - stripH + 4.5;
  page.drawText('Estimate For', {
    x: MARGIN_X + 5,
    y: stripTextY,
    size: 8,
    font: fontBold,
    color: WHITE,
  });
  drawRightAlignedText(
    page,
    'Estimate Details',
    MARGIN_X + CONTENT_WIDTH - 5,
    stripTextY,
    fontBold,
    8,
    WHITE
  );
  cursorY -= stripH + 4;

  // Party Name (left, bold) & Estimate Details (right-aligned)
  const leftMaxW = CONTENT_WIDTH * 0.56;
  const partyLines = wrapText(estimate.party_name || '—', fontBold, 8.5, leftMaxW);

  const detailLines: string[] = [];
  if (settings.show_estimate_number && estimate.estimate_number) {
    detailLines.push(`No : ${estimate.estimate_number}`);
  }
  detailLines.push(`Date : ${formattedDate}`);
  if (settings.show_day && derivedDay) {
    detailLines.push(`Day : ${derivedDay}`);
  }
  if (settings.show_time && estimate.estimate_time) {
    detailLines.push(`Time : ${estimate.estimate_time}`);
  }

  const infoLineH = 11;
  const partyStartY = cursorY - 9;
  partyLines.forEach((line, idx) => {
    page.drawText(line, {
      x: MARGIN_X + 2,
      y: partyStartY - idx * infoLineH,
      size: 8.5,
      font: fontBold,
      color: TEXT_BLACK,
    });
  });

  detailLines.forEach((line, idx) => {
    drawRightAlignedText(
      page,
      line,
      MARGIN_X + CONTENT_WIDTH - 2,
      partyStartY - idx * infoLineH,
      fontRegular,
      8,
      TEXT_MUTED
    );
  });

  const infoBlockH = Math.max(partyLines.length, detailLines.length) * infoLineH + 8;
  cursorY -= infoBlockH;

  // --- ITEMS TABLE ---
  cursorY = drawTableHeader(page, cursorY);

  const minRowBottomY = MARGIN_BOTTOM + 18;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const nameLines = wrapText(item.item_name, fontBold, rowFontSize, COL_W.name - cellPadX * 2);
    const rowH = Math.max(tableHeaderH, nameLines.length * lineHeight + cellPadY * 2);

    // Page break before row if it won't fit (never slice a row in half)
    if (cursorY - rowH < minRowBottomY) {
      page = pdfDoc.addPage([A5_WIDTH_PT, A5_HEIGHT_PT]);
      pages.push(page);
      cursorY = A5_HEIGHT_PT - MARGIN_TOP;
      cursorY = drawTableHeader(page, cursorY);
    }

    const rowBottomY = cursorY - rowH;

    // Outer row border
    page.drawRectangle({
      x: MARGIN_X,
      y: rowBottomY,
      width: CONTENT_WIDTH,
      height: rowH,
      borderColor: BORDER_GRAY,
      borderWidth: 0.5,
    });

    // Vertical column dividers
    let divX = MARGIN_X;
    for (const w of [COL_W.num, COL_W.name, COL_W.qty, COL_W.unit, COL_W.rate]) {
      divX += w;
      page.drawLine({
        start: { x: divX, y: rowBottomY },
        end: { x: divX, y: cursorY },
        thickness: 0.5,
        color: BORDER_GRAY,
      });
    }

    // Vertically center single-line cells; top-align wrapped item names
    const singleLineY = rowBottomY + (rowH - rowFontSize) / 2 + 1;
    const firstNameLineY = cursorY - cellPadY - rowFontSize + 1;

    let colX = MARGIN_X;

    // #
    page.drawText(String(i + 1), {
      x: colX + cellPadX,
      y: singleLineY,
      size: rowFontSize,
      font: fontRegular,
      color: TEXT_BLACK,
    });
    colX += COL_W.num;

    // Item name (bold, multi-line wrapped)
    nameLines.forEach((line, lIdx) => {
      page.drawText(line, {
        x: colX + cellPadX,
        y: firstNameLineY - lIdx * lineHeight,
        size: rowFontSize,
        font: fontBold,
        color: TEXT_BLACK,
      });
    });
    colX += COL_W.name;

    // Quantity
    drawRightAlignedText(
      page,
      formatQuantity(item.quantity),
      colX + COL_W.qty - cellPadX,
      singleLineY,
      fontRegular,
      rowFontSize,
      TEXT_BLACK
    );
    colX += COL_W.qty;

    // Unit
    drawCenteredText(
      page,
      item.unit || 'Nos',
      colX + COL_W.unit / 2,
      singleLineY,
      fontRegular,
      rowFontSize,
      TEXT_BLACK
    );
    colX += COL_W.unit;

    // Price / Unit
    drawRightAlignedText(
      page,
      formatINR(item.rate, { spaceAfterSymbol: true }),
      colX + COL_W.rate - cellPadX,
      singleLineY,
      fontRegular,
      rowFontSize,
      TEXT_BLACK
    );
    colX += COL_W.rate;

    // Amount
    drawRightAlignedText(
      page,
      formatINR(item.amount, { spaceAfterSymbol: true }),
      colX + COL_W.amount - cellPadX,
      singleLineY,
      fontRegular,
      rowFontSize,
      TEXT_BLACK
    );

    cursorY = rowBottomY;
  }

  // --- BOTTOM SECTION (Words on left | Amounts on right) ---
  const gap = 10;
  const leftBoxW = CONTENT_WIDTH * 0.51;
  const rightBoxW = CONTENT_WIDTH - leftBoxW - gap;
  const wordsLines = wrapText(wordsText, fontRegular, 8, leftBoxW - 6);
  const bottomBlockH = Math.max(54, 16 + wordsLines.length * 10.5 + 10);

  // Keep bottom totals together on a fresh page if they don't fit cleanly
  if (cursorY - 12 - bottomBlockH < MARGIN_BOTTOM + 12) {
    page = pdfDoc.addPage([A5_WIDTH_PT, A5_HEIGHT_PT]);
    pages.push(page);
    cursorY = A5_HEIGHT_PT - MARGIN_TOP;
  } else {
    cursorY -= 12;
  }

  const sectionHeaderH = 15;
  const leftX = MARGIN_X;
  const rightX = MARGIN_X + leftBoxW + gap;

  // Left heading bar: Estimate Amount In Words
  page.drawRectangle({
    x: leftX,
    y: cursorY - sectionHeaderH,
    width: leftBoxW,
    height: sectionHeaderH,
    color: DARK_GRAY_BG,
  });
  page.drawText('Estimate Amount In Words', {
    x: leftX + 5,
    y: cursorY - sectionHeaderH + 4.5,
    size: 8,
    font: fontBold,
    color: WHITE,
  });

  wordsLines.forEach((line, idx) => {
    page.drawText(line, {
      x: leftX + 2,
      y: cursorY - sectionHeaderH - 12 - idx * 10.5,
      size: 8,
      font: fontRegular,
      color: TEXT_BLACK,
    });
  });

  // Right heading bar: Amounts
  page.drawRectangle({
    x: rightX,
    y: cursorY - sectionHeaderH,
    width: rightBoxW,
    height: sectionHeaderH,
    color: DARK_GRAY_BG,
  });
  page.drawText('Amounts', {
    x: rightX + 5,
    y: cursorY - sectionHeaderH + 4.5,
    size: 8,
    font: fontBold,
    color: WHITE,
  });

  // Sub Total row
  const subTotalY = cursorY - sectionHeaderH - 14;
  page.drawText('Sub Total', {
    x: rightX + 4,
    y: subTotalY,
    size: 8,
    font: fontRegular,
    color: TEXT_BLACK,
  });
  drawRightAlignedText(
    page,
    formatINR(estimate.subtotal, { spaceAfterSymbol: true }),
    rightX + rightBoxW - 4,
    subTotalY,
    fontRegular,
    8,
    TEXT_BLACK
  );
  page.drawLine({
    start: { x: rightX, y: subTotalY - 4 },
    end: { x: rightX + rightBoxW, y: subTotalY - 4 },
    thickness: 0.5,
    color: BORDER_GRAY,
  });

  // Total row (bold)
  const totalY = subTotalY - 16;
  page.drawText('Total', {
    x: rightX + 4,
    y: totalY,
    size: 8.5,
    font: fontBold,
    color: TEXT_BLACK,
  });
  drawRightAlignedText(
    page,
    formatINR(estimate.total, { spaceAfterSymbol: true }),
    rightX + rightBoxW - 4,
    totalY,
    fontBold,
    8.5,
    TEXT_BLACK
  );
  page.drawLine({
    start: { x: rightX, y: totalY - 4 },
    end: { x: rightX + rightBoxW, y: totalY - 4 },
    thickness: 0.8,
    color: TEXT_BLACK,
  });

  // Discreet page numbers ONLY on multi-page estimates
  if (pages.length > 1) {
    pages.forEach((p, idx) => {
      drawCenteredText(
        p,
        `Page ${idx + 1} of ${pages.length}`,
        A5_WIDTH_PT / 2,
        12,
        fontRegular,
        7,
        TEXT_MUTED
      );
    });
  }

  return pdfDoc.save();
}

/**
 * Downloads the generated A5 PDF (works on iPhone Safari and desktop browsers).
 */
export async function downloadEstimatePdf(
  estimate: Estimate,
  settings: AppSettings = DEFAULT_APP_SETTINGS
): Promise<string> {
  const bytes = await generateEstimatePdfBytes(estimate, settings);
  const filename = buildEstimatePdfFilename(
    estimate.party_name,
    estimate.estimate_date,
    estimate.estimate_number,
    settings.pdf_filename_pattern
  );
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 4000);

  return filename;
}

/**
 * Shares the generated A5 PDF via iPhone native Share Sheet when supported,
 * falling back cleanly to a standard PDF download when unavailable.
 */
export async function shareOrDownloadEstimatePdf(
  estimate: Estimate,
  settings: AppSettings = DEFAULT_APP_SETTINGS
): Promise<'shared' | 'downloaded'> {
  const bytes = await generateEstimatePdfBytes(estimate, settings);
  const filename = buildEstimatePdfFilename(
    estimate.party_name,
    estimate.estimate_date,
    estimate.estimate_number,
    settings.pdf_filename_pattern
  );
  const file = new File([bytes as unknown as BlobPart], filename, { type: 'application/pdf' });

  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    typeof navigator.canShare === 'function' &&
    navigator.canShare({ files: [file] })
  ) {
    try {
      await navigator.share({
        title: filename.replace(/\.pdf$/i, ''),
        files: [file],
      });
      return 'shared';
    } catch (err) {
      // If user dismissed share sheet, do not force a duplicate download
      if (err instanceof Error && err.name === 'AbortError') {
        return 'shared';
      }
    }
  }

  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }, 4000);
  return 'downloaded';
}
