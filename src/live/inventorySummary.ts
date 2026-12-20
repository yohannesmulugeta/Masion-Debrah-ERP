import type { Tables } from '../types/database.generated';

type Product = Tables<'products'>;
type Balance = Tables<'stock_balances'>;

export type ProductStock = {
  product: Product;
  byArea: Map<string, Balance>;
  onHand: number;
  reserved: number;
  available: number;
  damaged: number;
  quarantine: number;
};

export function summarizeProductStock(products: Product[], balances: Balance[], locationId = 'all'): ProductStock[] {
  const byProduct = new Map<string, Balance[]>();
  for (const balance of balances) {
    if (locationId !== 'all' && balance.location_id !== locationId) continue;
    const rows = byProduct.get(balance.product_id) ?? [];
    rows.push(balance);
    byProduct.set(balance.product_id, rows);
  }
  return products.map((product) => {
    const rows = byProduct.get(product.id) ?? [];
    const onHand = rows.reduce((total, row) => total + row.sellable_on_hand, 0);
    const reserved = rows.reduce((total, row) => total + row.active_reserved, 0);
    return {
      product,
      byArea: new Map(rows.map((row) => [row.location_id, row])),
      onHand,
      reserved,
      available: onHand - reserved,
      damaged: rows.reduce((total, row) => total + row.damaged_count, 0),
      quarantine: rows.reduce((total, row) => total + row.quarantine_count, 0),
    };
  });
}
