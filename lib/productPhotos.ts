/**
 * Bottle/bag photos of the farm's products, so a worker who can't read the name can match the
 * picture on screen to the shelf (farm request, Dec 2026).
 *
 * Source: the farm's register sheet (photos of their own shelf, Dec 2026).
 * The files live in `public/products/<product_id>.jpg` (fit in 600×800, ~55 KB each). They're static
 * files rather than a DB column so a new batch of photos is just a deploy — no prod migrate.
 * Add a file, then its line here; `tests/unit/productPhotos.test.ts` checks every entry's
 * file exists and its key is a real product.
 */
export const PRODUCT_PHOTOS: Readonly<Record<string, string>> = {
  R1: "/products/R1.jpg",
  R2: "/products/R2.jpg",
  R3: "/products/R3.jpg",
  R4: "/products/R4.jpg",
  R5: "/products/R5.jpg",
  R6: "/products/R6.jpg",
  R7: "/products/R7.jpg",
  R8: "/products/R8.jpg",
  R9: "/products/R9.jpg",
  R10: "/products/R10.jpg",
  R11: "/products/R11.jpg",
  R12: "/products/R12.jpg",
  R13: "/products/R13.jpg",
  R14: "/products/R14.jpg",
  R15: "/products/R15.jpg",
  R16: "/products/R16.jpg",
  R17: "/products/R17.jpg",
  R18: "/products/R18.jpg",
  R19: "/products/R19.jpg",
  R20: "/products/R20.jpg",
  R21: "/products/R21.jpg",
  R22: "/products/R22.jpg",
  R23: "/products/R23.jpg",
  R24: "/products/R24.jpg",
  R25: "/products/R25.jpg",
  R26: "/products/R26.jpg",
  R27: "/products/R27.jpg",
  R28: "/products/R28.jpg",
  R29: "/products/R29.jpg",
  R30: "/products/R30.jpg",
  R31: "/products/R31.jpg",
  R32: "/products/R32.jpg",
  R33: "/products/R33.jpg",
  R34: "/products/R34.jpg",
  R35: "/products/R35.jpg",
  R36: "/products/R36.jpg",
  R37: "/products/R37.jpg",
  R38: "/products/R38.jpg",
  R39: "/products/R39.jpg",
  R40: "/products/R40.jpg",
  R41: "/products/R41.jpg",
  R42: "/products/R42.jpg",
  R43: "/products/R43.jpg",
  R44: "/products/R44.jpg",
  R45: "/products/R45.jpg",
  R46: "/products/R46.jpg",
  R47: "/products/R47.jpg",
  R48: "/products/R48.jpg",
  R49: "/products/R49.jpg",
  R50: "/products/R50.jpg",
  R51: "/products/R51.jpg",
  R52: "/products/R52.jpg",
  R53: "/products/R53.jpg",
  R54: "/products/R54.jpg",
  R55: "/products/R55.jpg",
  R56: "/products/R56.jpg",
  R57: "/products/R57.jpg",
  R58: "/products/R58.jpg",
};

export function productPhoto(productId: string): string | undefined {
  return PRODUCT_PHOTOS[productId];
}
