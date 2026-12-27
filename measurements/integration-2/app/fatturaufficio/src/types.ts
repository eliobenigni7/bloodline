/** Numbering series. Each one has its own progressive numbers in the VAT register. */
export const SERIES = {
  AT: 'technical assistance: work done at the client\'s premises',
  BN: 'counter sales in the shop',
} as const;

/** Nature of the work. Guarantee repairs are not billed to the client, so they have no code. */
export const WORK_KINDS = {
  MO: 'ordinary maintenance, planned',
  MS: 'extraordinary maintenance, i.e. repairs of faults',
  NI: 'new system installed',
} as const;

export const VAT_CODES = {
  V22: { rate: 22, label: 'standard rate' },
  V10: { rate: 10, label: 'reduced rate for work on dwellings' },
  N6: { rate: 0, label: 'reverse charge, VAT owed by the client' },
} as const;

export type Series = keyof typeof SERIES;
export type WorkKind = keyof typeof WORK_KINDS;
export type VatCode = keyof typeof VAT_CODES;

export interface BillTo {
  /** Surname first, then first name, as in the tax register: "Bianchi Anna". */
  holder: string;
  /** Italian personal tax code, 16 characters. */
  taxCode?: string;
  /** Seven-character SDI address for the electronic invoice. Without it the invoice goes to the client's tax drawer. */
  sdiCode?: string;
  /** Billing address: street and number, "Via Roma 12". */
  addressLine: string;
  zip: string;
  city: string;
}

export interface Labour {
  /** Whole minutes to bill, pauses already taken out. */
  minutes: number;
  /** Price of one hour in euro cents, VAT excluded. */
  hourlyRateCents: number;
}

export interface MaterialRow {
  article: string;
  description: string;
  /** Up to 3 decimals. */
  quantity: number;
  /** Euro cents for one unit, VAT excluded, before the discount. */
  unitPriceCents: number;
  /** Whole percentage, 0-100. */
  discountPercent?: number;
}

/** Body of POST /invoice-drafts. */
export interface InvoiceDraftInput {
  series: Series;
  /** Number of the document that proves the work, quoted on the invoice. */
  supportingDoc: string;
  /** The client's own purchase order, if there is one. */
  clientOrder?: string;
  workKind: WorkKind;
  /** Day the work was finished, YYYY-MM-DD, Italian calendar. */
  performedOn: string;
  /** Last day for payment, YYYY-MM-DD. */
  payBy: string;
  vatCode: VatCode;
  billTo: BillTo;
  labour: Labour;
  /** Call-out charge in euro cents, VAT excluded; 0 when not charged. */
  callOutCents: number;
  /** Materials used; empty when only labour is billed. */
  materials: MaterialRow[];
  /** Control total in euro cents, VAT excluded: labour + call-out + materials after discounts. */
  taxableCents: number;
}

export interface InvoiceDraft extends InvoiceDraftInput {
  id: number;
  status: 'draft';
  vatCents: number;
  receivedAt: string;
}
