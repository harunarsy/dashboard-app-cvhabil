const express = require('express');
const { normalizeExpiry, normalizeExpiryEdit } = require('../utils/expiry');
const router = express.Router();
const crypto = require('crypto');
const pool = require('../config/database');
const auth = require('../middleware/auth');
const uom = require('../utils/uom');
const tax = require('../utils/tax');
const { seedProductAlias } = require('../utils/productAliases');
const formDrafts = require('../utils/formDrafts');
const { sendServerError } = require('../utils/serverError');
const {
  buildInvoiceDelta,
  generatedLineKey,
  hashJson,
  legacyLineKey,
  normalizeDate,
  normalizeLineKey,
  normalizeProductId,
  normalizeText,
  sameNumber,
  toNumber: deltaNumber,
} = require('../utils/invoiceDelta');
const roleGuard = require('../middleware/roleGuard');

// Helper: log audit
const logAudit = async (invoiceId, invoiceNumber, action, snapshot, note = '') => {
  try {
    await pool.query(
      `INSERT INTO invoice_audit_log (invoice_id, invoice_number, action, snapshot, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [invoiceId, invoiceNumber, action, JSON.stringify(snapshot), note]
    );
  } catch (e) { console.error('Audit log error:', e.message); }
};

const getDraftOwnerId = (req) => String(req.user?.id || '');

const normalizeProductName = (name = '') => String(name).trim().toLowerCase();
const toNumber = (value) => {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};
const toDateOnly = (value) => {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    // pg parses DATE columns as Date at LOCAL midnight; use local parts so the
    // YYYY-MM-DD matches the string sent from the client regardless of server TZ.
    const y = value.getFullYear();
    const m = String(value.getMonth() + 1).padStart(2, '0');
    const d = String(value.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  return String(value).slice(0, 10);
};
const prorateSourceQty = (sourceQty, fullBaseQty, stockedBaseQty) => {
  const source = toNumber(sourceQty) || toNumber(fullBaseQty);
  const full = toNumber(fullBaseQty);
  const stocked = toNumber(stockedBaseQty);
  if (!full || stocked >= full) return source;
  return Number(((source * stocked) / full).toFixed(4));
};

// Hasilnya SELALU harga per base unit (pcs) — itu satuan yang dipakai
// inventory_batches.hna & product_master.hna.
// hna_after_cod / hna_baru = nominal TOTAL baris → dibagi qty base sudah per pcs.
// hna_per_item / hna = harga per SATUAN YANG DIKETIK operator (bisa karton), jadi
// wajib dinormalisasi lewat pricePerBase. Tanpa ini batch.hna kesimpan per-karton
// dan Nota menarik HPP pack_size kali lipat (bug Omela Foaming, v1.65.2).
const effectiveHna = (item, qtyBase, product = null) => {
  const qty = toNumber(qtyBase) || toNumber(item.quantity) || 1;
  if (toNumber(item.hna_after_cod) > 0) return toNumber(item.hna_after_cod) / qty;
  if (toNumber(item.hna_per_item) > 0) return uom.pricePerBase(toNumber(item.hna_per_item), item.unit, product);
  if (toNumber(item.hna_baru) > 0) return toNumber(item.hna_baru) / qty;
  return uom.pricePerBase(toNumber(item.hna) || 0, item.unit, product);
};

const resolveProductByIdOrName = async (client, item = {}) => {
  const numericProductId = Number.parseInt(item.product_id, 10);
  if (Number.isFinite(numericProductId) && numericProductId > 0) {
    const { rows: [product] } = await client.query(
      `SELECT id, name, hna, base_unit, pack_unit, pack_size, is_active
       FROM product_master
       WHERE id = $1 AND is_active = TRUE
       LIMIT 1`,
      [numericProductId]
    );
    if (product) return { product, source: 'id' };
  }

  const normalizedName = normalizeProductName(item.product_name);
  if (!normalizedName) return { product: null, source: null, ambiguous: false };

  const { rows } = await client.query(
    `SELECT id, name, hna, base_unit, pack_unit, pack_size, is_active
     FROM product_master
     WHERE LOWER(TRIM(name)) = $1 AND is_active = TRUE
     ORDER BY id ASC`,
    [normalizedName]
  );

  if (rows.length === 1) {
    return { product: rows[0], source: 'name' };
  }
  if (rows.length > 1) {
    return { product: null, source: 'name', ambiguous: true };
  }

  // v1.22.2: fallback alias — nama distributor lama tetap ketemu produk yang benar
  const { rows: aliasRows } = await client.query(
    `SELECT pm.id, pm.name, pm.hna, pm.base_unit, pm.pack_unit, pm.pack_size, pm.is_active
     FROM product_aliases pa
     JOIN product_master pm ON pm.id = pa.product_id AND pm.is_active = TRUE
     WHERE LOWER(TRIM(pa.alias_name)) = $1
     LIMIT 1`,
    [normalizedName]
  );
  if (aliasRows.length === 1) {
    return { product: aliasRows[0], source: 'alias' };
  }
  return { product: null, source: null, ambiguous: false };
};

const loadProductLookupForItems = async (client, items = []) => {
  const lookup = {
    byId: new Map(),
    byName: new Map(),
    ambiguousNames: new Set(),
  };
  const productIds = [
    ...new Set(
      items
        .map((item) => Number.parseInt(item.product_id, 10))
        .filter((id) => Number.isFinite(id) && id > 0),
    ),
  ];
  const normalizedNames = [
    ...new Set(
      items
        .map((item) => normalizeProductName(item.product_name))
        .filter(Boolean),
    ),
  ];

  if (productIds.length > 0) {
    const { rows } = await client.query(
      `SELECT id, name, hna, base_unit, pack_unit, pack_size, is_active
       FROM product_master
       WHERE id = ANY($1::int[]) AND is_active = TRUE`,
      [productIds]
    );
    rows.forEach((row) => lookup.byId.set(String(row.id), row));
  }

  if (normalizedNames.length > 0) {
    const { rows: ambiguousRows } = await client.query(
      `SELECT LOWER(TRIM(name)) AS normalized_name
       FROM product_master
       WHERE LOWER(TRIM(name)) = ANY($1::text[])
         AND is_active = TRUE
       GROUP BY 1
       HAVING COUNT(*) > 1`,
      [normalizedNames]
    );
    ambiguousRows.forEach((row) => lookup.ambiguousNames.add(row.normalized_name));

    const { rows: uniqueRows } = await client.query(
      `WITH unique_products AS (
         SELECT LOWER(TRIM(name)) AS normalized_name, MIN(id) AS product_id
         FROM product_master
         WHERE LOWER(TRIM(name)) = ANY($1::text[])
           AND is_active = TRUE
         GROUP BY 1
         HAVING COUNT(*) = 1
       )
       SELECT pm.*, up.normalized_name
       FROM unique_products up
       JOIN product_master pm ON pm.id = up.product_id`,
      [normalizedNames]
    );
    uniqueRows.forEach((row) => lookup.byName.set(row.normalized_name, row));

    // v1.22.2: nama yang belum ketemu di master dicoba via alias (nama distributor lama).
    // Unique index normalized menjamin 1 alias → tepat 1 produk.
    const unresolvedNames = normalizedNames.filter(
      (n) => !lookup.byName.has(n) && !lookup.ambiguousNames.has(n)
    );
    if (unresolvedNames.length > 0) {
      const { rows: aliasRows } = await client.query(
        `SELECT pm.*, LOWER(TRIM(pa.alias_name)) AS normalized_name
         FROM product_aliases pa
         JOIN product_master pm ON pm.id = pa.product_id AND pm.is_active = TRUE
         WHERE LOWER(TRIM(pa.alias_name)) = ANY($1::text[])`,
        [unresolvedNames]
      );
      aliasRows.forEach((row) => lookup.byName.set(row.normalized_name, row));
    }
  }

  return lookup;
};

const emptyProductLookup = () => ({
  byId: new Map(),
  byName: new Map(),
  ambiguousNames: new Set(),
});

const getProductFromLookup = (productLookup, item = {}) => {
  if (!item) return null;
  return (item.product_id && productLookup.byId.get(String(item.product_id)))
    || productLookup.byName.get(normalizeProductName(item.product_name))
    || null;
};

const collectUnmatchedProducts = (productLookup, items = []) => {
  const seen = new Set();
  const unmatchedProducts = [];

  for (const item of items || []) {
    const name = String(item.product_name || '').trim();
    if (!name || getProductFromLookup(productLookup, item)) continue;

    const normalizedName = normalizeProductName(name);
    const key = `${normalizedName}:${item.product_id || ''}`;
    if (seen.has(key)) continue;

    seen.add(key);
    unmatchedProducts.push({
      name,
      product_id: item.product_id || null,
      duplicate: productLookup.ambiguousNames.has(normalizedName),
    });
  }

  return unmatchedProducts;
};

const buildUnmatchedProductError = (unmatchedProducts) => ({
  error: 'Ada produk faktur yang belum dikenali master Inventory. Pilih produk dari master atau buat produk baru di Inventory dulu.',
  unmatchedProducts,
});

const loadPurchaseOrderItemsForUpdate = async (client, purchaseOrderId, { forUpdate = true } = {}) => {
  if (!purchaseOrderId) return null;
  const lockClause = forUpdate ? ' FOR UPDATE' : '';
  const { rows } = await client.query(
    `SELECT id, product_id, product_name, qty, unit, received_qty, received_qty_in_unit
     FROM purchase_order_items
     WHERE po_id = $1
     ORDER BY id${lockClause}`,
    [purchaseOrderId]
  );
  const index = {
    byId: new Map(),
    byName: new Map(),
  };
  rows.forEach((row) => {
    const normalizedName = normalizeProductName(row.product_name);
    const item = {
      ...row,
      qty: toNumber(row.qty),
      received_qty: toNumber(row.received_qty),
    };
    if (item.product_id) {
      const idKey = String(item.product_id);
      const list = index.byId.get(idKey) || [];
      list.push(item);
      index.byId.set(idKey, list);
    }
    if (normalizedName) {
      const list = index.byName.get(normalizedName) || [];
      list.push(item);
      index.byName.set(normalizedName, list);
    }
  });
  return index;
};

const pickPurchaseOrderItem = (poItemsIndex, item) => {
  if (!poItemsIndex) return null;
  const itemProductId = item?.product_id ? String(item.product_id) : null;
  let rows = itemProductId ? poItemsIndex.byId.get(itemProductId) || [] : [];
  if (rows.length === 0) {
    const byNameRows = poItemsIndex.byName.get(normalizeProductName(item?.product_name)) || [];
    // v1.22.1: fallback nama hanya untuk PO item legacy tanpa product_id (atau id sama) —
    // cegah room produk lain yang kebetulan senama ikut terpotong.
    rows = byNameRows.filter(
      (row) => !row.product_id || !itemProductId || String(row.product_id) === itemProductId
    );
  }
  return rows.find((row) => row.qty - row.received_qty > 0) || rows[0] || null;
};

const syncPurchaseOrderStatus = async (client, purchaseOrderId) => {
  if (!purchaseOrderId) return null;
  const { rows } = await client.query(
    'SELECT qty, received_qty FROM purchase_order_items WHERE po_id = $1',
    [purchaseOrderId]
  );
  const allReceived = rows.length > 0 && rows.every((i) => toNumber(i.received_qty) >= toNumber(i.qty));
  const anyReceived = rows.some((i) => toNumber(i.received_qty) > 0);
  const newStatus = allReceived ? 'received' : (anyReceived ? 'partial' : 'sent');
  const updated = await client.query(
    `UPDATE purchase_orders
     SET status = $1, stock_received = $2, updated_at = NOW()
     WHERE id = $3
     RETURNING id`,
    [newStatus, allReceived, purchaseOrderId]
  );
  if (updated.rows.length !== 1) {
    throw Object.assign(new Error('Surat Pesanan terkait berubah atau tidak ditemukan sebelum konfirmasi'), {
      code: 'STALE_PO_BALANCE',
    });
  }
  return newStatus;
};

// Lifecycle invoice operations must serialize against edits and other
// lifecycle requests. The invoice row is the primary lock; these batch locks
// close the race with an external stock-out that could otherwise appear after
// the usage check but before the reversal is applied.
const lockInvoiceBatches = async (client, invoiceId) => {
  const { rows } = await client.query(
    `SELECT id
       FROM inventory_batches
      WHERE source_ref = $1
      ORDER BY id
      FOR UPDATE`,
    [`invoice-${invoiceId}`],
  );
  return rows.map((row) => Number(row.id));
};

// Apply a signed received_qty change to the exact PO item rows that own the
// room. Updating by product_id alone is unsafe when one PO contains multiple
// rows for the same product: PostgreSQL would apply the same delta to every
// matching row. This allocator locks rows, enforces both bounds, and fails the
// whole outer transaction if the requested amount cannot be allocated.
const applyPurchaseOrderProductDelta = async (client, purchaseOrderId, productId, deltaBase) => {
  const requested = roundQty(deltaBase);
  if (!purchaseOrderId || !requested) return;
  const { rows } = await client.query(
    `SELECT id, qty, received_qty
            , qty_in_unit, received_qty_in_unit
       FROM purchase_order_items
      WHERE po_id = $1 AND product_id = $2
      ORDER BY id
      FOR UPDATE`,
    [purchaseOrderId, productId],
  );
  if (rows.length === 0) {
    throw Object.assign(new Error(`Baris Surat Pesanan untuk produk #${productId} tidak ditemukan`), {
      code: 'PO_PRODUCT_NOT_FOUND',
    });
  }

  const candidates = rows
    .map((row) => ({
      ...row,
      qty: toNumber(row.qty),
      qty_in_unit: row.qty_in_unit == null ? null : toNumber(row.qty_in_unit),
      received_qty: toNumber(row.received_qty),
      received_qty_in_unit: row.received_qty_in_unit == null ? null : toNumber(row.received_qty_in_unit),
    }))
    .sort((left, right) => requested > 0
      ? (right.qty - right.received_qty) - (left.qty - left.received_qty)
      : right.received_qty - left.received_qty);
  let remaining = Math.abs(requested);

  for (const row of candidates) {
    if (remaining <= 0) break;
    const capacity = requested > 0
      ? Math.max(0, row.qty - row.received_qty)
      : Math.max(0, row.received_qty);
    const amount = Math.min(remaining, capacity);
    if (!amount) continue;
    const applied = requested > 0 ? amount : -amount;
    const appliedInUnit = row.qty_in_unit == null || !row.qty
      ? applied
      : prorateSourceQty(row.qty_in_unit, row.qty, amount) * (requested > 0 ? 1 : -1);
    const currentReceivedInUnit = row.received_qty_in_unit == null
      ? (row.qty_in_unit == null || !row.qty
        ? null
        : prorateSourceQty(row.qty_in_unit, row.qty, row.received_qty))
      : row.received_qty_in_unit;
    const result = await client.query(
      `UPDATE purchase_order_items
          SET received_qty = COALESCE(received_qty, 0) + $1
             , received_qty_in_unit = CASE
                 WHEN qty_in_unit IS NULL AND received_qty_in_unit IS NULL THEN NULL
                 ELSE COALESCE(received_qty_in_unit, $5) + $2
               END
        WHERE id = $3
          AND COALESCE(received_qty, 0) = $4
          AND COALESCE(received_qty, 0) + $1 >= 0
          AND COALESCE(received_qty, 0) + $1 <= qty
           AND (
             qty_in_unit IS NULL
             OR (
               COALESCE(received_qty_in_unit, $5) + $2 >= 0
               AND COALESCE(received_qty_in_unit, $5) + $2 <= qty_in_unit
             )
           )
        RETURNING id, received_qty, received_qty_in_unit`,
      [applied, appliedInUnit, row.id, row.received_qty, currentReceivedInUnit],
    );
    if (result.rows.length !== 1) {
      throw Object.assign(new Error(`Saldo received_qty Surat Pesanan untuk produk #${productId} berubah sebelum reversal`), {
        code: 'STALE_PO_BALANCE',
      });
    }
    row.received_qty = toNumber(result.rows[0].received_qty);
    row.received_qty_in_unit = result.rows[0].received_qty_in_unit == null
      ? null
      : toNumber(result.rows[0].received_qty_in_unit);
    remaining = roundQty(remaining - amount);
  }

  if (remaining > 0) {
    throw Object.assign(new Error(
      requested > 0
        ? `Restore faktur untuk produk #${productId} melebihi room Surat Pesanan`
        : `Reversal faktur untuk produk #${productId} membuat received_qty Surat Pesanan negatif`,
    ), {
      code: requested > 0 ? 'PO_ROOM_EXCEEDED' : 'PO_RECEIVED_NEGATIVE',
    });
  }
};

