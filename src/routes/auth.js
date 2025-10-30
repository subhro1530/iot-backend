import express from "express";
import {
  hashPassword,
  comparePassword,
  signUserJwt,
  requireUser,
} from "../auth.js";
import { query } from "../db.js";

export const authRouter = express.Router();

authRouter.post("/register", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)
    return res.status(400).json({ error: "email and password required" });

  // Check uniqueness
  const exists = await query("select id from users where email=$1", [email]);
  if (exists.rows.length)
    return res.status(409).json({ error: "email exists" });

  const password_hash = await hashPassword(password);
  const { rows } = await query(
    "insert into users(email, password_hash) values($1,$2) returning id,email",
    [email, password_hash]
  );
  const token = signUserJwt({ id: rows[0].id });
  res.json({ token, user: rows[0] });
});

authRouter.post("/login", async (req, res) => {
  const { email, login, password } = req.body || {};
  const emailValue = email || login; // allow {login:"email"} for compatibility
  if (!emailValue || !password)
    return res.status(400).json({ error: "email and password required" });

  const { rows } = await query("select * from users where email=$1", [
    emailValue,
  ]);
  if (!rows.length)
    return res.status(401).json({ error: "invalid credentials" });
  const user = rows[0];
  const ok = await comparePassword(password, user.password_hash);
  if (!ok) return res.status(401).json({ error: "invalid credentials" });
  const token = signUserJwt({ id: user.id });
  res.json({
    token,
    user: { id: user.id, email: user.email },
  });
});

authRouter.get("/me", requireUser, async (req, res) => {
  const { rows } = await query(
    "select id,email,created_at from users where id=$1",
    [req.userId]
  );
  res.json(rows[0]);
});
