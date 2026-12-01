/**
 * Decimal-safe Indian currency calculations and formatting.
 * Uses integer scaled arithmetic (paise / milli-units) to prevent IEEE-754 float drift.
 */

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function roundQuantity(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

/**
 * Decimal-safe calculation of Quantity * Rate rounded to 2 decimal places (paise).
 */
export function calculateLineAmount(quantity: number, rate: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(rate)) return 0;
  const qtyMilli = Math.round(quantity * 1000); // 3 decimal places
  const ratePaise = Math.round(rate * 100); // 2 decimal places
  // Product is scaled by 100,000 -> divide by 1,000 to get paise, then round
  const amountPaise = Math.round((qtyMilli * ratePaise) / 1000);
  return amountPaise / 100;
}

/**
 * Decimal-safe sum of monetary amounts using integer paise.
 */
export function sumAmounts(amounts: number[]): number {
  let totalPaise = 0;
  for (const amt of amounts) {
    if (Number.isFinite(amt)) {
      totalPaise += Math.round(amt * 100);
    }
  }
  return totalPaise / 100;
}

/**
 * Formats a number using the Indian numbering system (e.g., 10710 -> "10,710", 125000 -> "1,25,000").
 * Preserves decimals only when non-zero (up to 2 decimal places) unless forceDecimals is true.
 */
export function formatIndianNumber(value: number, forceDecimals = false): string {
  const safe = roundMoney(value);
  const isNeg = safe < 0;
  const abs = Math.abs(safe);

  const fixed = abs.toFixed(2);
  const [intPart, decPart] = fixed.split('.');

  // Indian grouping: last 3 digits, then groups of 2
  let grouped = intPart;
  if (intPart.length > 3) {
    const lastThree = intPart.slice(-3);
    const rest = intPart.slice(0, -3);
    const formattedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${formattedRest},${lastThree}`;
  }

  let decimalSuffix = '';
  if (forceDecimals) {
    decimalSuffix = `.${decPart}`;
  } else if (decPart !== '00') {
    decimalSuffix = `.${decPart.replace(/0+$/, '')}`;
  }

  return `${isNeg ? '-' : ''}${grouped}${decimalSuffix}`;
}

/**
 * Formats currency with the Indian Rupee symbol: e.g. "₹10,710" or "₹ 10,710"
 */
export function formatINR(value: number, options?: { spaceAfterSymbol?: boolean; forceDecimals?: boolean }): string {
  const space = options?.spaceAfterSymbol ? ' ' : '';
  return `₹${space}${formatIndianNumber(value, options?.forceDecimals ?? false)}`;
}

/**
 * Formats quantities cleanly (e.g. 5 -> "5", 2.5 -> "2.5", 1.25 -> "1.25")
 */
export function formatQuantity(value: number): string {
  const safe = roundQuantity(value);
  return Number.isInteger(safe) ? String(safe) : String(safe);
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];

const TENS = [
  '',
  '',
  'Twenty',
  'Thirty',
  'Forty',
  'Fifty',
  'Sixty',
  'Seventy',
  'Eighty',
  'Ninety',
];

function twoDigitsToWords(n: number): string {
  if (n === 0) return '';
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o === 0 ? TENS[t] : `${TENS[t]} ${ONES[o]}`;
}

function threeDigitsToWords(n: number): string {
  if (n === 0) return '';
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h === 0) return twoDigitsToWords(rem);
  if (rem === 0) return `${ONES[h]} Hundred`;
  return `${ONES[h]} Hundred ${twoDigitsToWords(rem)}`;
}

function integerToIndianWords(num: number): string {
  if (num === 0) return 'Zero';
  if (num < 0) return `Minus ${integerToIndianWords(Math.abs(num))}`;

  const parts: string[] = [];

  const arab = Math.floor(num / 1_000_000_000);
  num %= 1_000_000_000;
  if (arab > 0) {
    parts.push(`${integerToIndianWords(arab)} Arab`);
  }

  const crore = Math.floor(num / 10_000_000);
  num %= 10_000_000;
  if (crore > 0) {
    parts.push(`${twoDigitsToWords(crore)} Crore`);
  }

  const lakh = Math.floor(num / 100_000);
  num %= 100_000;
  if (lakh > 0) {
    parts.push(`${twoDigitsToWords(lakh)} Lakh`);
  }

  const thousand = Math.floor(num / 1_000);
  num %= 1_000;
  if (thousand > 0) {
    parts.push(`${twoDigitsToWords(thousand)} Thousand`);
  }

  if (num > 0) {
    parts.push(threeDigitsToWords(num));
  }

  return parts.join(' ').trim();
}

/**
 * Converts an INR amount into English words using the Indian numbering system.
 * Example: 10710 -> "Ten Thousand Seven Hundred Ten Rupees Only"
 * Example: 10710.50 -> "Ten Thousand Seven Hundred Ten Rupees and Fifty Paise Only"
 */
export function amountToIndianWords(amount: number): string {
  const safe = Math.max(0, roundMoney(amount));
  const totalPaise = Math.round(safe * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;

  if (rupees === 0 && paise === 0) {
    return 'Zero Rupees Only';
  }

  const rupeeLabel = rupees === 1 ? 'Rupee' : 'Rupees';
  const paiseLabel = paise === 1 ? 'Paisa' : 'Paise';

  if (rupees > 0 && paise === 0) {
    return `${integerToIndianWords(rupees)} ${rupeeLabel} Only`;
  }

  if (rupees === 0 && paise > 0) {
    return `${twoDigitsToWords(paise)} ${paiseLabel} Only`;
  }

  return `${integerToIndianWords(rupees)} ${rupeeLabel} and ${twoDigitsToWords(paise)} ${paiseLabel} Only`;
}
