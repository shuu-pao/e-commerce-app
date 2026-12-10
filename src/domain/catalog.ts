// What the public catalog shows of a product (round 10, 2026-12-10). A product shows when its
// "Show in catalog" switch is on; each colour can be hidden on its own (sold out or not ready
// yet), and a product whose colours are all hidden drops out. The database applies the same rules
// in public.catalog(); keep the two in step.

interface Shown {
  showInCatalog?: boolean;
  variants: { name: string; hiddenInCatalog?: boolean }[];
}

/** The colours customers see. */
export function catalogColours<V extends { hiddenInCatalog?: boolean }>(variants: V[]): V[] {
  return variants.filter((v) => !v.hiddenInCatalog);
}

/** The names of the colours hidden from customers, for "Hidden: Pink" on the Products list. */
export function hiddenColourNames(product: Shown): string[] {
  return product.variants.filter((v) => v.hiddenInCatalog).map((v) => v.name);
}

/** Whether customers see the product at all. */
export function inCatalog(product: Shown): boolean {
  return !!product.showInCatalog && catalogColours(product.variants).length > 0;
}
