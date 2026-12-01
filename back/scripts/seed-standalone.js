/**
 * CR-053 (standalone edition): the company, its Owner and the box enroll key from
 * back/.env (scripts/_seed-standalone.js) — on its own. `npm run db:data` runs it after
 * the demo load, which empties the companies; setup-database*.js call the same seed.
 *
 * Usage: node scripts/seed-standalone.js
 */

import "dotenv/config";
import mysql from "mysql2/promise";
import moment from "moment-timezone";
import { seedStandalone } from "./_seed-standalone.js";

async function main() {
  let connection;
  try {
    connection = await mysql.createConnection({
      host: process.env.DB_HOST,
      port: parseInt(process.env.DB_PORT || "3306"),
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_DATABASE,
    });
    const timestamp = moment().tz(process.env.TIMEZONE || "Asia/Manila").format("YYYY-MM-DD HH:mm:ss");
    console.log("\n🏢 The company, its Owner and the box enroll key...");
    await seedStandalone(connection, { timestamp });
  } catch (error) {
    console.error("\n❌ Standalone setup failed:", error.message);
    process.exit(1);
  } finally {
    if (connection) await connection.end();
  }
}

main();
