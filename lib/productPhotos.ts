/**
 * Bottle/bag photos of the farm's products, so a worker who can't read the name can match the
 * picture on screen to the shelf (farm request, Dec 2026).
 *
 * The files live in `public/products/<product_id>.jpg` (resized to ~800 px). They're static
 * files rather than a DB column so a new batch of photos is just a deploy — no prod migrate.
 * Add a file, then its line here; `tests/unit/productPhotos.test.ts` checks every entry's
 * file exists and its key is a real product.
 */
export const PRODUCT_PHOTOS: Readonly<Record<string, string>> = {
};

export function productPhoto(productId: string): string | undefined {
  return PRODUCT_PHOTOS[productId];
}
