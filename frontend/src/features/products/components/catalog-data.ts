export type ProductRow = { product_id: string; category_id: string; name: string | null; brand: string | null; description: string | null; is_active: boolean | null };
export type VariantAttribute = { variant_attribute_id: string; attribute_id: string; attribute_name: string; value: string };
export type Variant = { product_variant_id: string; product_id: string; attributes: VariantAttribute[] };
export type Product = ProductRow & {
  variants: Variant[];
  variantState: "ready" | "inactive" | "error";
  variantError?: string;
};

type CatalogGet = <T>(path: string) => Promise<T>;

/** The backend's variant read endpoint excludes inactive parents, even when the
 * catalog includes them. Keep unavailable variant data distinct from an empty
 * variant list, and never let a single child's request hide every product. */
export async function loadProductVariants(product: ProductRow, get: CatalogGet): Promise<Product> {
  if (!product.is_active) return { ...product, variants: [], variantState: "inactive", variantError: undefined };
  try {
    const variants = await get<Omit<Variant, "attributes">[]>(`/products/${product.product_id}/variants`);
    const expanded = await Promise.all(variants.map(async variant => ({
      ...variant,
      attributes: await get<VariantAttribute[]>(`/variants/${variant.product_variant_id}/attributes`),
    })));
    return { ...product, variants: expanded, variantState: "ready", variantError: undefined };
  } catch (error) {
    return { ...product, variants: [], variantState: "error", variantError: error instanceof Error ? error.message : "Could not load variants." };
  }
}
