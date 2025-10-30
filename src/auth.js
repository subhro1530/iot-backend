import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import { query } from "./db.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev_secret";

export async function hashPassword(pw) {
  const salt = await bcrypt.genSalt(10);
  return bcrypt.hash(pw, salt);
}
export async function comparePassword(pw, hash) {
  return bcrypt.compare(pw, hash);
}

export function signUserJwt(user) {
  return jwt.sign({ sub: user.id, type: "user" }, JWT_SECRET, {
    expiresIn: "7d",
  });
}
export function signDeviceJwt(deviceId) {
  const jti = crypto.randomUUID();
  return {
    token: jwt.sign({ sub: deviceId, type: "device", jti }, JWT_SECRET, {
      expiresIn: "30d",
    }),
    jti,
  };
}

export function requireUser(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Unauthorized" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    if (payload.type !== "user") throw new Error("wrong token");
    req.userId = payload.sub;
    next();
  } catch {
    return res.status(401).json({ error: "Unauthorized" });
  }
}

export function requireDeviceOrOwner(req, res, next) {
  const h = req.headers.authorization || "";
  if (h.startsWith("Bearer ")) {
    try {
      const payload = jwt.verify(h.slice(7), JWT_SECRET);
      if (payload.type === "device") {
        req.deviceIdAuth = payload.sub;
        req.deviceJti = payload.jti;
        return next();
      }
      if (payload.type === "user") {
        req.userId = payload.sub;
        return next();
      }
    } catch {
      return res.status(401).json({ error: "Unauthorized" });
    }
  }
  return res.status(401).json({ error: "Unauthorized" });
}

export async function ensureDeviceOwnership(req, res, next) {
  // User must own device to proceed
  if (!req.userId) return res.status(401).json({ error: "Unauthorized" });
  const { id } = req.params;
  const { rows } = await query(
    "select 1 from device_claims where user_id=$1 and device_id=$2",
    [req.userId, id]
  );
  if (!rows.length) return res.status(403).json({ error: "Forbidden" });
  next();
}