const syncProductHna = async (client, productId, hna, purchaseOrderId = null, batchNo = null) => {
  const nextHna = toNumber(hna);
  if (!productId || nextHna <= 0) return;
  await client.query(
    `UPDATE product_master SET hna = $1, updated_at = NOW() WHERE id = $2`,
    [nextHna, productId]
  );
  if (purchaseOrderId) {
    if (batchNo) {
      await client.query(
        `UPDATE inventory_batches
         SET hna = $1
         WHERE source_type = 'purchase' AND source_ref = $2 AND product_id = $3 AND batch_no = $4`,
        [nextHna, `PO-${purchaseOrderId}`, productId, batchNo]
      );
    } else {
      await client.query(
        `UPDATE inventory_batches
         SET hna = $1
         WHERE source_type = 'purchase' AND source_ref = $2 AND product_id = $3`,
        [nextHna, `PO-${purchaseOrderId}`, productId]
      );
    }
  }
};

// AUDIT-LS-04: pembelian NOTA via SP — batch purchase (dibuat saat Terima Barang,
// hna bisa 0/stale) tetap WAJIB di-backfill harga beli riil + tax_type 'nota'.
// product_master.hna TIDAK disentuh (semantik master = HNA exc PPN, nota tidak punya).
const syncPurchaseBatchForNota = async (client, productId, hargaBeli, purchaseOrderId, batchNo = null) => {
  const nextHna = toNumber(hargaBeli);
  if (!productId || !purchaseOrderId || nextHna <= 0) return;
  const params = [nextHna, `PO-${purchaseOrderId}`, productId];
  let sql = `UPDATE inventory_batches SET hna = $1, tax_type = 'nota'
             WHERE source_type = 'purchase' AND source_ref = $2 AND product_id = $3`;
  if (batchNo) {
    sql += ' AND batch_no = $4';
    params.push(batchNo);
  }
  await client.query(sql, params);
};

// AUDIT-LS-09: item faktur — qty wajib angka > 0, hna wajib angka >= 0 (baris kosong dilewati).
const validateInvoiceItems = (items = []) => {
  for (const item of items) {
    const label = String(item.product_name || '').trim();
    if (!label) continue;
    const qty = parseFloat(item.quantity);
    if (!Number.isFinite(qty) || qty <= 0) return `Qty produk "${label}" harus angka lebih dari 0`;
    const hna = parseFloat(item.hna ?? 0);
    if (!Number.isFinite(hna) || hna < 0) return `Harga produk "${label}" tidak boleh minus`;
    // v1.68.0: quantity = qty satuan beli (karton/pcs); qty_in_unit hanya alias.
    // Kalau dua-duanya dikirim tapi beda, stok & total bisa dobel skala.
    const qtyInUnit = parseFloat(item.qty_in_unit);
    if (Number.isFinite(qtyInUnit) && Math.abs(qtyInUnit - qty) > 0.0001) {
      return `Qty produk "${label}" tidak konsisten (quantity ${qty} vs qty_in_unit ${qtyInUnit}). `
        + 'Kirim quantity dalam satuan beli saja; qty base dihitung sistem.';
    }
  }
  return null;
};

const roundQty = (value) => Number(toNumber(value).toFixed(4));
// Money columns are DECIMAL(15,2) — compare at 2 decimals so a recomputed value
// like 314176.875 doesn't false-positive against the stored 314176.88.
const round2 = (value) => Number(toNumber(value).toFixed(2));
const canonicalInvoiceItem = async (client, item) => {
  const { product } = await resolveProductByIdOrName(client, item);
  const qtyInUnit = toNumber(item.quantity);
  const unit = item.unit || product?.base_unit || 'pcs';
  const qtyBase = product ? uom.toBase(qtyInUnit, unit, product) : qtyInUnit;
  return {
    product_id: item.product_id ? Number.parseInt(item.product_id, 10) || null : null,
    product_name: normalizeProductName(item.product_name),
    quantity: roundQty(qtyBase),
    unit,
    unit_price: round2(item.unit_price || item.hna || 0),
    expired_date: toDateOnly(item.expired_date),
    expired_date_precision: normalizeExpiry(item.expired_date, item.expired_date_precision).precision,
    hna: round2(item.hna),
    hna_baru: round2(item.hna_baru),
    batch_number: item.batch_number || '',
  };
};

const canonicalStoredInvoiceItem = (item) => ({
  product_id: item.product_id ? Number.parseInt(item.product_id, 10) || null : null,
  product_name: normalizeProductName(item.product_name),
  quantity: roundQty(item.quantity),
  unit: item.unit || 'pcs',
  unit_price: round2(item.unit_price || item.hna || 0),
  expired_date: toDateOnly(item.expired_date),
  expired_date_precision: normalizeExpiry(item.expired_date, item.expired_date_precision).precision,
  hna: round2(item.hna),
  hna_baru: round2(item.hna_baru),
  batch_number: item.batch_number || '',
});

