'use client';

import React from 'react';
import { AppSettings, DEFAULT_APP_SETTINGS, Estimate } from '@/lib/types';
import { amountToIndianWords, formatINR, formatQuantity } from '@/lib/money';
import { formatDateDDMMYYYY, getDayOfWeekFromISO } from '@/lib/date';

interface A5EstimateSheetProps {
  estimate: Estimate;
  settings?: AppSettings;
}

/**
 * Exact visual layout of the A5 Portrait wholesale estimate matching the reference photograph.
 * Always renders with white paper background and black/gray monochrome typography regardless of app theme.
 */
export function A5EstimateSheet({
  estimate,
  settings = DEFAULT_APP_SETTINGS,
}: A5EstimateSheetProps) {
  const items = estimate.items ?? [];
  const heading = settings.default_estimate_heading || 'Estimate';
  const formattedDate = formatDateDDMMYYYY(estimate.estimate_date);
  const derivedDay = getDayOfWeekFromISO(estimate.estimate_date);
  const amountWords = amountToIndianWords(estimate.total);
  const compact = settings.compact_print_spacing;

  return (
    <div
      className="print-only-sheet mx-auto w-full bg-white text-[#141414] shadow-md ring-1 ring-slate-300"
      style={{
        maxWidth: '559px', // 148mm at 96dpi
        minHeight: '793px', // 210mm at 96dpi (keeps natural A5 white space at bottom)
        padding: compact ? '22px 24px' : '28px 30px',
        fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, sans-serif',
      }}
    >
      {/* Optional Business Name (hidden by default to match reference photograph) */}
      {settings.show_business_name_on_estimate && settings.business_name.trim() && (
        <div className="mb-1 text-center text-[11px] font-bold uppercase tracking-wide text-[#333333]">
          {settings.business_name}
        </div>
      )}

      {/* Centered Heading */}
      <h1 className="mb-3 text-center text-[16px] font-bold tracking-tight text-[#141414]">
        {heading}
      </h1>

      {/* Dark Gray Header Strip: Estimate For | Estimate Details */}
      <div className="flex items-center justify-between bg-[#5e5e5e] px-2 py-1 text-[10.5px] font-bold text-white">
        <span>Estimate For</span>
        <span>Estimate Details</span>
      </div>

      {/* Party Name & Date/Day/Time */}
      <div className="mb-3 mt-1.5 flex items-start justify-between gap-4 px-0.5">
        <div className="max-w-[58%] break-words text-[11.5px] font-bold leading-snug text-[#141414]">
          {estimate.party_name || '—'}
        </div>
        <div className="shrink-0 text-right text-[10.5px] leading-snug text-[#2b2b2b]">
          {settings.show_estimate_number && estimate.estimate_number && (
            <div>No : {estimate.estimate_number}</div>
          )}
          <div>Date : {formattedDate}</div>
          {settings.show_day && derivedDay && <div>Day : {derivedDay}</div>}
          {settings.show_time && estimate.estimate_time && (
            <div>Time : {estimate.estimate_time}</div>
          )}
        </div>
      </div>

      {/* Bordered Item Table */}
      <table className="w-full border-collapse text-[10.5px]">
        <thead>
          <tr className="bg-[#5e5e5e] text-white">
            <th className="w-[6%] whitespace-nowrap border border-[#8c8c8c] px-1 py-1 text-left font-bold">#</th>
            <th className="w-[35%] whitespace-nowrap border border-[#8c8c8c] px-1.5 py-1 text-left font-bold">
              Item name
            </th>
            <th className="w-[17%] whitespace-nowrap border border-[#8c8c8c] px-1 py-1 text-right font-bold">
              Quantity
            </th>
            <th className="w-[10%] whitespace-nowrap border border-[#8c8c8c] px-1 py-1 text-center font-bold">
              Unit
            </th>
            <th className="w-[16%] whitespace-nowrap border border-[#8c8c8c] px-1 py-1 text-right font-bold">
              Price/ Unit
            </th>
            <th className="w-[16%] whitespace-nowrap border border-[#8c8c8c] px-1 py-1 text-right font-bold">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, idx) => (
            <tr key={item.id ?? `${idx}-${item.item_name}`}>
              <td
                className={`border border-[#8c8c8c] px-1.5 ${
                  compact ? 'py-1' : 'py-1.5'
                } align-middle text-[#141414]`}
              >
                {idx + 1}
              </td>
              <td
                className={`break-words border border-[#8c8c8c] px-1.5 ${
                  compact ? 'py-1' : 'py-1.5'
                } align-middle font-semibold leading-tight text-[#141414]`}
              >
                {item.item_name}
              </td>
              <td
                className={`border border-[#8c8c8c] px-1.5 ${
                  compact ? 'py-1' : 'py-1.5'
                } text-right align-middle tabular-nums`}
              >
                {formatQuantity(item.quantity)}
              </td>
              <td
                className={`border border-[#8c8c8c] px-1 ${
                  compact ? 'py-1' : 'py-1.5'
                } text-center align-middle`}
              >
                {item.unit || 'Nos'}
              </td>
              <td
                className={`whitespace-nowrap border border-[#8c8c8c] px-1.5 ${
                  compact ? 'py-1' : 'py-1.5'
                } text-right align-middle tabular-nums`}
              >
                {formatINR(item.rate, { spaceAfterSymbol: true })}
              </td>
              <td
                className={`whitespace-nowrap border border-[#8c8c8c] px-1.5 ${
                  compact ? 'py-1' : 'py-1.5'
                } text-right align-middle tabular-nums`}
              >
                {formatINR(item.amount, { spaceAfterSymbol: true })}
              </td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td
                colSpan={6}
                className="border border-[#8c8c8c] px-2 py-4 text-center text-[#666666]"
              >
                No items added yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* Bottom Section: Estimate Amount In Words | Amounts */}
      <div className="estimate-bottom-section mt-3 grid grid-cols-2 gap-3">
        <div>
          <div className="bg-[#5e5e5e] px-2 py-1 text-[10.5px] font-bold text-white">
            Estimate Amount In Words
          </div>
          <p className="mt-1.5 px-0.5 text-[10.5px] leading-snug text-[#141414]">
            {amountWords}
          </p>
        </div>

        <div>
          <div className="bg-[#5e5e5e] px-2 py-1 text-[10.5px] font-bold text-white">
            Amounts
          </div>
          <div className="flex items-center justify-between border-b border-[#8c8c8c] px-1 py-1.5 text-[10.5px]">
            <span>Sub Total</span>
            <span className="tabular-nums">
              {formatINR(estimate.subtotal, { spaceAfterSymbol: true })}
            </span>
          </div>
          <div className="flex items-center justify-between border-b border-[#141414] px-1 py-1.5 text-[11px] font-bold">
            <span>Total</span>
            <span className="tabular-nums">
              {formatINR(estimate.total, { spaceAfterSymbol: true })}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
