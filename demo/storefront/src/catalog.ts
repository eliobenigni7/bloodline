import type { CountryCode, DeliveryMethod } from './types.ts';

export interface Product {
  id: string;
  sku: string;
  title: string;
  priceCents: number;
  weightGrams: number;
}

const products: Product[] = [
  { id: 'prod_7kq2', sku: 'CAF-ARA-250', title: 'Caffè Arabica in grani 250 g', priceCents: 890, weightGrams: 268 },
  { id: 'prod_9xw4', sku: 'CAF-MIS-1000', title: 'Miscela Levante in grani 1 kg', priceCents: 2790, weightGrams: 1040 },
  { id: 'prod_3hd8', sku: 'TAZ-GRE-02', title: 'Tazza in gres, blu notte', priceCents: 1999, weightGrams: 335 },
  { id: 'prod_1mv5', sku: 'MOK-ALU-3', title: 'Moka in alluminio 3 tazze', priceCents: 3450, weightGrams: 615 },
  { id: 'prod_6tr1', sku: 'TOV-LIN-180', title: 'Tovaglia in lino 180x140', priceCents: 7900, weightGrams: 720 },
  { id: 'prod_4bn9', sku: 'CUC-OLI-30', title: "Cucchiaio in legno d'ulivo 30 cm", priceCents: 1110, weightGrams: 70 },
  { id: 'prod_2pc6', sku: 'PEN-GHI-28', title: 'Padella in ghisa 28 cm', priceCents: 6405, weightGrams: 2905 },
];

const bySku = new Map(products.map((p) => [p.sku, p]));

export const findProduct = (sku: string): Product | undefined => bySku.get(sku);

const discountPercent: Record<string, number> = { BENVENUTO10: 10, NATALE15: 15 };

export const findDiscount = (code: string): number | undefined => discountPercent[code];

const FREE_STANDARD_FROM_CENTS = 8000;

export function deliveryFee(method: DeliveryMethod, country: CountryCode, goodsCents: number): number {
  if (method === 'pickup') return 0;
  if (country === 'CH') return method === 'express' ? 2990 : 1990;
  if (method === 'express') return 1290;
  return goodsCents >= FREE_STANDARD_FROM_CENTS ? 0 : 590;
}
