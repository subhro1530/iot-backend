import express from "express";
import { query } from "../db.js";
import {
  comparePassword,
  hashPassword,
  requireUser,
  requireDeviceOrOwner,
  signDeviceJwt,
  ensureDeviceOwnership,
} from "../auth.js";

export const devicesRouter = express.Router();

// Homes
devicesRouter.post("/homes", requireUser, async (req, res) => {
  const { name } = req.body || {};
  if (!name) return res.status(400).json({ error: "name required" });
  const { rows } = await query(
    "insert into homes(user_id,name) values($1,$2) returning *",
    [req.userId, name]
  );
  res.json(rows[0]);
});
devicesRouter.get("/homes", requireUser, async (req, res) => {
  const { rows } = await query(
    "select * from homes where user_id=$1 order by created_at desc",
    [req.userId]
  );
  res.json(rows);
});

// Public list of devices (minimal info)
devicesRouter.get("/public", async (req, res) => {
  const { rows } = await query(
    "select id,name,location_label,location_lat,location_lng,created_at from devices order by created_at desc limit 200",
    []
  );
  res.json(rows);
});

// Device bootstrap (from Raspberry Pi)
devicesRouter.post("/bootstrap", async (req, res) => {
  const { name, devicePassword, piSerial, location } = req.body || {};
  if (!name || !devicePassword)
    return res.status(400).json({ error: "name and devicePassword required" });
  const device_password_hash = await hashPassword(devicePassword);
  const { rows } = await query(
    `insert into devices(name, device_password_hash, pi_serial, location_label, location_lat, location_lng, last_seen_at)
     values($1,$2,$3,$4,$5,$6, now()) returning *`,
    [
      name,
      device_password_hash,
      piSerial || null,
      location?.label || null,
      location?.lat || null,
      location?.lng || null,
    ]
  );
  await query(
    "insert into device_configs(device_id) values($1) on conflict (device_id) do nothing",
    [rows[0].id]
  );
  res.json({ device: rows[0] });
});

// Device authenticates to get device token (for pushing sensor data)
devicesRouter.post("/:id/auth", async (req, res) => {
  const { id } = req.params;
  const { devicePassword } = req.body || {};
  const { rows } = await query(
    "select id, device_password_hash from devices where id=$1",
    [id]
  );
  if (!rows.length) return res.status(404).json({ error: "device not found" });
  const ok = await comparePassword(
    devicePassword || "",
    rows[0].device_password_hash
  );
  if (!ok) return res.status(401).json({ error: "invalid password" });
  const { token, jti } = signDeviceJwt(id);
  await query("insert into device_tokens(device_id, token_jti) values($1,$2)", [
    id,
    jti,
  ]);
  res.json({ token });
});

// Claim device by user into a home
devicesRouter.post("/:id/claim", requireUser, async (req, res) => {
  const { id } = req.params;
  const { devicePassword, homeId } = req.body || {};
  const d = await query("select * from devices where id=$1", [id]);
  if (!d.rows.length)
    return res.status(404).json({ error: "device not found" });
  const ok = await comparePassword(
    devicePassword || "",
    d.rows[0].device_password_hash
  );
  if (!ok) return res.status(401).json({ error: "invalid password" });
  if (homeId) {
    const h = await query("select id from homes where id=$1 and user_id=$2", [
      homeId,
      req.userId,
    ]);
    if (!h.rows.length) return res.status(400).json({ error: "invalid home" });
  }
  await query(
    "insert into device_claims(device_id,user_id,home_id) values($1,$2,$3) on conflict do nothing",
    [id, req.userId, homeId || null]
  );
  res.json({ status: "claimed", deviceId: id, homeId: homeId || null });
});

// My devices (with config)
devicesRouter.get("/", requireUser, async (req, res) => {
  const { rows } = await query(
    `select d.*, dc.food_category, dc.temp_threshold_c, dc.humidity_threshold, dc.gas_ppm_threshold, dc.weight_min_g
     from devices d
     join device_claims c on c.device_id=d.id
     left join device_configs dc on dc.device_id=d.id
     where c.user_id=$1
     order by d.created_at desc`,
    [req.userId]
  );
  res.json(rows);
});

// Update device name or password (owner only)
devicesRouter.patch(
  "/:id",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { name, newDevicePassword } = req.body || {};
    let sets = [];
    let params = [];
    if (name) {
      params.push(name);
      sets.push(`name=$${params.length}`);
    }
    if (newDevicePassword) {
      const h = await hashPassword(newDevicePassword);
      params.push(h);
      sets.push(`device_password_hash=$${params.length}`);
    }
    if (!sets.length) return res.json({ updated: false });
    params.push(id);
    const { rows } = await query(
      `update devices set ${sets.join(",")}, last_seen_at=now() where id=$${
        params.length
      } returning *`,
      params
    );
    res.json({ updated: true, device: rows[0] });
  }
);

// Update device location (device or owner)
devicesRouter.post("/:id/location", requireDeviceOrOwner, async (req, res) => {
  const { id } = req.params;
  if (req.deviceIdAuth && req.deviceIdAuth !== id)
    return res.status(403).json({ error: "wrong device" });
  const { label, lat, lng } = req.body || {};
  const { rows } = await query(
    "update devices set location_label=$1, location_lat=$2, location_lng=$3, last_seen_at=now() where id=$4 returning *",
    [label || null, lat || null, lng || null, id]
  );
  res.json(rows[0]);
});

// Get/Put device config (thresholds/category)
devicesRouter.get(
  "/:id/config",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { rows } = await query(
      "select * from device_configs where device_id=$1",
      [id]
    );
    res.json(rows[0] || null);
  }
);
devicesRouter.put(
  "/:id/config",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const {
      food_category,
      temp_threshold_c,
      humidity_threshold,
      gas_ppm_threshold,
      weight_min_g,
    } = req.body || {};
    const { rows } = await query(
      `insert into device_configs(device_id, food_category, temp_threshold_c, humidity_threshold, gas_ppm_threshold, weight_min_g)
     values($1,$2,$3,$4,$5,$6)
     on conflict(device_id) do update set
      food_category=excluded.food_category,
      temp_threshold_c=excluded.temp_threshold_c,
      humidity_threshold=excluded.humidity_threshold,
      gas_ppm_threshold=excluded.gas_ppm_threshold,
      weight_min_g=excluded.weight_min_g,
      updated_at=now()
     returning *`,
      [
        id,
        food_category || "general",
        temp_threshold_c ?? 30,
        humidity_threshold ?? 80,
        gas_ppm_threshold ?? 300,
        weight_min_g ?? 10,
      ]
    );
    res.json(rows[0]);
  }
);
