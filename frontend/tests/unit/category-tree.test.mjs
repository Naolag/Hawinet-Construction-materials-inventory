import assert from "node:assert/strict";
import { test } from "node:test";
import { categoryPath, rootCategoryId, categoryLabel, isCategoryWithin, orderedCategories, subcategoriesFor } from "../../src/features/categories/category-tree.ts";

const categories = [
  { category_id:"white",name:"White cement",parent_category_id:"cement" },
  { category_id:"ppr",name:"PPR",parent_category_id:null },
  { category_id:"cement",name:"Cement",parent_category_id:null },
  { category_id:"fine",name:"Fine grade",parent_category_id:"white" },
];
test("root and nested category paths and labels",()=>{
  assert.equal(rootCategoryId(categories,"cement"),"cement");
  assert.equal(rootCategoryId(categories,"fine"),"cement");
  assert.deepEqual(categoryPath(categories,"fine").map(c=>c.category_id),["cement","white","fine"]);
  assert.equal(categoryLabel(categories,"fine"),"Cement / White cement / Fine grade");
});
test("subcategories and filtering are restricted to the chosen root",()=>{
  assert.deepEqual(subcategoriesFor(categories,"cement").map(c=>c.category_id),["white","fine"]);
  assert.deepEqual(subcategoriesFor(categories,"ppr"),[]);
  assert.equal(isCategoryWithin(categories,"fine","cement"),true);
  assert.equal(isCategoryWithin(categories,"ppr","cement"),false);
  assert.equal(isCategoryWithin(categories,"cement","white"),false);
  assert.equal(orderedCategories(categories)[0].category_id,"cement");
});
test("broken or circular hierarchy does not resolve to a root",()=>{
  assert.equal(categoryPath([{category_id:"x",name:"X",parent_category_id:"missing"}],"x"),null);
  assert.equal(categoryPath([{category_id:"x",name:"X",parent_category_id:"x"}],"x"),null);
});