const normalizeInvoiceExpiries = async (client, items, invoiceId = null) => {
  const stored = invoiceId
    ? (await client.query('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [invoiceId])).rows
    : [];
  for (const [index, item] of items.entries()) {
    const current = stored.find((row) => (item.id && String(row.id) === String(item.id))
      || (item.line_key && (row.line_key || legacyLineKey(row.id)) === item.line_key))
      || (!item.id && !item.line_key && stored[index]?.product_name === item.product_name ? stored[index] : null);
    const expiry = current
      ? normalizeExpiryEdit(item.expired_date, item.expired_date_precision, current.expired_date, current.expired_date_precision)
      : normalizeExpiry(item.expired_date, item.expired_date_precision);
    item.expired_date = expiry.date;
    item.expired_date_precision = expiry.precision;
  }
};

const invoiceItemsChanged = async (client, invoiceId, nextItems = []) => {
  const { rows: currentItems } = await client.query(
    `SELECT product_id, product_name, quantity, unit, unit_price, expired_date, expired_date_precision, hna, hna_baru, batch_number
     FROM invoice_items
     WHERE invoice_id = $1
     ORDER BY id`,
    [invoiceId]
  );
  if (currentItems.length !== nextItems.length) return true;
  const current = currentItems.map(canonicalStoredInvoiceItem);
  const next = [];
  for (const item of nextItems) {
    next.push(await canonicalInvoiceItem(client, item));
  }
  return JSON.stringify(current) !== JSON.stringify(next);
};

// v1.52.5: hanya field yang MEMENGARUHI STOK (produk + qty base + satuan).
// No. Batch & Expired Date adalah metadata → boleh diedit walau stok sudah
// diposting (tidak mengubah jumlah stok). Dipakai PUT untuk memutuskan tolak/izinkan.
const canonicalStockKey = (productId, productName, qtyBase, unit) =>
  JSON.stringify({
    product_id: productId ? Number.parseInt(productId, 10) || null : null,
    product_name: normalizeProductName(productName),
    quantity: roundQty(qtyBase),
    unit: unit || 'pcs',
  });
const invoiceStockFieldsChanged = async (client, invoiceId, nextItems = []) => {
  const { rows: currentItems } = await client.query(
    `SELECT product_id, product_name, quantity, unit FROM invoice_items
     WHERE invoice_id = $1 ORDER BY id`,
    [invoiceId]
  );
  if (currentItems.length !== nextItems.length) return true;
  const current = currentItems.map((it) =>
    canonicalStockKey(it.product_id, it.product_name, it.quantity, it.unit),
  );
  const next = [];
  for (const item of nextItems) {
    const { product } = await resolveProductByIdOrName(client, item);
    const unit = item.unit || product?.base_unit || 'pcs';
    const qtyBase = product
      ? uom.toBase(toNumber(item.quantity), unit, product)
      : toNumber(item.quantity);
    next.push(canonicalStockKey(product?.id ?? item.product_id, item.product_name, qtyBase, unit));
  }
  return JSON.stringify(current) !== JSON.stringify(next);
};

// v1.64.2: field HARGA per item (hna beli + diskon) — SENGAJA fungsi terpisah dari
// invoiceStockFieldsChanged di atas. hna/disc_percent/disc_nominal TIDAK mengubah
// JUMLAH stok, jadi lolos dari guard qty di atas — tapi kalau berubah setelah stok
// diposting, header (hna_final/hna_plus_ppn, dst — turunan item) tetap ikut berubah
// dari payload sementara baris item TIDAK ditulis ulang (shouldRewriteItems=false) →
// header vs item jadi tidak sinkron TANPA pesan error apa pun (kasus nyata: faktur
// 19072026 header Rp21.600.000 vs item Rp15.600.000; faktur 12-07-2026 Rp3.600.000
// vs Rp3.500.000). Toleransi kecil (bukan 0) supaya pembulatan desimal round-trip
// form tidak memicu penolakan palsu. Dibandingkan per-index seperti
// invoiceStockFieldsChanged (asumsi urutan item terjaga — konsisten dgn guard qty).
const PRICE_FIELD_TOLERANCE = 0.005;
const invoicePriceFieldsChanged = async (client, invoiceId, nextItems = []) => {
  const { rows: currentItems } = await client.query(
    `SELECT hna, disc_percent, disc_nominal FROM invoice_items
     WHERE invoice_id = $1 ORDER BY id`,
    [invoiceId]
  );
  if (currentItems.length !== nextItems.length) return true;
  for (let i = 0; i < currentItems.length; i++) {
    const cur = currentItems[i];
    const next = nextItems[i] || {};
    if (Math.abs(toNumber(cur.hna) - toNumber(next.hna)) > PRICE_FIELD_TOLERANCE) return true;
    if (Math.abs(toNumber(cur.disc_percent) - toNumber(next.disc_percent)) > PRICE_FIELD_TOLERANCE) return true;
    if (Math.abs(toNumber(cur.disc_nominal) - toNumber(next.disc_nominal)) > PRICE_FIELD_TOLERANCE) return true;
  }
  return false;
};

const invoiceDeltaHelpers = {
  loadProductLookupForItems,
  getProductFromLookup,
  emptyProductLookup,
  collectUnmatchedProducts,
  buildUnmatchedProductError,
  effectiveHna,
  loadPurchaseOrderItemsForUpdate,
  syncPurchaseOrderStatus,
};

const deltaErrorStatus = (error) => {
  if (error?.code === 'NOT_FOUND') return 404;
  if (error?.code === 'UNMATCHED_PRODUCTS') return 422;
  if (error?.code === '23505' && /invoice_edit_events/i.test(error?.constraint || '')) return 409;
  if (
    error?.code === 'INVOICE_LINE_MAPPING_AMBIGUOUS'
    || error?.code === 'HNA_CONFLICT'
    || error?.code === 'PO_PRODUCT_NOT_FOUND'
    || error?.code === 'PO_ROOM_EXCEEDED'
    || error?.code === 'PO_RECEIVED_NEGATIVE'
    || error?.code === 'PO_RELINK_NOT_SUPPORTED'
    || error?.code === 'STOCK_CONFIRMATION_REQUIRED'
    || error?.code === 'PREVIEW_STALE'
    || error?.code === 'IDEMPOTENCY_KEY_CONFLICT'
    || error?.code === 'STALE_BATCH_BALANCE'
    || error?.code === 'STALE_PO_BALANCE'
    || error?.code === 'STALE_INVOICE'
    || error?.code === 'STALE_INVOICE_ITEM'
    || error?.code === 'STALE_INVOICE_MAPPING'
    || error?.code === 'INVOICE_BATCH_MISSING'
    || error?.code === 'PARTIAL_STOCK_RECONCILIATION_REQUIRED'
    || error?.code === 'LINE_ID_KEY_MISMATCH'
    || error?.code === 'INVOICE_BATCH_MAPPING_AMBIGUOUS'
    || error?.code === 'INVOICE_LEDGER_MISMATCH'
  ) return 409;
  if (
    error?.code === 'NON_INTEGER_BASE_QTY'
    || error?.code === 'INVALID_IDEMPOTENCY_KEY'
    || error?.code === 'INVALID_LINE_KEY'
    || error?.code === 'INVALID_QTY'
    || error?.code === 'DUPLICATE_LINE_KEY'
    || error?.code === 'INVALID_BATCH_EDIT_MODE'
    || error?.code === 'INVALID_DATE'
  ) return 400;
  return 500;
};

// v1.67.24: error delta yang tidak dikenali (mis. error DB) statusnya 500 → jangan
// kirim pesan mentah ke klien saat production (lihat utils/serverError).
const responseForDeltaError = (error) => {
  const internal = deltaErrorStatus(error) >= 500;
  const message = internal && (process.env.NODE_ENV || 'development') === 'production'
    ? 'Terjadi kesalahan server'
    : error.message;
  return {
    error: message,
    ...(internal ? {} : (error.code ? { code: error.code } : {})),
    ...(error.unmatchedProducts ? { unmatchedProducts: error.unmatchedProducts } : {}),
    ...(error.ambiguities ? { ambiguities: error.ambiguities } : {}),
    ...(error.conflicts ? { conflicts: error.conflicts } : {}),
  };
};

const runInvoiceDeltaPreview = async (req, res) => {
  const { id } = req.params;
  if (req.body?.stock_edit_mode !== 'delta') {
    return res.status(400).json({
      error: 'Preview edit faktur harus menggunakan stock_edit_mode=delta',
      code: 'DELTA_MODE_REQUIRED',
    });
  }
  if (!Array.isArray(req.body.items)) {
    return res.status(400).json({ error: 'items wajib berupa array', code: 'ITEMS_REQUIRED' });
  }
  const idempotencyKey = String(req.body.idempotency_key || crypto.randomUUID()).trim();
  if (idempotencyKey.length < 8 || idempotencyKey.length > 160) {
    return res.status(400).json({ error: 'idempotency_key tidak valid', code: 'INVALID_IDEMPOTENCY_KEY' });
  }
  const requestHash = invoiceDeltaService.requestHashForBody(req.body);
  const client = await pool.connect();
  let inTransaction = false;
  try {
    // Preview is deliberately read-only. It must never run INSERT/UPDATE/DELETE.
    await client.query('BEGIN READ ONLY');
    inTransaction = true;
    const plan = await invoiceDeltaService.buildInvoiceDeltaPlan({
      client,
      invoiceId: id,
      items: req.body.items,
      body: req.body,
      requestKey: idempotencyKey,
      requestHash,
      requestedTaxType: req.body.tax_type,
      batchEditMode: req.body.batch_edit_mode || 'metadata',
      helpers: invoiceDeltaHelpers,
      forUpdate: false,
    });
    const preview = {
      ...plan.preview,
      validation_errors: plan.poErrors,
    };
    const previewToken = invoiceDeltaService.createPreviewToken({
      invoiceId: id,
      snapshotHash: plan.snapshotHash,
      requestHash,
    });
    await client.query('ROLLBACK');
    inTransaction = false;
    if (plan.poErrors.length > 0) {
      return res.status(409).json({
        error: 'Preview ditolak karena rekonsiliasi Surat Pesanan tidak valid',
        code: plan.poErrors[0].code,
        preview,
        preview_token: previewToken,
        idempotency_key: idempotencyKey,
      });
    }
    return res.json({
      preview,
      preview_token: previewToken,
      idempotency_key: idempotencyKey,
    });
  } catch (error) {
    if (inTransaction) await client.query('ROLLBACK').catch(() => {});
    console.error('Invoice delta preview error:', error);
    const body = responseForDeltaError(error);
    if (error.validation_errors) body.validation_errors = error.validation_errors;
    return res.status(deltaErrorStatus(error)).json(body);
  } finally {
    client.release();
  }
};

const runInvoiceDeltaUpdate = async (req, res) => {
  const { id } = req.params;
  if (!Array.isArray(req.body.items)) {
    return res.status(400).json({ error: 'items wajib berupa array', code: 'ITEMS_REQUIRED' });
  }
  const idempotencyKey = String(req.body.idempotency_key || '').trim();
  if (idempotencyKey.length < 8 || idempotencyKey.length > 160) {
    return res.status(400).json({ error: 'idempotency_key wajib diisi untuk edit stok delta', code: 'INVALID_IDEMPOTENCY_KEY' });
  }
  const requestHash = invoiceDeltaService.requestHashForBody(req.body);
  const client = await pool.connect();
  let inTransaction = false;
  try {
    await client.query('BEGIN');
    inTransaction = true;

    // Locking invoice serializes edits to the same document. The event lookup
    // after the lock makes retries return the committed response instead of
    // posting another mutation.
    await client.query(
      'SELECT id FROM invoices WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [id],
    );
    const { rows: existingEvents } = await client.query(
      `SELECT invoice_id, request_hash, response
       FROM invoice_edit_events
       WHERE idempotency_key = $1
       FOR UPDATE`,
      [idempotencyKey],
    );
    if (existingEvents.length > 0) {
      const existing = existingEvents[0];
      if (String(existing.invoice_id) !== String(id) || existing.request_hash !== requestHash) {
        const conflict = Object.assign(new Error('idempotency_key sudah dipakai untuk request lain'), {
          code: 'IDEMPOTENCY_KEY_CONFLICT',
        });
        throw conflict;
      }
      await client.query('ROLLBACK');
      inTransaction = false;
      return res.json(existing.response);
    }

    const plan = await invoiceDeltaService.buildInvoiceDeltaPlan({
      client,
      invoiceId: id,
      items: req.body.items,
      body: req.body,
      requestKey: idempotencyKey,
      requestHash,
      requestedTaxType: req.body.tax_type,
      batchEditMode: req.body.batch_edit_mode || 'metadata',
      helpers: invoiceDeltaHelpers,
      forUpdate: true,
    });
    if (plan.poErrors.length > 0) {
      const error = Object.assign(new Error('Rekonsiliasi Surat Pesanan tidak valid'), {
        code: plan.poErrors[0].code,
        validation_errors: plan.poErrors,
        preview: plan.preview,
      });
      throw error;
    }
    const tokenCheck = invoiceDeltaService.verifyPreviewToken(req.body.preview_token, {
      invoiceId: id,
      snapshotHash: plan.snapshotHash,
      requestHash,
    });
    if (!tokenCheck.ok) {
      throw Object.assign(new Error(tokenCheck.reason), { code: 'PREVIEW_STALE' });
    }
    if (plan.preview.has_stock_or_hna_change && req.body.confirm_stock_delta !== true) {
      throw Object.assign(new Error('Konfirmasi eksplisit diperlukan sebelum delta stok atau revaluasi HNA disimpan'), {
        code: 'STOCK_CONFIRMATION_REQUIRED',
        preview: plan.preview,
      });
    }
    const response = await invoiceDeltaService.applyInvoiceDeltaPlan({
      client,
      plan,
      body: req.body,
      idempotencyKey,
      userId: req.user?.id,
    });
    await client.query('COMMIT');
    inTransaction = false;

    // Alias seeding is intentionally outside the transaction. It is auxiliary
    // metadata and must never make a committed invoice edit look failed.
    for (const line of plan.nextLines) {
      const matched = invoiceDeltaHelpers.getProductFromLookup(plan.productLookup, line.raw);
      if (matched && normalizeProductName(line.product_name) !== normalizeProductName(matched.name)) {
        await seedProductAlias(pool, matched.id, line.product_name)
          .catch((aliasError) => {
            console.warn('Invoice delta committed; product alias seeding skipped:', {
              product_id: matched.id,
              alias: line.product_name,
              error: aliasError?.message || String(aliasError),
            });
          });
      }
    }
    return res.json(response);
  } catch (error) {
    if (inTransaction) await client.query('ROLLBACK').catch(() => {});
    console.error('Invoice delta update error:', error);
    const body = responseForDeltaError(error);
    if (error.validation_errors) body.validation_errors = error.validation_errors;
    if (error.preview) body.preview = error.preview;
    return res.status(deltaErrorStatus(error)).json(body);
  } finally {
    client.release();
  }
};

// Net ownership of a faktur is derived from the ledger. Initial stock-in is
// never rewritten; delta edits and lifecycle reversals are added/subtracted
// from it when a document is deleted or restored.
const loadInvoiceOwnedNetByBatch = async (client, invoiceId) => {
  const { rows } = await client.query(
    `SELECT batch_id, product_id,
       CASE WHEN COUNT(DISTINCT invoice_line_key) = 1 THEN MIN(invoice_line_key) ELSE NULL END AS invoice_line_key,
       COALESCE(SUM(
         CASE
           WHEN reference_type IN ('faktur', 'faktur-edit', 'faktur-restored') AND type = 'in' THEN qty
           WHEN reference_type IN ('faktur-edit', 'faktur-cancelled') AND type = 'out' THEN -qty
           WHEN reference_type = 'faktur-cancelled' AND type = 'in' THEN qty
           WHEN reference_type = 'faktur-restored' AND type = 'out' THEN -qty
           ELSE 0
         END
       ), 0) AS qty
     FROM inventory_mutations
     WHERE reference_id = $1
       AND batch_id IS NOT NULL
       AND reference_type IN ('faktur', 'faktur-edit', 'faktur-cancelled', 'faktur-restored')
     GROUP BY batch_id, product_id
     HAVING COALESCE(SUM(
       CASE
         WHEN reference_type IN ('faktur', 'faktur-edit', 'faktur-restored') AND type = 'in' THEN qty
         WHEN reference_type IN ('faktur-edit', 'faktur-cancelled') AND type = 'out' THEN -qty
         WHEN reference_type = 'faktur-cancelled' AND type = 'in' THEN qty
         WHEN reference_type = 'faktur-restored' AND type = 'out' THEN -qty
         ELSE 0
       END
     ), 0) <> 0`,
    [invoiceId],
  );
  return rows.map((row) => ({
    ...row,
    batch_id: Number(row.batch_id),
    product_id: Number(row.product_id),
    qty: toNumber(row.qty),
  }));
};

const loadInvoiceCancellationNetByBatch = async (client, invoiceId) => {
  const { rows } = await client.query(
    `SELECT batch_id, product_id,
       CASE WHEN COUNT(DISTINCT invoice_line_key) = 1 THEN MIN(invoice_line_key) ELSE NULL END AS invoice_line_key,
       SUM(CASE
             WHEN reference_type = 'faktur-cancelled' AND type = 'out' THEN qty
             WHEN reference_type = 'faktur-cancelled' AND type = 'in' THEN -qty
             WHEN reference_type = 'faktur-restored' AND type = 'in' THEN -qty
             WHEN reference_type = 'faktur-restored' AND type = 'out' THEN qty
             ELSE 0
           END) AS qty
       FROM inventory_mutations
      WHERE reference_id = $1
        AND batch_id IS NOT NULL
        AND reference_type IN ('faktur-cancelled', 'faktur-restored')
      GROUP BY batch_id, product_id
      HAVING SUM(CASE
                   WHEN reference_type = 'faktur-cancelled' AND type = 'out' THEN qty
                   WHEN reference_type = 'faktur-cancelled' AND type = 'in' THEN -qty
                   WHEN reference_type = 'faktur-restored' AND type = 'in' THEN -qty
                   WHEN reference_type = 'faktur-restored' AND type = 'out' THEN qty
                   ELSE 0
                 END) <> 0`,
    [invoiceId],
  );
  return rows.map((row) => ({
    ...row,
    batch_id: Number(row.batch_id),
    product_id: Number(row.product_id),
    qty: toNumber(row.qty),
  }));
};

const invoiceDeltaService = require('../services/invoiceDeltaService');

// GET all invoices
router.get('/', auth, async (req, res) => {
  try {
    // v1.52.6: cap 500→5000 — faktur lama jangan kepotong dari list saat data tumbuh.
    const limit = Math.min(Math.max(parseInt(req.query.limit) || 100, 1), 5000);
    const result = await pool.query(`
      SELECT i.*,
        COUNT(ii.id) AS item_count,
        SUM(ii.quantity) AS total_qty,
        COALESCE(string_agg(DISTINCT ii.product_name, ', '), '') AS product_names
      FROM invoices i
      LEFT JOIN invoice_items ii ON ii.invoice_id = i.id
      WHERE i.deleted_at IS NULL AND (i.is_draft IS NULL OR i.is_draft = FALSE)
      GROUP BY i.id
      ORDER BY i.purchase_date DESC, i.id DESC
      LIMIT $1
    `, [limit]);
    res.json(result.rows);
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// GET trash
router.get('/trash', auth, async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT i.*, COUNT(ii.id) AS item_count
      FROM invoices i
      LEFT JOIN invoice_items ii ON ii.invoice_id = i.id
      WHERE i.deleted_at IS NOT NULL
      GROUP BY i.id
      ORDER BY i.deleted_at DESC
    `);
    res.json(result.rows);
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// GET draft
router.get('/draft', auth, async (req, res) => {
  try {
    const draft = await formDrafts.getDraft(pool, 'faktur', getDraftOwnerId(req));
    res.json(draft);
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// GET audit log for invoice
router.get('/:id/audit', auth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT * FROM invoice_audit_log WHERE invoice_id = $1 ORDER BY changed_at DESC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// PREVIEW DELTA EDIT — read-only transaction. The preview token binds the
// request to the exact invoice/ledger snapshot that was inspected.
router.post('/:id/preview', auth, runInvoiceDeltaPreview);

// GET single invoice with items
router.get('/:id', auth, async (req, res) => {
  try {
    const inv = await pool.query('SELECT * FROM invoices WHERE id = $1 AND deleted_at IS NULL', [req.params.id]);
    if (!inv.rows.length) return res.status(404).json({ error: 'Not found' });
    const items = await pool.query('SELECT * FROM invoice_items WHERE invoice_id = $1 ORDER BY id', [req.params.id]);
    // Legacy rows stay nullable in the database. Expose a deterministic key to
    // the editor so the first delta edit can persist the mapping safely.
    items.rows.forEach((item) => {
      if (!item.line_key) item.line_key = legacyLineKey(item.id);
    });
    res.json({ invoice: inv.rows[0], items: items.rows });
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// SAVE DRAFT — single upsert, tanpa transaksi/FOR UPDATE seperti pola lama
router.post('/draft', auth, async (req, res) => {
  try {
    await formDrafts.saveDraft(pool, 'faktur', getDraftOwnerId(req), req.body?.draft_data);
    res.json({ saved: true });
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// DELETE DRAFT
router.delete('/draft/clear', auth, async (req, res) => {
  try {
    await formDrafts.clearDraft(pool, 'faktur', getDraftOwnerId(req));
    res.json({ cleared: true });
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// CREATE invoice
router.post('/', auth, async (req, res) => {
  const {
    invoice_number, purchase_date, distributor_name,
    total_hna, discount_amount, hna_baru,
    disc_cod_ada, disc_cod_amount, hna_final, final_hna,
    ppn_masukan, ppn_input, ppn_pembulatan,
    hna_plus_ppn, harga_per_produk,
    due_date, payment_date, status, items
  } = req.body;

  const taxType = tax.normalizeTaxType(req.body.tax_type);
  const resolvedHnaFinal = hna_final ?? final_hna ?? null;
  const resolvedPpn = taxType === tax.TAX_TYPE_NOTA ? 0 : (ppn_masukan ?? ppn_input ?? null);
  // v1.43.0: rate PPN per-faktur (default 0.11 historis bila tak dikirim; form baru kirim 0.12).
  const resolvedPpnRate = taxType === tax.TAX_TYPE_NOTA
    ? 0
    : (parseFloat(req.body.ppn_rate) || tax.PPN_RATE);
  const purchase_order_id = req.body.purchase_order_id ?? null;
  const invoiceItems = items || [];
  const itemError = validateInvoiceItems(invoiceItems);
  if (itemError) return res.status(400).json({ error: itemError });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const productLookup = invoiceItems.length > 0
      ? await loadProductLookupForItems(client, invoiceItems)
      : emptyProductLookup();
    const unmatchedProducts = collectUnmatchedProducts(productLookup, invoiceItems);
    if (unmatchedProducts.length > 0) {
      await client.query('ROLLBACK');
      return res.status(422).json(buildUnmatchedProductError(unmatchedProducts));
    }

    const existing = await client.query(
      'SELECT id FROM invoices WHERE invoice_number = $1 AND deleted_at IS NULL AND (is_draft IS NULL OR is_draft = FALSE)',
      [invoice_number]
    );
    await normalizeInvoiceExpiries(client, invoiceItems, existing.rows[0]?.id);

    let invoiceId;
    if (existing.rows.length > 0) {
      invoiceId = existing.rows[0].id;
      // snapshot before update
      const snap = await client.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
      await logAudit(invoiceId, invoice_number, 'UPDATE', snap.rows[0], 'Overwrite via POST');

      await client.query(
        `UPDATE invoices SET purchase_date=$1, distributor_name=$2,
          total_hna=$3, discount_amount=$4, hna_baru=$5,
          disc_cod_ada=$6, disc_cod_amount=$7,
          hna_final=$8, ppn_input=$9, ppn_masukan=$10, ppn_pembulatan=$11,
          hna_plus_ppn=$12, harga_per_produk=$13,
          due_date=$14, payment_date=$15, status=$16,
          purchase_order_id=COALESCE($17, purchase_order_id),
          tax_type=$18, ppn_rate=$19, updated_at=NOW()
        WHERE id=$20`,
        [purchase_date, distributor_name,
         total_hna||null, discount_amount||null, hna_baru||null,
         disc_cod_ada||false, disc_cod_amount||null,
         resolvedHnaFinal, resolvedPpn, resolvedPpn, ppn_pembulatan||null,
         hna_plus_ppn||null, harga_per_produk||null,
         due_date||null, payment_date||null, status||'Pending', purchase_order_id, taxType, resolvedPpnRate, invoiceId]
      );
    } else {
      const r = await client.query(
        `INSERT INTO invoices
          (invoice_number, purchase_date, distributor_name,
           total_hna, discount_amount, hna_baru,
           disc_cod_ada, disc_cod_amount,
           hna_final, ppn_input, ppn_masukan, ppn_pembulatan,
           hna_plus_ppn, harga_per_produk,
	           due_date, payment_date, status, purchase_order_id, tax_type, ppn_rate)
	         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`,
        [invoice_number, purchase_date, distributor_name,
         total_hna||null, discount_amount||null, hna_baru||null,
         disc_cod_ada||false, disc_cod_amount||null,
         resolvedHnaFinal, resolvedPpn, resolvedPpn, ppn_pembulatan||null,
	         hna_plus_ppn||null, harga_per_produk||null,
	         due_date||null, payment_date||null, status||'Pending', purchase_order_id, taxType, resolvedPpnRate]
      );
      invoiceId = r.rows[0].id;
      await logAudit(invoiceId, invoice_number, 'CREATE', { invoice_number, distributor_name, status, hna_final: resolvedHnaFinal, hna_plus_ppn });
    }

    // AUDIT-LS-01: faktur yang SUDAH posting stok tidak boleh stock-in lagi via
    // overwrite-POST (double-click / retry / re-save = stok & room SP DOBEL).
    // Mirror guard hasStockMutations di PUT: item berubah → tolak; sama → skip stock-in.
    let alreadyPosted = false;
    if (existing.rows.length > 0) {
      const { rows: postedRows } = await client.query(
        `SELECT 1 FROM inventory_mutations WHERE reference_type = 'faktur' AND reference_id = $1 LIMIT 1`,
        [invoiceId]
      );
      alreadyPosted = postedRows.length > 0;
      if (alreadyPosted && await invoiceItemsChanged(client, invoiceId, invoiceItems)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Faktur ini sudah memposting stok. Ubah item lewat menu Edit Faktur, bukan simpan ulang dari form baru.',
        });
      }
    }

    // An already-posted invoice is immutable through the create/overwrite path.
    // Keep its existing line rows intact so a retry cannot erase stable line
    // identity before the delta-edit flow gets a chance to resolve it.
    const shouldRewriteInvoiceItems = !alreadyPosted;
    if (shouldRewriteInvoiceItems) {
      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [invoiceId]);
    }
    if (shouldRewriteInvoiceItems && invoiceItems.length > 0) {
      for (let itemIndex = 0; itemIndex < invoiceItems.length; itemIndex++) {
        const item = invoiceItems[itemIndex];
        item.line_key = normalizeLineKey(item.line_key)
          || generatedLineKey(invoiceId, `create-${invoice_number}`, itemIndex);
        const product = getProductFromLookup(productLookup, item);
        const qtyInUnit = parseFloat(item.quantity) || 0;
        const qtyBase = product ? uom.toBase(qtyInUnit, item.unit, product) : qtyInUnit;
        const packSize = product?.pack_size || 1;
        const storedProductId = product ? product.id : null;
        await client.query(
          `INSERT INTO invoice_items
	            (invoice_id, product_name, product_id, quantity, unit_price, total_price,
             expired_date, hna, hna_times_qty, disc_percent, disc_nominal, hna_baru, hna_per_item, margin,
             disc_cod_per_item, hna_after_cod, hpp_inc_ppn, batch_number, unit, qty_in_unit, pack_size_at_invoice, tax_type, line_key, expired_date_precision)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
          [invoiceId, item.product_name, storedProductId, qtyBase,
           item.unit_price||item.hna||0, item.total_price||item.hna_times_qty||0,
           item.expired_date||null, item.hna||0, item.hna_times_qty||0,
           item.disc_percent||0, item.disc_nominal||0, item.hna_baru||0,
           item.hna_per_item||0, item.margin||0,
           item.disc_cod_per_item||0, item.hna_after_cod||0, item.hpp_inc_ppn||0,
            item.batch_number||null, item.unit || product?.base_unit || 'pcs', qtyInUnit, packSize, taxType, item.line_key, item.expired_date_precision]
        );
      }
    }

    await client.query('DELETE FROM invoices WHERE id = $1 AND is_draft = TRUE', [invoiceId]);

    // ─── Auto Stock-In: Faktur → Inventory ──────────────────────────────
    // Faktur linked SP memakai purchase_order_items.received_qty sebagai SSOT:
    // tiap pintu hanya menambah sisa room, bukan boolean stock_received.
    // AUDIT-LS-01: alreadyPosted → seluruh blok stock-in & HNA sync di-skip.
    const poItemsByName = !alreadyPosted && purchase_order_id
      ? await loadPurchaseOrderItemsForUpdate(client, purchase_order_id)
      : null;
    if (!alreadyPosted && invoiceItems.length > 0) {
      for (const item of invoiceItems) {
        const product = getProductFromLookup(productLookup, item);
        const qtyInUnit = parseFloat(item.quantity) || 0;
        const qtyBase = product ? uom.toBase(qtyInUnit, item.unit, product) : qtyInUnit;
        const packSize = product?.pack_size || 1;
        const displayUnit = item.unit || product?.base_unit || 'pcs';

	        if (product && taxType === tax.TAX_TYPE_FAKTUR) {
          if (purchase_order_id) {
            let batchNo = item.batch_number || null;
            if (!batchNo) {
              const { rows: hnaBatchRows } = await client.query(
                `SELECT id FROM inventory_batches WHERE source_type = 'purchase' AND source_ref = $1 AND product_id = $2`,
                [`PO-${purchase_order_id}`, product.id]
              );
              if (hnaBatchRows.length > 1) {
                console.warn(`[Invoice ${invoice_number}] Multiple PO batches for product #${product.id} without batch_number — batch HNA not blanket-updated`);
                await syncProductHna(client, product.id, effectiveHna(item, qtyBase, product), null);
              } else {
                await syncProductHna(client, product.id, effectiveHna(item, qtyBase, product), purchase_order_id, null);
              }
            } else {
              await syncProductHna(client, product.id, effectiveHna(item, qtyBase, product), purchase_order_id, batchNo);
            }
          } else {
            await syncProductHna(client, product.id, effectiveHna(item, qtyBase, product));
          }
        } else if (product && taxType === tax.TAX_TYPE_NOTA && purchase_order_id) {
          // AUDIT-LS-04: nota + SP — backfill batch purchase dgn harga beli riil.
          // Mirror guard cabang faktur: tanpa batch_number & batch PO > 1 → jangan
          // blanket-update (harga satu baris bisa menimpa batch lain).
          let batchNo = item.batch_number || null;
          if (!batchNo) {
            const { rows: hnaBatchRows } = await client.query(
              `SELECT id FROM inventory_batches WHERE source_type = 'purchase' AND source_ref = $1 AND product_id = $2`,
              [`PO-${purchase_order_id}`, product.id]
            );
            if (hnaBatchRows.length > 1) {
              console.warn(`[Invoice ${invoice_number}] Multiple PO batches for product #${product.id} without batch_number — nota batch HNA not blanket-updated`);
            } else {
              await syncPurchaseBatchForNota(client, product.id, effectiveHna(item, qtyBase, product), purchase_order_id, null);
            }
          } else {
            await syncPurchaseBatchForNota(client, product.id, effectiveHna(item, qtyBase, product), purchase_order_id, batchNo);
          }
        }

        let stockQtyBase = qtyBase;
        let sourceQtyValue = qtyInUnit || qtyBase;
        const poItem = purchase_order_id
          ? pickPurchaseOrderItem(poItemsByName, item)
          : null;
        if (poItem) {
          const room = Math.max(0, poItem.qty - poItem.received_qty);
          stockQtyBase = Math.min(qtyBase, room);
          sourceQtyValue = prorateSourceQty(qtyInUnit || qtyBase, qtyBase, stockQtyBase);
          if (stockQtyBase > 0) {
            await client.query(
              `UPDATE purchase_order_items
               SET received_qty = received_qty + $1,
                   received_qty_in_unit = COALESCE(received_qty_in_unit, 0) + $2
               WHERE id = $3`,
              [stockQtyBase, sourceQtyValue, poItem.id]
            );
            poItem.received_qty += stockQtyBase;
          }
        }

        if (product && stockQtyBase > 0) {
          // Satu jalur untuk PO-linked maupun beli langsung — qty yang masuk sudah
          // dibatasi room SP di atas (stockQtyBase); isi batch & mutasi identik.
          // AUDIT-LS-02: pembagi WAJIB qty penuh baris faktur. effectiveHna membagi
          // nominal TOTAL baris; kalau dibagi stockQtyBase hasil clamp room SP,
          // HNA per pcs menggelembung (1jt/40 = 25rb padahal benar 1jt/100 = 10rb).
          const batchHna = effectiveHna(item, qtyBase, product);
          const { rows: [batch] } = await client.query(
             `INSERT INTO inventory_batches (product_id, batch_no, expired_date, qty_current, hna, source_type, source_ref, source_qty_value, source_qty_unit, source_pack_size, tax_type, ppn_rate, expired_date_precision)
             VALUES ($1, $2, $3, $4, $5, 'faktur', $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
            [product.id, item.batch_number || invoice_number, item.expired_date || null, stockQtyBase, batchHna, `invoice-${invoiceId}`, sourceQtyValue, displayUnit, packSize, taxType, resolvedPpnRate, item.expired_date_precision]
          );
          await client.query(
            `INSERT INTO inventory_mutations
              (product_id, batch_id, type, qty, reference_type, reference_id, notes, qty_unit, qty_in_unit, invoice_line_key)
             VALUES ($1, $2, 'in', $3, 'faktur', $4, $5, $6, $7, $8)`,
            [product.id, batch.id, stockQtyBase, invoiceId,
             `Stok masuk dari faktur ${invoice_number}${displayUnit !== product.base_unit ? ` (${sourceQtyValue} ${displayUnit})` : ''}`,
             displayUnit, sourceQtyValue, item.line_key]
          );
        }
      }
    }

    if (purchase_order_id) await syncPurchaseOrderStatus(client, purchase_order_id);

    await client.query('COMMIT');

    // v1.22.2: nama item ≠ nama master tapi tetap match (by-id/alias) → simpan jadi alias.
    // Di luar transaksi: gagal seed tidak boleh menggagalkan faktur.
    for (const item of invoiceItems) {
      const matched = getProductFromLookup(productLookup, item);
      if (matched && normalizeProductName(item.product_name) !== normalizeProductName(matched.name)) {
        await seedProductAlias(pool, matched.id, item.product_name);
      }
    }

    const final = await pool.query('SELECT * FROM invoices WHERE id = $1', [invoiceId]);
    res.status(201).json({ invoice: final.rows[0], items: invoiceItems, unmatchedProducts: [] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Create invoice error:', err);
    sendServerError(res, err, 'invoices');
  } finally {
    client.release();
  }
});

// UPDATE invoice
router.put('/:id', auth, async (req, res) => {
  if (req.body?.stock_edit_mode === 'delta' && req.body.items !== undefined) {
    return runInvoiceDeltaUpdate(req, res);
  }
  const { id } = req.params;
  const {
    invoice_number, purchase_date, distributor_name,
    total_hna, discount_amount, hna_baru,
    disc_cod_ada, disc_cod_amount, hna_final, final_hna,
    ppn_masukan, ppn_input, ppn_pembulatan,
    hna_plus_ppn, harga_per_produk,
    due_date, payment_date, status, items
  } = req.body;

  const taxType = tax.normalizeTaxType(req.body.tax_type);
  const resolvedHnaFinal = hna_final ?? final_hna ?? null;
  const resolvedPpn = taxType === tax.TAX_TYPE_NOTA ? 0 : (ppn_masukan ?? ppn_input ?? null);
  // v1.43.0: rate PPN per-faktur — saat edit, kalau tak dikirim pertahankan default historis.
  const resolvedPpnRate = taxType === tax.TAX_TYPE_NOTA
    ? 0
    : (parseFloat(req.body.ppn_rate) || tax.PPN_RATE);
  const invoiceItems = items || [];
  const itemError = items !== undefined ? validateInvoiceItems(invoiceItems) : null;
  if (itemError) return res.status(400).json({ error: itemError });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // snapshot before
    const snap = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [id]);
    const beforeSnap = snap.rows[0] || null;
    if (items !== undefined) await normalizeInvoiceExpiries(client, invoiceItems, id);

    const { rows: mutationRows } = await client.query(
      `SELECT 1 FROM inventory_mutations
       WHERE reference_type = 'faktur' AND reference_id = $1
       LIMIT 1`,
      [id]
    );
    const hasStockMutations = mutationRows.length > 0;
    if (items !== undefined && hasStockMutations && req.body?.stock_edit_mode !== 'delta') {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Faktur yang sudah memiliki ledger stok harus diedit melalui preview delta agar histori stok tidak tertimpa.',
        code: 'DELTA_MODE_REQUIRED',
      });
    }
    // v1.52.5: stok sudah diposting → qty/produk dikunci, TAPI No. Batch & ED
    // (metadata) tetap boleh diedit (tidak mengubah jumlah stok).
    const stockFieldsChanged = items !== undefined && hasStockMutations
      ? await invoiceStockFieldsChanged(client, id, items || [])
      : false;
    if (items !== undefined && hasStockMutations && stockFieldsChanged) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Qty/produk faktur yang sudah masuk stok tidak bisa diedit — koreksi lewat Stok Opname. (No. Batch & Expired Date tetap bisa diedit.)',
      });
    }

    // v1.64.2: qty/produk SAMA tapi HARGA (hna/diskon per item) beda — tidak kena guard
    // di atas (invoiceStockFieldsChanged sengaja cuma cek field yang mengubah JUMLAH
    // stok). Kalau lolos, header (hna_final/hna_plus_ppn) tetap ikut berubah dari payload
    // sementara item TIDAK ditulis ulang → data tidak konsisten tanpa error sama sekali
    // (lihat komentar invoicePriceFieldsChanged di atas untuk kasus nyata di produksi).
    const priceFieldsChanged = items !== undefined && hasStockMutations
      ? await invoicePriceFieldsChanged(client, id, items || [])
      : false;
    if (items !== undefined && hasStockMutations && priceFieldsChanged) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Harga/HPP faktur yang stoknya sudah masuk tidak bisa diubah dari sini, karena stok terlanjur tercatat dengan harga lama dan sebagiannya mungkin sudah terjual. Koreksi lewat Stok Opname / Adjust.',
      });
    }

    const shouldRewriteItems = items !== undefined && !hasStockMutations;
    // Metadata-only: stok diposting & qty/produk tak berubah → patch batch_no/ED saja.
    const shouldPatchItemMeta = items !== undefined && hasStockMutations && !stockFieldsChanged;
    const productLookup = shouldRewriteItems && invoiceItems.length > 0
      ? await loadProductLookupForItems(client, invoiceItems)
      : emptyProductLookup();
    if (shouldRewriteItems) {
      const unmatchedProducts = collectUnmatchedProducts(productLookup, invoiceItems);
      if (unmatchedProducts.length > 0) {
        await client.query('ROLLBACK');
        return res.status(422).json(buildUnmatchedProductError(unmatchedProducts));
      }
    }

    // v1.64.2: LAPIS-2 jaring pengaman — walau guard harga di atas (invoicePriceFieldsChanged)
    // sudah menolak payload yang mengubah hna/diskon item, header di bawah TETAP tidak boleh
    // dipercaya begitu saja dari payload saat item terkunci (shouldRewriteItems=false: qty/
    // produk sama, ATAU items tak dikirim sama sekali di request ini). Total header dihitung
    // ULANG dari invoice_items yang SUNGGUHAN ada di DB — formula persis meniru calcTotals()
    // di frontend/src/components/InvoiceList.jsx (total_hna, hna_baru_total, hna_final,
    // ppn_masukan, ppn_pembulatan, hna_plus_ppn, harga_per_produk, discount_amount).
    // disc_cod_amount/disc_cod_ada SENGAJA tetap dari payload — itu input header (nilai COD
    // sudah di-resolve ke nominal di form), bukan hasil agregasi item.
    let computedTotalHna = total_hna || null;
    let computedDiscountAmount = discount_amount || null;
    let computedHnaBaruHeader = hna_baru || null;
    let computedHnaFinal = resolvedHnaFinal;
    let computedPpn = resolvedPpn;
    let computedPpnPembulatan = ppn_pembulatan || null;
    let computedHnaPlusPpn = hna_plus_ppn || null;
    let computedHargaPerProduk = harga_per_produk || null;
    if (!shouldRewriteItems) {
      // COALESCE(qty_in_unit, quantity): qty_in_unit baru ada sejak v1.6.0 (multi-unit) —
      // jaga-jaga faktur lama sebelum kolom itu ada supaya harga_per_produk tidak 0/timpang.
      // v1.64.2: hna_baru_total DITURUNKAN dari (hna_times_qty − disc_nominal), BUKAN
      // SUM(hna_baru). hna_baru adalah kolom turunan yang di beberapa baris lama
      // terlanjur berisi harga SATUAN, bukan total baris — mis. faktur MVG06262516717
      // (Mika Nasi, qty 1500 × 190): hna_times_qty=285.000 tapi hna_baru=190. Kalau
      // header dihitung dari SUM(hna_baru), header yang BENAR (285.000) justru ditimpa
      // jadi 190. Diuji ke seluruh 127 faktur: cara ini cocok 126, SUM(hna_baru) 125.
      const { rows: [itemSums] } = await client.query(
        `SELECT
           COALESCE(SUM(hna_times_qty), 0) AS total_hna,
           COALESCE(SUM(hna_times_qty), 0) - COALESCE(SUM(disc_nominal), 0) AS hna_baru_total,
           COALESCE(SUM(disc_nominal), 0) AS discount_amount,
           COALESCE(SUM(COALESCE(qty_in_unit, quantity)), 0) AS total_qty
         FROM invoice_items WHERE invoice_id = $1`,
        [id]
      );
      const hnaBaruTotalRaw = toNumber(itemSums.hna_baru_total);
      const discCodAmount = disc_cod_ada ? toNumber(disc_cod_amount) : 0;
      const hnaFinalRaw = hnaBaruTotalRaw - discCodAmount;
      const ppnMasukanRaw = taxType === tax.TAX_TYPE_NOTA ? 0 : hnaFinalRaw * resolvedPpnRate;
      const hnaPlusPpnRaw = hnaFinalRaw + ppnMasukanRaw;
      const totalQty = toNumber(itemSums.total_qty);

      computedTotalHna = round2(itemSums.total_hna);
      computedDiscountAmount = round2(itemSums.discount_amount);
      computedHnaBaruHeader = round2(hnaBaruTotalRaw);
      computedHnaFinal = round2(hnaFinalRaw);
      computedPpn = round2(ppnMasukanRaw);
      computedPpnPembulatan = Math.floor(ppnMasukanRaw);
      computedHnaPlusPpn = round2(hnaPlusPpnRaw);
      computedHargaPerProduk = totalQty > 0 ? round2(hnaPlusPpnRaw / totalQty) : 0;
    }

    const result = await client.query(
      `UPDATE invoices SET
        invoice_number=$1, purchase_date=$2, distributor_name=$3,
        total_hna=$4, discount_amount=$5, hna_baru=$6,
        disc_cod_ada=$7, disc_cod_amount=$8,
        hna_final=$9, ppn_input=$10, ppn_masukan=$11, ppn_pembulatan=$12,
	        hna_plus_ppn=$13, harga_per_produk=$14,
	        due_date=$15, payment_date=$16, status=$17,
	        tax_type=$18, ppn_rate=$19,
	        updated_at=NOW()
	       WHERE id=$20 RETURNING *`,
      [invoice_number, purchase_date, distributor_name,
       computedTotalHna||null, computedDiscountAmount||null, computedHnaBaruHeader||null,
       disc_cod_ada||false, disc_cod_amount||null,
       computedHnaFinal, computedPpn, computedPpn, computedPpnPembulatan||null,
	       computedHnaPlusPpn||null, computedHargaPerProduk||null,
	       due_date||null, payment_date||null, status||'Pending', taxType, resolvedPpnRate, id]
    );
    if (!result.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }
    if (beforeSnap) {
	      const afterSnap = result.rows[0];
	      const TRACK = ['invoice_number','purchase_date','distributor_name','status','hna_final','hna_plus_ppn','disc_cod_amount','due_date','payment_date','tax_type'];
      const before = {}; const after = {};
      TRACK.forEach(k => { if (String(beforeSnap[k]||'') !== String(afterSnap[k]||'')) { before[k] = beforeSnap[k]; after[k] = afterSnap[k]; } });
      if (Object.keys(before).length > 0) await logAudit(id, afterSnap.invoice_number, 'UPDATE', { before, after }, 'Field(s) changed: ' + Object.keys(before).join(', '));
    }

    // AUDIT-LS-03: ganti tax_type wajib MENJALAR ke items & batch faktur ini.
    // Kalau cuma header yang berubah, HPP batch tetap kebaca ×1,11 (atau sebaliknya)
    // dan snapshot unit_hpp_tax_type nota berikutnya ikut salah ~11%.
    if (tax.normalizeTaxType(beforeSnap?.tax_type) !== taxType) {
      await client.query('UPDATE invoice_items SET tax_type = $1 WHERE invoice_id = $2', [taxType, id]);
      await client.query(
        `UPDATE inventory_batches SET tax_type = $1 WHERE source_type = 'faktur' AND source_ref = $2`,
        [taxType, `invoice-${id}`]
      );
    }
    // v1.43.0: ganti rate PPN faktur (mis. 11%→12%) juga MENJALAR ke batch faktur ini,
    // supaya HPP inventory & nota berikutnya ikut rate baru (bukan rate lama batch).
    if (taxType === tax.TAX_TYPE_FAKTUR &&
        parseFloat(beforeSnap?.ppn_rate ?? tax.PPN_RATE) !== resolvedPpnRate) {
      await client.query(
        `UPDATE inventory_batches SET ppn_rate = $1 WHERE source_type = 'faktur' AND source_ref = $2`,
        [resolvedPpnRate, `invoice-${id}`]
      );
    }

    // v1.52.5: edit METADATA item (No. Batch & Expired Date) untuk faktur yang
    // stoknya sudah diposting — update invoice_items + inventory_batches terkait
    // TANPA menyentuh qty/mutasi stok. Match batch via source_ref + product_id +
    // nilai lama (batch_no kosong default = invoice_number saat batch dibuat).
    if (shouldPatchItemMeta) {
      const invNo = result.rows[0].invoice_number;
      const { rows: storedItems } = await client.query(
        'SELECT id, product_id, batch_number, expired_date, expired_date_precision FROM invoice_items WHERE invoice_id = $1 ORDER BY id',
        [id]
      );
      let metaChanged = false;
      for (let idx = 0; idx < storedItems.length; idx++) {
        const stored = storedItems[idx];
        const next = invoiceItems[idx];
        if (!next) continue;
        const newBatch = next.batch_number || null;
        const newEd = toDateOnly(next.expired_date);
        const oldBatch = stored.batch_number || null;
        const oldEd = toDateOnly(stored.expired_date);
        if ((newBatch || '') === (oldBatch || '') && (newEd || '') === (oldEd || '')
          && next.expired_date_precision === normalizeExpiry(stored.expired_date, stored.expired_date_precision).precision) continue;
        metaChanged = true;
        await client.query(
          'UPDATE invoice_items SET batch_number = $1, expired_date = $2, expired_date_precision = $4 WHERE id = $3',
          [newBatch, newEd, stored.id, next.expired_date_precision]
        );
        await client.query(
          `UPDATE inventory_batches
             SET batch_no = $1, expired_date = $2, expired_date_precision = $7
           WHERE source_type = 'faktur' AND source_ref = $3 AND product_id = $4
             AND COALESCE(batch_no, '') = COALESCE($5, '')
             AND COALESCE(expired_date::text, '') = COALESCE($6, '')`,
          [newBatch || invNo, newEd, `invoice-${id}`, stored.product_id,
           oldBatch || invNo, oldEd, next.expired_date_precision]
        );
      }
      if (metaChanged) {
        await logAudit(id, invNo, 'UPDATE', { note: 'Edit No. Batch / Expired Date item' },
          'Metadata batch/ED diperbarui (stok tidak berubah)');
      }
    }

    if (shouldRewriteItems) {
      await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [id]);
      for (let itemIndex = 0; itemIndex < invoiceItems.length; itemIndex++) {
        const item = invoiceItems[itemIndex];
        item.line_key = normalizeLineKey(item.line_key)
          || generatedLineKey(id, `update-${invoice_number}`, itemIndex);
        const product = getProductFromLookup(productLookup, item);
        const qtyInUnit = parseFloat(item.quantity) || 0;
        const qtyBase = product ? uom.toBase(qtyInUnit, item.unit, product) : qtyInUnit;
        const packSize = product?.pack_size || 1;
        const storedProductId = product ? product.id : null;
        await client.query(
          `INSERT INTO invoice_items
	            (invoice_id, product_name, product_id, quantity, unit_price, total_price,
	             expired_date, hna, hna_times_qty, disc_percent, disc_nominal, hna_baru, hna_per_item, margin,
             disc_cod_per_item, hna_after_cod, hpp_inc_ppn, batch_number, unit, qty_in_unit, pack_size_at_invoice, tax_type, line_key, expired_date_precision)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
          [id, item.product_name, storedProductId, qtyBase,
           item.unit_price||item.hna||0, item.total_price||item.hna_times_qty||0,
           item.expired_date||null, item.hna||0, item.hna_times_qty||0,
           item.disc_percent||0, item.disc_nominal||0, item.hna_baru||0,
           item.hna_per_item||0, item.margin||0,
           item.disc_cod_per_item||0, item.hna_after_cod||0, item.hpp_inc_ppn||0,
                   item.batch_number||null, item.unit || product?.base_unit || 'pcs', qtyInUnit, packSize, taxType, item.line_key, item.expired_date_precision]
	        );
	        // v1.8.2: sync product_master.hna ke RAW HNA per pcs dari faktur edit (mirror POST behavior)
	        // v1.65.2: item.hna = harga per satuan yang diketik operator. Kalau barisnya
	        // pakai satuan pack (mis. karton), harus dibagi pack_size dulu — kolom
	        // product_master.hna wajib per base unit, sama seperti inventory_batches.hna.
	        if (taxType === tax.TAX_TYPE_FAKTUR && product && parseFloat(item.hna) > 0) {
          await client.query(
            `UPDATE product_master SET hna = $1, updated_at = NOW()
             WHERE id = $2`,
            [uom.pricePerBase(parseFloat(item.hna), item.unit, product), product.id]
          );
        }
      }
    }

    await client.query('COMMIT');

    // v1.22.2: auto-seed alias dari item yang match by-id/alias dgn nama berbeda
    if (shouldRewriteItems) {
      for (const item of invoiceItems) {
        const matched = getProductFromLookup(productLookup, item);
        if (matched && normalizeProductName(item.product_name) !== normalizeProductName(matched.name)) {
          await seedProductAlias(pool, matched.id, item.product_name);
        }
      }
    }

    res.json({ ...result.rows[0], unmatchedProducts: [] });
  } catch (err) {
    await client.query('ROLLBACK');
    sendServerError(res, err, 'invoices');
  } finally {
    client.release();
  }
});

// PATCH payment status — set Paid + payment_date (atau balik ke Pending) tanpa
// menyentuh item/stok. Untuk klik cepat status "BELUM BAYAR" di daftar faktur.
router.patch('/:id/payment-status', auth, async (req, res) => {
  try {
    const { status, payment_date } = req.body;
    if (!['Paid', 'Pending'].includes(status)) {
      return res.status(400).json({ error: 'status harus Paid atau Pending' });
    }
    let payDate = null;
    if (status === 'Paid') {
      payDate = payment_date || new Date().toISOString().split('T')[0];
      const d = new Date(payDate);
      if (isNaN(d.getTime())) return res.status(400).json({ error: 'Tanggal bayar tidak valid' });
    }
    const result = await pool.query(
      `UPDATE invoices SET status = $1, payment_date = $2 WHERE id = $3 AND deleted_at IS NULL RETURNING *`,
      [status, payDate, req.params.id]
    );
    if (!result.rows.length) return res.status(404).json({ error: 'Faktur tidak ditemukan' });
    await logAudit(req.params.id, result.rows[0].invoice_number, 'PAYMENT_STATUS', { status, payment_date: payDate });
    res.json({ ...result.rows[0], unmatchedProducts: [] });
  } catch (err) { sendServerError(res, err, 'invoices'); }
});

// SOFT DELETE — v1.64.1: sekarang MENARIK BALIK stok yang masuk dari faktur ini,
// konsisten dgn perilaku hapus nota (sales.js) yang sudah lama begini. Simetris
// dengan RESTORE di bawah lewat mutasi penanda 'faktur-cancelled'/'faktur-restored'.
router.delete('/:id', auth, roleGuard('direktur', 'admin'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // v1.64.1: existence + "belum di-trash" dicek di depan (dulu baru dicek lewat
    // hasil UPDATE di akhir) — WAJIB supaya delete dobel pada faktur yang sudah di
    // trash tidak ikut menarik stok dua kali (mirror guard is_deleted=FALSE sales.js).
    const snap = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [req.params.id]
    );
    if (!snap.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }
    const invoice = snap.rows[0];
    await client.query(
      `INSERT INTO invoice_audit_log (invoice_id, invoice_number, action, snapshot, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [req.params.id, invoice.invoice_number, 'DELETE', JSON.stringify(invoice), '']
    );

    // Include the initial stock-in and every later edit delta as one ownership
    // ledger. A negative net owner is reversed with an additive 'in' mutation.
    await lockInvoiceBatches(client, req.params.id);

    // Check after batch locks. If a sales transaction was already using a batch,
    // it finishes before this check; if it starts later, the batch lock blocks it
    // until this transaction commits or rolls back.
    const { rows: outgoing } = await client.query(
      `SELECT m.batch_id, m.reference_type, m.qty,
              o.id AS opname_id, o.system_qty, o.physical_qty, o.difference
       FROM inventory_mutations m
       JOIN inventory_batches b ON b.id = m.batch_id
       LEFT JOIN stock_opname o ON m.reference_type = 'opname'
         AND o.id = m.reference_id AND o.batch_id = m.batch_id
         AND o.product_id = m.product_id AND b.product_id = m.product_id
       WHERE b.source_ref = $1 AND m.type = 'out'
         AND (m.reference_id = $2 AND m.reference_type IN
           ('faktur', 'faktur-edit', 'faktur-cancelled', 'faktur-restored')) IS NOT TRUE`,
      [`invoice-${req.params.id}`, req.params.id]
    );
    const opnameOutByBatch = new Map();
    const opnameIds = new Set();
    for (const movement of outgoing) {
      const qty = Number(movement.qty);
      const validOpname = movement.opname_id && !opnameIds.has(movement.opname_id) && qty > 0
        && Number(movement.physical_qty) >= 0
        && Number(movement.difference) === -qty
        && Number(movement.system_qty) - Number(movement.physical_qty) === qty;
      if (!validOpname || invoice.purchase_order_id) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: movement.reference_type === 'opname'
            ? 'Faktur tidak bisa dipindahkan ke Trash: koreksi Stok Opname tidak cocok atau faktur terkait Surat Pesanan.'
            : 'Faktur tidak bisa dipindahkan ke Trash: batch ini sudah memiliki mutasi stok keluar di luar faktur.',
        });
      }
      opnameIds.add(movement.opname_id);
      const batchId = Number(movement.batch_id);
      opnameOutByBatch.set(batchId, (opnameOutByBatch.get(batchId) || 0) + qty);
    }

    const inMutations = await loadInvoiceOwnedNetByBatch(client, req.params.id);
    for (const batchId of opnameOutByBatch.keys()) {
      if (inMutations.filter((m) => m.batch_id === batchId).length !== 1) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Faktur tidak bisa dipindahkan ke Trash: batch Stok Opname tidak cocok dengan mutasi faktur.' });
      }
    }

    // Opname sudah mengurangi stok fisik. Reversal hanya boleh menarik sisa
    // stok yang terbukti cocok, agar Restore tidak menghidupkan stok opname.
    const reversals = [];
    for (const m of inMutations) {
      const { rows: [b] } = await client.query(
        'SELECT product_id, qty_current FROM inventory_batches WHERE id = $1 FOR UPDATE', [m.batch_id]
      );
      const opnameOut = opnameOutByBatch.get(m.batch_id) || 0;
      const qty = m.qty - opnameOut;
      if (opnameOut && (b?.qty_current == null || Number(b.product_id) !== m.product_id || qty < 0 || Number(b.qty_current) !== qty)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Faktur tidak bisa dipindahkan ke Trash: saldo batch #${m.batch_id} tidak cocok dengan koreksi Stok Opname.` });
      }
      if (!b || (qty > 0 && Number(b.qty_current) < qty)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Faktur tidak bisa dihapus: stok batch #${m.batch_id} sudah berkurang (tersedia ${b ? b.qty_current : 0}, butuh ${m.qty}). Koreksi lewat Stok Opname.`,
        });
      }
      if (qty !== 0) reversals.push({ ...m, qty });
    }

    // v1.64.1: tarik qty_current + catat mutasi penanda 'faktur-cancelled' (out),
    // simetris dgn 'nota-cancelled' (in) di sales.js — dipakai RESTORE utk hitung balik.
    for (const m of reversals) {
      const { rows: updatedBatchRows } = await client.query(
        'UPDATE inventory_batches SET qty_current = qty_current - $1 WHERE id = $2 RETURNING id',
        [m.qty, m.batch_id]
      );
      if (updatedBatchRows?.length === 0) {
        throw Object.assign(new Error(`Batch #${m.batch_id} untuk reversal faktur tidak ditemukan`), {
          code: 'INVOICE_BATCH_MISSING',
        });
      }
      await client.query(
        `INSERT INTO inventory_mutations
          (product_id, batch_id, type, qty, reference_type, reference_id, notes, created_by, invoice_line_key)
         VALUES ($1, $2, $3, $4, 'faktur-cancelled', $5, $6, $7, $8)`,
        [m.product_id, m.batch_id, m.qty > 0 ? 'out' : 'in', Math.abs(m.qty), req.params.id,
         `Reversal dari faktur ${invoice.invoice_number} dihapus`, req.user?.id || null, m.invoice_line_key || null]
      );
    }

    // v1.64.1 (mirror AUDIT-LS-05b): kembalikan jatah SP — qty yang ditarik dari
    // stok harus bisa diterima ulang lewat faktur lain. Dihitung dari inMutations
    // yang sudah dibaca di atas (tanpa query ulang, scope-nya sama).
    const purchaseOrderId = invoice.purchase_order_id || null;
    if (purchaseOrderId) {
      const qtyByProduct = new Map();
      for (const m of inMutations) {
        qtyByProduct.set(m.product_id, (qtyByProduct.get(m.product_id) || 0) + Number(m.qty));
      }
      for (const [productId, qty] of qtyByProduct) {
        await applyPurchaseOrderProductDelta(client, purchaseOrderId, productId, -qty);
      }
      await syncPurchaseOrderStatus(client, purchaseOrderId);
    }

    const result = await client.query(
      'UPDATE invoices SET deleted_at = NOW() WHERE id = $1 RETURNING *', [req.params.id]
    );
    await client.query('COMMIT');
    res.json({ message: 'Moved to trash', invoice: result.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    sendServerError(res, err, 'invoices');
  } finally { client.release(); }
});

