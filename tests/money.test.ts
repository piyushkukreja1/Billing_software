import { describe, expect, it } from 'vitest';
import {
  amountToIndianWords,
  calculateLineAmount,
  formatIndianNumber,
  formatINR,
  sumAmounts,
} from '@/lib/money';

describe('Decimal-safe Indian currency calculations', () => {
  it('reproduces the exact reference photograph items and totals ₹10,710', () => {
    const referenceItems = [
      { name: 'TOYOTONE 70+70 CLASS D BOARD', qty: 5, rate: 500, expected: 2500 },
      { name: 'PAYAL CLASS D BT', qty: 5, rate: 140, expected: 700 },
      { name: '10"PARAS WOOFER 2026', qty: 6, rate: 535, expected: 3210 },
      { name: '102 MILLIIENIM TWEETER 2026', qty: 20, rate: 70, expected: 1400 },
      { name: 'PAYAL BT 2026.', qty: 5, rate: 80, expected: 400 },
      { name: '1313 CABINET QC 2026', qty: 5, rate: 150, expected: 750 },
      { name: '10K DUAL VC DZAL', qty: 100, rate: 8, expected: 800 },
      { name: 'YELLOW PF 2.2/250volt', qty: 50, rate: 12.5, expected: 625 },
      { name: '3500MA BATTERY JETRON', qty: 5, rate: 65, expected: 325 },
    ];

    const lineAmounts = referenceItems.map((item) => {
      const amt = calculateLineAmount(item.qty, item.rate);
      expect(amt).toBe(item.expected);
      return amt;
    });

    const total = sumAmounts(lineAmounts);
    expect(total).toBe(10710);
    expect(formatINR(total)).toBe('₹10,710');
    expect(amountToIndianWords(total)).toBe('Ten Thousand Seven Hundred Ten Rupees Only');
  });

  it('avoids JavaScript floating-point drift on decimal rates and quantities', () => {
    expect(calculateLineAmount(3, 0.1)).toBe(0.3);
    expect(calculateLineAmount(50, 12.5)).toBe(625);
    expect(calculateLineAmount(2.5, 19.99)).toBe(49.98);
    expect(sumAmounts([0.1, 0.2])).toBe(0.3);
  });

  it('formats Indian numbers with lakh and crore grouping', () => {
    expect(formatIndianNumber(700)).toBe('700');
    expect(formatIndianNumber(10710)).toBe('10,710');
    expect(formatIndianNumber(125000)).toBe('1,25,000');
    expect(formatIndianNumber(12500000.5)).toBe('1,25,00,000.5');
    expect(formatINR(125000)).toBe('₹1,25,000');
  });

  it('converts amounts with rupees and paise into Indian English words', () => {
    expect(amountToIndianWords(0)).toBe('Zero Rupees Only');
    expect(amountToIndianWords(1)).toBe('One Rupee Only');
    expect(amountToIndianWords(125000)).toBe('One Lakh Twenty Five Thousand Rupees Only');
    expect(amountToIndianWords(10710.5)).toBe(
      'Ten Thousand Seven Hundred Ten Rupees and Fifty Paise Only'
    );
    expect(amountToIndianWords(0.75)).toBe('Seventy Five Paise Only');
  });
});
