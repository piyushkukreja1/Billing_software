export interface InventoryItem {
  id: string;
  name: string;
  sale_price: number;
  purchase_price: number | null;
  created_at: string;
  updated_at: string;
}

export interface EstimateLineItem {
  id?: string;
  inventory_item_id: string | null;
  item_name: string;
  quantity: number;
  unit: string;
  rate: number;
  amount: number;
  is_amount_overridden: boolean;
  is_custom_item: boolean;
  display_order: number;
}

export type EstimateStatus = 'draft' | 'saved';

export interface Estimate {
  id: string;
  estimate_number: string;
  party_name: string;
  estimate_date: string; // YYYY-MM-DD
  estimate_time: string; // e.g. "01:37 PM"
  status: EstimateStatus;
  subtotal: number;
  total: number;
  created_at: string;
  updated_at: string;
  item_count?: number;
  items?: EstimateLineItem[];
}

export type AppearanceTheme = 'light' | 'dark' | 'system';

export interface AppSettings {
  id: number;
  business_name: string;
  show_business_name_on_estimate: boolean;
  default_estimate_heading: string;
  default_unit: string;
  date_format: string;
  time_format: string;
  timezone: string;
  paper_size: 'A5';
  paper_orientation: 'portrait';
  show_estimate_number: boolean;
  show_day: boolean;
  show_time: boolean;
  compact_print_spacing: boolean;
  estimate_number_prefix: string;
  pdf_filename_pattern: string;
  appearance_theme: AppearanceTheme;
  updated_at?: string;
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  id: 1,
  business_name: 'DEEPAK ELECTRONICS',
  show_business_name_on_estimate: false,
  default_estimate_heading: 'Estimate',
  default_unit: 'Nos',
  date_format: 'DD-MM-YYYY',
  time_format: '12h',
  timezone: 'Asia/Kolkata',
  paper_size: 'A5',
  paper_orientation: 'portrait',
  show_estimate_number: false,
  show_day: true,
  show_time: true,
  compact_print_spacing: false,
  estimate_number_prefix: 'EST',
  pdf_filename_pattern: 'Estimate_{PARTY}_{DATE}',
  appearance_theme: 'system',
};

export const AVAILABLE_UNITS = [
  'Nos',
  'Pcs',
  'Box',
  'Set',
  'Pair',
  'Meter',
  'Kg',
] as const;

export interface ParsedImportRow {
  rowNumber: number; // Original 1-based Excel/CSV row number
  name: string;
  sale_price: number;
  purchase_price: number | null;
}

export interface InvalidImportRow {
  rowNumber: number;
  rawName: string;
  rawSalePrice: string;
  rawPurchasePrice: string;
  reason: string;
}

export interface DuplicateImportRow {
  rowNumber: number;
  name: string;
  sale_price: number;
  source: 'file' | 'database';
}

export interface ImportSummaryReport {
  mode: 'add' | 'replace';
  totalRowsProcessed: number;
  itemsAdded: number;
  itemsDeleted?: number;
  duplicatesSkipped: number;
  invalidRowsSkipped: number;
  failedRows: number;
  errorMessage?: string;
}