// RESTORE — v1.64.1: dibungkus transaksi + mengembalikan stok yang ditarik saat
// soft delete (simetris dgn DELETE di atas / pola restore nota di sales.js).
router.put('/:id/restore', auth, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // v1.64.1: existence + "sedang di-trash" dicek di depan — cegah restore dobel
    // ikut menambah stok dua kali (mirror guard is_deleted=TRUE di sales.js).
    const { rows: [existing] } = await client.query(
      'SELECT * FROM invoices WHERE id = $1 AND deleted_at IS NOT NULL FOR UPDATE', [req.params.id]
    );
    if (!existing) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }

    // Lock every batch before calculating the outstanding cancellation effect.
    // A concurrent sale must finish before the restore decision is made.
    await lockInvoiceBatches(client, req.params.id);
    const reversals = await loadInvoiceCancellationNetByBatch(client, req.params.id);

    // Reverse the cancellation effect. This intentionally supports both
    // directions so a prior negative-balance edit remains fully auditable.
    for (const r of reversals) {
      const { rows: updatedBatchRows } = await client.query(
        'UPDATE inventory_batches SET qty_current = qty_current + $1 WHERE id = $2 RETURNING id',
        [toNumber(r.qty), r.batch_id]
      );
      if (updatedBatchRows.length !== 1) {
        throw Object.assign(new Error(`Batch #${r.batch_id} untuk restore faktur tidak ditemukan`), {
          code: 'INVOICE_BATCH_MISSING',
        });
      }
      await client.query(
        `INSERT INTO inventory_mutations
          (product_id, batch_id, type, qty, reference_type, reference_id, notes, created_by, invoice_line_key)
         VALUES ($1, $2, $3, $4, 'faktur-restored', $5, $6, $7, $8)`,
        [r.product_id, r.batch_id, r.qty > 0 ? 'in' : 'out', Math.abs(toNumber(r.qty)), req.params.id,
         `Restore faktur ${existing.invoice_number} dari trash`, req.user?.id || null, r.invoice_line_key || null]
      );
    }

    // v1.64.1: ambil lagi jatah SP yang tadi dikembalikan saat dihapus (kebalikan
    // AUDIT-LS-05b), per product_id dari reversals yang sudah dihitung di atas.
    const purchaseOrderId = existing.purchase_order_id || null;
    if (purchaseOrderId) {
      const qtyByProduct = new Map();
      for (const r of reversals) {
        qtyByProduct.set(r.product_id, (qtyByProduct.get(r.product_id) || 0) + Number(r.qty));
      }
      for (const [productId, qty] of qtyByProduct) {
        await applyPurchaseOrderProductDelta(client, purchaseOrderId, productId, qty);
      }
      await syncPurchaseOrderStatus(client, purchaseOrderId);
    }

    const result = await client.query(
      'UPDATE invoices SET deleted_at = NULL WHERE id = $1 RETURNING *', [req.params.id]
    );
    await client.query('COMMIT');
    await logAudit(req.params.id, result.rows[0].invoice_number, 'RESTORE', result.rows[0]);
    res.json({ message: 'Restored', invoice: result.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    sendServerError(res, err, 'invoices');
  } finally { client.release(); }
});

