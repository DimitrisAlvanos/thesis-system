require("dotenv").config();
const bcrypt = require("bcrypt");
const db = require("./db");

async function upsertUser(username, password, role) {
  const hash = await bcrypt.hash(password, 10);

  await db.query(
    `INSERT INTO users (username, password_hash, role)
     VALUES (?, ?, ?)
     ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), role = VALUES(role)`,
    [username, hash, role]
  );

  console.log("OK ->", username, password, role);
}

(async () => {
  try {
    await upsertUser("student1", "1234", "STUDENT");
    await upsertUser("student2", "1234", "STUDENT");
    await upsertUser("student3", "1234", "STUDENT");
    await upsertUser("student4", "1234", "STUDENT");
    await upsertUser("student5", "1234", "STUDENT");
    await upsertUser("student6", "1234", "STUDENT");
    await upsertUser("student7", "1234", "STUDENT");
    await upsertUser("student8", "1234", "STUDENT");
    await upsertUser("student9", "1234", "STUDENT");
    await upsertUser("student10", "1234", "STUDENT");
    await upsertUser("instructor1", "1234", "INSTRUCTOR");
    await upsertUser("instructor2", "1234", "INSTRUCTOR");
    await upsertUser("instructor3", "1234", "INSTRUCTOR");
    await upsertUser("instructor4", "1234", "INSTRUCTOR");
    await upsertUser("instructor5", "1234", "INSTRUCTOR");

    await upsertUser("secret1", "1234", "SECRETARIAT");
  } catch (e) {
    console.error("Seed error:", e);
  } finally {
    process.exit(0);
  }
})();
