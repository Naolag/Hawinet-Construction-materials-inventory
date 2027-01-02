export type CategoryNode = {
  category_id: string;
  name: string;
  parent_category_id: string | null;
};

/** Root-to-leaf path, or null for a missing/inconsistent hierarchy. */
export function categoryPath(categories: CategoryNode[], id: string): CategoryNode[] | null {
  const byId = new Map(categories.map(c => [c.category_id, c]));
  const visited = new Set<string>();
  const path: CategoryNode[] = [];
  let node = byId.get(id);
  while (node) {
    if (visited.has(node.category_id)) return null;
    visited.add(node.category_id);
    path.unshift(node);
    if (!node.parent_category_id) return path;
    node = byId.get(node.parent_category_id);
  }
  return null;
}

export function rootCategoryId(categories: CategoryNode[], id: string): string | null {
  return categoryPath(categories, id)?.[0]?.category_id ?? null;
}

export function categoryLabel(categories: CategoryNode[], id: string): string {
  return categoryPath(categories, id)?.map(c => c.name).join(" / ")
    ?? categories.find(c => c.category_id === id)?.name
    ?? "Unavailable category";
}

export function isCategoryWithin(categories: CategoryNode[], id: string, ancestorId: string): boolean {
  return categoryPath(categories, id)?.some(c => c.category_id === ancestorId) ?? id === ancestorId;
}

export function orderedCategories<T extends CategoryNode>(categories: T[]): T[] {
  const children = new Map<string | null,T[]>();
  for (const c of categories) {
    const parent = c.parent_category_id ?? null;
    const siblings = children.get(parent) ?? [];
    siblings.push(c);
    children.set(parent,siblings);
  }
  for (const siblings of children.values()) siblings.sort((a,b)=>a.name.localeCompare(b.name));
  const visited = new Set<string>();
  const result: T[] = [];
  const visit = (c:T) => {
    if (visited.has(c.category_id)) return;
    visited.add(c.category_id);
    result.push(c);
    for (const child of children.get(c.category_id) ?? []) visit(child);
  };
  for (const c of children.get(null) ?? []) visit(c);
  // Keep malformed legacy records visible rather than silently dropping them.
  for (const c of categories) visit(c);
  return result;
}

export function subcategoriesFor<T extends CategoryNode>(categories: T[], rootId: string): T[] {
  return orderedCategories(categories).filter(c => c.category_id !== rootId && rootCategoryId(categories, c.category_id) === rootId);
}
