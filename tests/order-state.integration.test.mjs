import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { applyMigrations } from "../scripts/db-migrate.mjs";
import { createMarketplace } from "../lib/marketplace.mjs";

test("database checks order/payment pairs and final inventory state", { skip: !process.env.TEST_DATABASE_URL }, async t => {
  const client = new pg.Client({ connectionString: process.env.TEST_DATABASE_URL, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    await client.query("BEGIN");
    const schema = "state_" + randomUUID().replaceAll("-", "");
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET LOCAL search_path TO ${schema}`);
    await applyMigrations(client);
    const { rows: users } = await client.query("INSERT INTO users(username,email,password_hash) VALUES ('seller','seller@test.test',$1),('buyer','buyer@test.test',$1) RETURNING id", ["$2a$10$" + "a".repeat(53)]);
    const [seller, buyer] = users.map(user => user.id);
    const photo = "https://example.test/game.jpg";
    await client.query("INSERT INTO uploads(owner_id,url,size_bytes) VALUES($1,$2,100)", [seller, photo]);
    async function flush() {
      await client.query("SET CONSTRAINTS ALL IMMEDIATE");
      await client.query("SET CONSTRAINTS ALL DEFERRED");
    }
    const db = {
      query: (...args) => client.query(...args),
      withTransaction: async callback => {
        await client.query("SAVEPOINT service_transaction");
        try {
          const result = await callback(client);
          await flush();
          await client.query("RELEASE SAVEPOINT service_transaction");
          return result;
        } catch (error) {
          await client.query("ROLLBACK TO SAVEPOINT service_transaction");
          await client.query("RELEASE SAVEPOINT service_transaction");
          throw error;
        }
      },
    };
    const market = createMarketplace(db);
    const listing = await market.create(seller, { title: "Game", platform: "PS5", format: "disc", condition: "good", pricePaise: 10000, description: "A physical game in its original case.", photos: [photo] });
    await flush();

    async function rejectsState(change) {
      await client.query("SAVEPOINT bad_state");
      try {
        await assert.rejects(async () => { await change(); await flush(); }, error => error.code === "23514");
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT bad_state");
        await client.query("RELEASE SAVEPOINT bad_state");
      }
    }
    await t.test("copies cannot be reserved or sold without an active order", async () => {
      for (const status of ["reserved", "sold"]) {
        await rejectsState(() => client.query("UPDATE listings SET status=$2 WHERE id=$1", [listing.id, status]));
      }
    });
    await t.test("migration refuses inconsistent existing inventory without changing it", async () => {
      const sql = await readFile(new URL("../db/migrations/007_order_state_consistency.sql", import.meta.url), "utf8");
      await client.query("SAVEPOINT migration_review");
      try {
        await client.query("ALTER TABLE orders DROP CONSTRAINT orders_status_payment_consistent");
        await client.query("UPDATE listings SET status='sold' WHERE id=$1", [listing.id]);
        await assert.rejects(client.query(sql), error => error.code === "23514" && /need review/.test(error.message));
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT migration_review");
        await client.query("RELEASE SAVEPOINT migration_review");
      }
      assert.equal((await market.detail(listing.id)).status, "available");
    });
    const input = { listingId: listing.id, checkoutKey: randomUUID(), shipping: { name: "Buyer Name", address: "123 Test Street", city: "Pune", state: "Maharashtra", postalCode: "411001", phone: "9999999999" } };
    let order = await market.checkout(buyer, input);
    await t.test("reservation commits only after both order and listing updates", async () => {
      assert.equal(order.status, "pending");
      assert.equal((await market.detail(listing.id)).status, "reserved");
      await rejectsState(() => client.query("UPDATE listings SET status='available' WHERE id=$1", [listing.id]));
      await rejectsState(() => client.query("UPDATE listings SET status='removed' WHERE id=$1", [listing.id]));
      await rejectsState(() => client.query("DELETE FROM orders WHERE id=$1", [order.id]));
    });
    await t.test("incompatible order and payment statuses are rejected", async () => {
      for (const [status, payment] of [["pending", "paid"], ["confirmed", "pending"], ["completed", "failed"], ["cancelled", "pending"]]) {
        await rejectsState(() => client.query("UPDATE orders SET status=$2,payment_status=$3 WHERE id=$1", [order.id, status, payment]));
      }
    });
    await t.test("cancellation releases the copy and permits a new reservation", async () => {
      const cancelled = await market.settle(buyer, order.id, "cancel");
      assert.equal(cancelled.payment_status, "failed");
      assert.equal((await market.detail(listing.id)).status, "available");
      order = await market.checkout(buyer, { ...input, checkoutKey: randomUUID() });
    });
    await t.test("captured payment and completion keep the copy sold", async () => {
      const paid = await market.settle(buyer, order.id, "success");
      assert.equal(paid.status, "confirmed");
      assert.equal((await market.detail(listing.id)).status, "sold");
      await client.query("UPDATE orders SET status='completed' WHERE id=$1", [order.id]);
      await flush();
      await rejectsState(() => client.query("UPDATE listings SET status='available' WHERE id=$1", [listing.id]));
      await rejectsState(() => client.query("UPDATE orders SET status='cancelled',payment_status='failed' WHERE id=$1", [order.id]));
    });
    await t.test("a transaction may release inventory before cancelling the order", async () => {
      await client.query("SAVEPOINT reverse_order");
      try {
        await client.query("UPDATE listings SET status='available' WHERE id=$1", [listing.id]);
        await client.query("UPDATE orders SET status='cancelled',payment_status='refunded' WHERE id=$1", [order.id]);
        await flush();
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT reverse_order");
        await client.query("RELEASE SAVEPOINT reverse_order");
      }
    });
  } finally {
    await client.query("ROLLBACK");
    await client.end();
  }
});
