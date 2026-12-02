// Copied from OpenKuasa (https://github.com/OpenKuasa/OpenKuasa),
// src/screens/finance/products.tsx at 316dd985fb6f4c0f377722c09985c3df4ff35434.
// Licensed under AGPL-3.0-only; see LICENSE and NOTICE.
// Modified for PTMO CRM on 2026-11-16: use the guarded CRM account context and sales actions; omit sample data, AI notes, FX lookup and e-Invoice.

import type { FinanceWriteContext } from '@/lib/openkuasa/finance/result';
import {
  createProductAction,
  deleteProductAction,
  setProductActiveAction,
  updateProductAction,
} from '@/app/(dashboard)/preview/openkuasa/sales/actions';
import { type ProductActions, ProductsView } from '@/components/openkuasa/finance/products-view';
import { listProducts, productsView } from '@/lib/openkuasa/finance/products';

const ACTIONS: ProductActions = {
  create: createProductAction,
  update: updateProductAction,
  setActive: setProductActiveAction,
  remove: deleteProductAction,
};

export default async function ProductsScreen({ ctx }: { ctx: FinanceWriteContext }) {
  const products = await listProducts(ctx);
  const canEdit = true;
  return <ProductsView view={productsView(products)} actions={canEdit ? ACTIONS : undefined} />;
}