// PERMANENT DELETE
router.delete('/:id/permanent', auth, roleGuard('direktur', 'admin'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const snap = await client.query('SELECT * FROM invoices WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (!snap.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Not found' });
    }
    await client.query(
      `INSERT INTO invoice_audit_log (invoice_id, invoice_number, action, snapshot, note)
       VALUES ($1, $2, $3, $4, $5)`,
      [req.params.id, snap.rows[0].invoice_number, 'PERMANENT_DELETE', JSON.stringify(snap.rows[0]), '']
    );
    await lockInvoiceBatches(client, req.params.id);
    // AUDIT-LS-05a: tolak kalau batch faktur ini sudah dipakai keluar stok oleh nota —
    // menghapusnya bikin reversal edit/hapus nota jadi no-op senyap (stok hilang tanpa jejak).
    // Lifecycle mutations belonging to this invoice are not external stock usage.
    // This includes delta edits and restore/delete reversals; only an unrelated
    // outgoing mutation (for example a sales note) blocks permanent deletion.
    const { rows: usedByNota } = await client.query(
      `SELECT 1 FROM inventory_mutations m
       JOIN inventory_batches b ON b.id = m.batch_id
       WHERE b.source_ref = $1 AND m.type = 'out'
         AND m.reference_type NOT IN ('faktur', 'faktur-edit', 'faktur-cancelled', 'faktur-restored')
       LIMIT 1`,
      [`invoice-${req.params.id}`]
    );
    if (usedByNota.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'Faktur tidak bisa dihapus permanen: stok dari faktur ini sudah terpakai di nota penjualan. Koreksi lewat Stok Opname.',
      });
    }

    // AUDIT-LS-05b: return the net quantity owned by this invoice to the PO.
    // Delta edits and lifecycle reversals are included, so deleting a document
    // never returns the initial quantity twice or hides a negative correction.
    // The same net ownership is reversed in the inventory ledger below; the
    // original and correction mutations are intentionally retained.
    const inMutations = await loadInvoiceOwnedNetByBatch(client, req.params.id);
    const purchaseOrderId = snap.rows[0]?.purchase_order_id || null;
    if (purchaseOrderId) {
      const qtyByProduct = new Map();
      for (const mutation of inMutations) {
        qtyByProduct.set(
          mutation.product_id,
          (qtyByProduct.get(mutation.product_id) || 0) + toNumber(mutation.qty),
        );
      }
      for (const [productId, qty] of qtyByProduct) {
        await applyPurchaseOrderProductDelta(client, purchaseOrderId, productId, -qty);
      }
    }

    // Permanent delete is still a stock reversal, but it is not a license to
    // erase the ledger. Preserve every original/edit/lifecycle mutation and
    // append one final cancellation mutation for the outstanding ownership.
    // This keeps the audit trail reconstructable after the invoice row is gone.
    for (const mutation of inMutations) {
      const { rows: [batch] } = await client.query(
        'SELECT id, qty_current FROM inventory_batches WHERE id = $1 FOR UPDATE',
        [mutation.batch_id],
      );
      if (!batch || (mutation.qty > 0 && toNumber(batch.qty_current) < toNumber(mutation.qty))) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Faktur tidak bisa dihapus permanen: saldo batch #${mutation.batch_id} tidak cocok dengan ledger. Koreksi lewat Stok Opname.`,
        });
      }
      const { rows: updatedRows } = await client.query(
        `UPDATE inventory_batches
            SET qty_current = qty_current - $1
          WHERE id = $2 AND qty_current = $3
          RETURNING id, qty_current`,
        [mutation.qty, mutation.batch_id, toNumber(batch.qty_current)],
      );
      if (updatedRows.length !== 1) {
        throw Object.assign(new Error(`Saldo batch #${mutation.batch_id} berubah sebelum permanent delete`), {
          code: 'STALE_BATCH_BALANCE',
        });
      }
      await client.query(
        `INSERT INTO inventory_mutations
          (product_id, batch_id, type, qty, reference_type, reference_id, notes, created_by, invoice_line_key)
         VALUES ($1, $2, $3, $4, 'faktur-cancelled', $5, $6, $7, $8)`,
        [mutation.product_id, mutation.batch_id, mutation.qty > 0 ? 'out' : 'in',
         Math.abs(toNumber(mutation.qty)), req.params.id,
         `Reversal permanent delete faktur ${snap.rows[0].invoice_number}`,
         req.user?.id || null, mutation.invoice_line_key || null],
      );
    }

    const { rows: remainingBatches } = await client.query(
      'SELECT id, qty_current FROM inventory_batches WHERE source_ref = $1 FOR UPDATE',
      [`invoice-${req.params.id}`],
    );
    const nonZeroBatches = remainingBatches.filter((batch) => Math.abs(toNumber(batch.qty_current)) > 0.0001);
    if (nonZeroBatches.length > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Faktur tidak bisa dihapus permanen: saldo batch setelah reversal tidak nol. Rekonsiliasi ledger terlebih dahulu.',
        code: 'INVOICE_LEDGER_MISMATCH',
      });
    }
    await client.query(
      `UPDATE inventory_batches SET is_active = FALSE WHERE source_ref = $1`,
      [`invoice-${req.params.id}`]
    );
    await client.query('DELETE FROM invoice_items WHERE invoice_id = $1', [req.params.id]);
    await client.query('DELETE FROM invoices WHERE id = $1', [req.params.id]);
    if (purchaseOrderId) await syncPurchaseOrderStatus(client, purchaseOrderId);
    await client.query('COMMIT');
    res.json({ message: 'Permanently deleted' });
  } catch (err) {
    await client.query('ROLLBACK');
    if (deltaErrorStatus(err) >= 500) console.error('[invoices] permanent delete:', err);
    res.status(deltaErrorStatus(err)).json(responseForDeltaError(err));
  } finally { client.release(); }
});

module.exports = router;
