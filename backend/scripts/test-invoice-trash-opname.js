// Run from backend against a dedicated local database named invoice_trash_opname_test:
// INVOICE_TRASH_TEST_DATABASE_URL='postgresql://user@127.0.0.1:5432/invoice_trash_opname_test' node scripts/test-invoice-trash-opname.js
const assert = require('node:assert/strict');
const { once } = require('node:events');
const express = require('express');
const jwt = require('jsonwebtoken');
const { Client } = require('pg');
const supertest = require('supertest');

const DATABASE = 'invoice_trash_opname_test';
const PRODUCT_ID = 1;
const ADMIN_ID = 1;

function localDatabaseUrl() {
  const value = process.env.INVOICE_TRASH_TEST_DATABASE_URL;
  assert.ok(value, 'Set INVOICE_TRASH_TEST_DATABASE_URL to a dedicated local PostgreSQL database');
  const url = URL.parse(value);
  assert.ok(url, 'INVOICE_TRASH_TEST_DATABASE_URL is not a valid URL');
  assert.ok(['postgres:', 'postgresql:'].includes(url.protocol), 'Expected a PostgreSQL URL');
  assert.ok(['127.0.0.1', '[::1]'].includes(url.hostname), 'Use a literal loopback address');
  assert.equal(url.pathname, `/${DATABASE}`, `Use the dedicated database ${DATABASE}`);
  assert.ok(url.username && url.port, 'Specify a database user and port');
  assert.ok(!url.search && !url.hash, 'Connection options in the URL are not allowed');
  return value;
}

