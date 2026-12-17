import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseSQL } from "./parser.js";

const example = readFileSync(new URL("../examples/users-orders.sql", import.meta.url), "utf8");

const tableNames = (schema) => schema.tables.map((t) => t.name);
const column = (table, name) => table.columns.find((c) => c.name === name);

test("example DDL: tables, columns, foreign key, check constraint, index", () => {
  const schema = parseSQL(example);
  assert.deepEqual(tableNames(schema), ["users", "orders"]);

  const [users, orders] = schema.tables;
  assert.deepEqual(users.columns.map((c) => c.name), ["id", "email", "created_at"]);
  assert.equal(column(users, "id").pk, true);
  assert.equal(column(users, "email").unique, true);
  assert.equal(column(users, "email").nullable, false);
  assert.equal(column(users, "created_at").type, "TIMESTAMPTZ");
  assert.equal(column(users, "created_at").default, "now()");

  assert.deepEqual(orders.foreignKeys, [{ columns: ["user_id"], refTable: "users", refColumns: ["id"] }]);
  assert.deepEqual(column(orders, "user_id").references, { table: "users", column: "id", onDelete: "CASCADE" });
  assert.equal(column(orders, "status").default, "'pending'");
  assert.deepEqual(orders.constraints, [{ type: "CHECK", name: "chk_orders_total", expression: "(total_cents >= 0)" }]);

  assert.deepEqual(schema.indexes, [
    { name: "idx_orders_user_id", table: "orders", unique: false, columns: ["user_id"], partial: null },
  ]);
});

test("unsupported statements are skipped without error", () => {
  const sql = `${example}
ALTER TABLE orders ADD CONSTRAINT fk_orders_user_again FOREIGN KEY (user_id) REFERENCES users (id);
CREATE VIEW recent_orders AS SELECT * FROM orders;
CREATE INDEX idx_users_email_trgm ON users USING gin (email);`;

  const schema = parseSQL(sql);
  assert.deepEqual(tableNames(schema), ["users", "orders"]);
  // The ALTER TABLE foreign key is not added; only the inline one remains.
  assert.equal(schema.tables[1].foreignKeys.length, 1);
  // An index with USING is not recognised.
  assert.deepEqual(schema.indexes.map((i) => i.name), ["idx_orders_user_id"]);
});

test("quoted and schema-qualified identifiers are skipped", () => {
  const schema = parseSQL(`
CREATE TABLE "Order Items" (id BIGINT PRIMARY KEY);
CREATE TABLE public.customers (id BIGINT PRIMARY KEY);
CREATE TABLE line_items (
    id          BIGINT PRIMARY KEY,
    "Unit Price" NUMERIC(10,2),
    quantity    INTEGER NOT NULL
);`);

  assert.deepEqual(tableNames(schema), ["line_items"]);
  assert.deepEqual(schema.tables[0].columns.map((c) => c.name), ["id", "quantity"]);
});