async function createTables(db) {
  await db.query(`
    CREATE TEMP TABLE purchase_orders (
      id serial PRIMARY KEY, status text NOT NULL, stock_received boolean, updated_at timestamp
    );
    CREATE TEMP TABLE purchase_order_items (
      id serial PRIMARY KEY, po_id integer REFERENCES purchase_orders(id), product_id integer,
      qty integer, received_qty integer, qty_in_unit numeric, received_qty_in_unit numeric
    );
    CREATE TEMP TABLE invoices (
      id serial PRIMARY KEY, invoice_number text NOT NULL, deleted_at timestamp,
      purchase_order_id integer REFERENCES purchase_orders(id)
    );
    CREATE TEMP TABLE invoice_audit_log (
      id serial PRIMARY KEY, invoice_id integer NOT NULL, invoice_number text,
      action text NOT NULL, snapshot jsonb, note text
    );
    CREATE TEMP TABLE invoice_items (
      id serial PRIMARY KEY, invoice_id integer REFERENCES invoices(id), product_id integer,
      product_name text, quantity integer, batch_number text, line_key text
    );
    CREATE TEMP TABLE inventory_batches (
      id serial PRIMARY KEY, product_id integer NOT NULL, batch_no text, qty_current integer NOT NULL,
      source_type text, source_ref text, is_active boolean DEFAULT true,
      created_at timestamp DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TEMP TABLE inventory_mutations (
      id serial PRIMARY KEY, product_id integer NOT NULL, batch_id integer REFERENCES inventory_batches(id),
      type text NOT NULL, qty integer NOT NULL, reference_type text, reference_id integer,
      notes text, created_by integer, invoice_line_key text, created_at timestamp DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TEMP TABLE stock_opname (
      id serial PRIMARY KEY, product_id integer NOT NULL, batch_id integer REFERENCES inventory_batches(id),
      system_qty integer NOT NULL, physical_qty integer NOT NULL, difference integer NOT NULL,
      notes text, opname_date date DEFAULT CURRENT_DATE, created_by integer,
      created_at timestamp DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

async function seedInvoice(db, invoiceNumber, purchaseOrderId = null) {
  const { rows: [{ id }] } = await db.query(`
    INSERT INTO invoices (invoice_number, purchase_order_id) VALUES ($1, $2) RETURNING id
  `, [invoiceNumber, purchaseOrderId]);
  const lineKey = `line-${id}`;
  await db.query(`
    INSERT INTO invoice_items (invoice_id, product_id, product_name, quantity, batch_number, line_key)
    VALUES ($1, $2, 'Test product', 120, $3, $4)
  `, [id, PRODUCT_ID, invoiceNumber, lineKey]);
  const { rows: [{ id: batchId }] } = await db.query(`
    INSERT INTO inventory_batches (product_id, batch_no, qty_current, source_type, source_ref)
    VALUES ($1, $2, 120, 'faktur', $3) RETURNING id
  `, [PRODUCT_ID, invoiceNumber, `invoice-${id}`]);
  await db.query(`
    INSERT INTO inventory_mutations
      (product_id, batch_id, type, qty, reference_type, reference_id, invoice_line_key)
    VALUES ($1, $2, 'in', 120, 'faktur', $3, $4)
  `, [PRODUCT_ID, batchId, id, lineKey]);
  return { id, batchId };
}

async function readState(db, { id, batchId }) {
  const { rows: [state] } = await db.query(`
    SELECT i.deleted_at IS NOT NULL AS trashed, b.qty_current AS qty
    FROM invoices i CROSS JOIN inventory_batches b WHERE i.id = $1 AND b.id = $2
  `, [id, batchId]);
  assert.ok(state, 'Invoice and its batch must still exist');
  const { rows: mutations } = await db.query(`
    SELECT batch_id, type, qty, reference_type, reference_id FROM inventory_mutations
    WHERE batch_id = $1 OR (reference_id = $2 AND reference_type IN ('faktur-cancelled', 'faktur-restored'))
    ORDER BY id
  `, [batchId, id]);
  return { ...state, mutations };
}

async function testRoutes(db, request, token) {
  const call = async (method, path, status, body) => {
    const pending = request[method](path).set('Authorization', `Bearer ${token}`);
    if (body) pending.send(body);
    const res = await pending;
    assert.equal(res.status, status, `${method.toUpperCase()} ${path}: ${JSON.stringify(res.body)}`);
    if (status >= 400) assert.ok(res.body.error, 'Expected an API error');
    return res.body;
  };
  const remove = (invoice, status = 200) => call('delete', `/api/invoices/${invoice.id}`, status);
  const restore = (invoice, status = 200) => call('put', `/api/invoices/${invoice.id}/restore`, status);
  const opname = async (invoice, physicalQty) => {
    const [record] = await call('post', '/api/inventory/opname', 201, {
      items: [{ batch_id: invoice.batchId, physical_qty: physicalQty }],
    });
    assert.equal(record.system_qty, 120);
    assert.equal(record.physical_qty, physicalQty);
    return record.id;
  };
  const reversal = (invoice, type, qty, referenceType) => ({
    batch_id: invoice.batchId, type, qty, reference_type: referenceType, reference_id: invoice.id,
  });

  const roundTrip = async (invoice, qty, checkRepeats = false) => {
    const before = await readState(db, invoice);
    assert.equal(before.qty, qty);
    assert.equal(before.trashed, false);
    const cancelled = qty === 0 ? [] : [reversal(invoice, 'out', qty, 'faktur-cancelled')];
    const restored = qty === 0 ? [] : [reversal(invoice, 'in', qty, 'faktur-restored')];

    await remove(invoice);
    const inTrash = { trashed: true, qty: 0, mutations: [...before.mutations, ...cancelled] };
    assert.deepEqual(await readState(db, invoice), inTrash);
    if (checkRepeats) {
      await remove(invoice, 404);
      assert.deepEqual(await readState(db, invoice), inTrash);
    }

    await restore(invoice);
    const active = { ...before, mutations: [...inTrash.mutations, ...restored] };
    assert.deepEqual(await readState(db, invoice), active);
    if (checkRepeats) {
      await restore(invoice, 404);
      assert.deepEqual(await readState(db, invoice), active);
    }
  };
  const assertBlocked = async (invoice) => {
    const before = await readState(db, invoice);
    await remove(invoice, 400);
    assert.deepEqual(await readState(db, invoice), before);
  };

  const scenarios = [
    ['verified full opname stays at zero through delete and restore', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-ZERO');
      await opname(invoice, 0);
      await roundTrip(invoice, 0, true);
      const before = await readState(db, invoice);
      await call('delete', `/api/invoices/${invoice.id}/permanent`, 400);
      assert.deepEqual(await readState(db, invoice), before);
    }],
    ['invoice without opname remains reversible for all 120 units', async () => {
      await roundTrip(await seedInvoice(db, 'TEST-NO-OPNAME'), 120);
    }],
    ['verified partial opname reverses only the remaining 50 units', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-PARTIAL');
      await opname(invoice, 50);
      await roundTrip(invoice, 50);
      await roundTrip(invoice, 50);
    }],
    ['a verified opname does not override a mismatch in the current balance', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-BALANCE');
      await opname(invoice, 50);
      await db.query('UPDATE inventory_batches SET qty_current = 49 WHERE id = $1', [invoice.batchId]);
      await assertBlocked(invoice);
    }],
    ['opname cannot offset an invoice ledger that names the wrong product', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-WRONG-PRODUCT');
      await opname(invoice, 50);
      await db.query(`UPDATE inventory_mutations SET product_id = 2
        WHERE batch_id = $1 AND reference_type = 'faktur'`, [invoice.batchId]);
      await assertBlocked(invoice);
    }],
    ['an outgoing invoice edit belonging to another invoice is still blocked', async () => {
      const invoice = await seedInvoice(db, 'TEST-FOREIGN-EDIT');
      const other = await seedInvoice(db, 'TEST-OTHER-INVOICE');
      await opname(invoice, 50);
      await db.query(`INSERT INTO inventory_mutations (product_id, batch_id, type, qty, reference_type, reference_id)
        VALUES ($1, $2, 'out', 10, 'faktur-edit', $3), ($1, $2, 'in', 10, 'faktur-edit', $3)`,
      [PRODUCT_ID, invoice.batchId, other.id]);
      await assertBlocked(invoice);
    }],
    ['a nota stock-out is still blocked even with a verified opname', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-NOTA');
      await opname(invoice, 50);
      // Offset the sale so a stock shortfall cannot mask a missing nota guard.
      await db.query(`
        INSERT INTO inventory_mutations (product_id, batch_id, type, qty, reference_type, reference_id)
        VALUES ($1, $2, 'out', 10, 'nota', 100), ($1, $2, 'in', 10, 'nota-cancelled', 100)
      `, [PRODUCT_ID, invoice.batchId]);
      await assertBlocked(invoice);
    }],
    ['an opname for a different batch of the same product cannot verify the movement', async () => {
      const invoice = await seedInvoice(db, 'TEST-OPNAME-MISMATCH');
      const otherInvoice = await seedInvoice(db, 'TEST-OPNAME-OTHER-BATCH');
      const opnameId = await opname(invoice, 0);
      await db.query('UPDATE stock_opname SET batch_id = $1 WHERE id = $2', [otherInvoice.batchId, opnameId]);
      await assertBlocked(invoice);
    }],
    ['a PO-linked invoice with verified opname is blocked without returning PO quantity', async () => {
      const { rows: [{ id: poId }] } = await db.query(`
        INSERT INTO purchase_orders (status, stock_received) VALUES ('received', true) RETURNING id
      `);
      await db.query(`
        INSERT INTO purchase_order_items (po_id, product_id, qty, received_qty) VALUES ($1, $2, 120, 120)
      `, [poId, PRODUCT_ID]);
      const invoice = await seedInvoice(db, 'TEST-OPNAME-PO', poId);
      await opname(invoice, 50);
      await assertBlocked(invoice);
      const { rows } = await db.query(`
        SELECT p.status, p.stock_received, i.received_qty
        FROM purchase_orders p JOIN purchase_order_items i ON i.po_id = p.id WHERE p.id = $1
      `, [poId]);
      assert.deepEqual(rows, [{ status: 'received', stock_received: true, received_qty: 120 }]);
    }],
  ];

  for (const [name, test] of scenarios) {
    try {
      await test();
      console.log(`PASS: ${name}`);
    } catch (err) {
      console.error(`FAIL: ${name}`, err);
      process.exitCode = 1;
    }
  }
}

async function run() {
  process.env.NODE_ENV = 'test';
  process.env.JWT_SECRET = 'invoice-trash-opname-regression';
  const db = new Client({
    connectionString: localDatabaseUrl(),
    options: '-c search_path=pg_temp,pg_catalog',
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
  try {
    await db.connect();
    const { rows: [connection] } = await db.query(`
      SELECT current_database() AS name,
             inet_server_addr() IN ('127.0.0.1'::inet, '::1'::inet) AS loopback
    `);
    assert.deepEqual(connection, { name: DATABASE, loopback: true });
    await createTables(db);

    // Use the same connection for route transactions and assertions: the temp tables
    // are private to this session and disappear when it closes.
    const databasePath = require.resolve('../config/database');
    const query = db.query.bind(db);
    require.cache[databasePath] = {
      id: databasePath,
      filename: databasePath,
      loaded: true,
      exports: { query, connect: async () => ({ query, release() {} }) },
    };

    const app = express();
    app.use(express.json());
    app.use('/api/invoices', require('../routes/invoices'));
    app.use('/api/inventory', require('../routes/inventory'));
    const token = jwt.sign({ id: ADMIN_ID, username: 'test-admin', role: 'admin' }, process.env.JWT_SECRET);
    const server = app.listen(0, '127.0.0.1');
    try {
      await once(server, 'listening');
      await testRoutes(db, supertest(server), token);
    } finally {
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    await db.end();
  }
}

run().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
