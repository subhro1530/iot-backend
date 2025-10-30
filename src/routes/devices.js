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
import { classifyExpiry } from "../utils/spoilage.js";
import { summarizeVisionItems, agentAnswer } from "../services/gemini.js";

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

// DELETE a home (owner only)
devicesRouter.delete("/homes/:homeId", requireUser, async (req, res) => {
  const { homeId } = req.params;
  const h = await query("select id from homes where id=$1 and user_id=$2", [
    homeId,
    req.userId,
  ]);
  if (!h.rows.length) return res.status(404).json({ error: "home not found" });
  await query("delete from homes where id=$1 and user_id=$2", [
    homeId,
    req.userId,
  ]);
  res.json({ deleted: true, homeId });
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

// DELETE a device (owner only, cascades)
devicesRouter.delete(
  "/:id",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    await query("delete from devices where id=$1", [id]);
    res.json({
      deleted: true,
      deviceId: id,
      cascade: ["claims", "configs", "readings", "outputs", "items", "tokens"],
    });
  }
);

// Bulk delete readings by type (owner or device)
devicesRouter.delete(
  "/:id/readings",
  requireDeviceOrOwner,
  async (req, res) => {
    const { id } = req.params;
    if (req.deviceIdAuth && req.deviceIdAuth !== id)
      return res.status(403).json({ error: "wrong device" });
    const { type, before } = req.query;
    const beforeTs = before ? new Date(String(before)) : null;
    const tables = {
      dht11: "dht11_readings",
      mq2: "mq2_readings",
      hx711: "hx711_readings",
      webcam: "webcam_analyses",
      outputs: "outputs",
    };
    const t = tables[type];
    if (!t) return res.status(400).json({ error: "invalid type" });
    let sql = `delete from ${t} where device_id=$1`;
    const params = [id];
    if (beforeTs) {
      params.push(beforeTs);
      sql += ` and ts < $2`;
    }
    const { rowCount } = await query(sql, params);
    res.json({
      type,
      deletedCount: rowCount,
      before: beforeTs?.toISOString() || null,
    });
  }
);

// ========== INVENTORY ==========

// Create item manually (owner)
devicesRouter.post(
  "/:id/items",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { name, brand, barcode, mfd, expd, quantity, unit, notes, source } =
      req.body || {};
    if (!name) return res.status(400).json({ error: "name required" });
    const cls = classifyExpiry(expd);
    const { rows } = await query(
      `insert into items(device_id,name,brand,barcode,mfd,expd,quantity,unit,status,source,notes)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [
        id,
        name,
        brand || null,
        barcode || null,
        mfd || null,
        expd || null,
        quantity ?? 1,
        unit || "unit",
        cls.status,
        source || "manual",
        notes || null,
      ]
    );
    res.json({ item: rows[0] });
  }
);

// List items (owner)
devicesRouter.get(
  "/:id/items",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { rows } = await query(
      "select * from items where device_id=$1 order by coalesce(expd, '2999-12-31') asc, created_at desc",
      [id]
    );
    const counts = rows.reduce((acc, r) => {
      acc[r.status] = (acc[r.status] || 0) + 1;
      return acc;
    }, {});
    res.json({ items: rows, counts });
  }
);

// Update item (owner)
devicesRouter.patch(
  "/:id/items/:itemId",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id, itemId } = req.params;
    const allowed = [
      "name",
      "brand",
      "barcode",
      "mfd",
      "expd",
      "quantity",
      "unit",
      "status",
      "notes",
    ];
    const sets = [];
    const params = [];
    for (const k of allowed) {
      if (k in (req.body || {})) {
        let v = req.body[k];
        if (k === "expd") {
          const cls = classifyExpiry(v);
          sets.push(`status=$${params.length + 2}`); // we'll push after expd
        }
        params.push(v);
        sets.push(`${k}=$${params.length}`);
      }
    }
    if (!sets.length) return res.json({ updated: false });
    const sql = `update items set ${sets.join(
      ","
    )}, updated_at=now() where id=$${params.length + 1} and device_id=$${
      params.length + 2
    } returning *`;
    const { rows } = await query(sql, [...params, itemId, id]);
    res.json({ updated: !!rows[0], item: rows[0] || null });
  }
);

// Delete item (owner)
devicesRouter.delete(
  "/:id/items/:itemId",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id, itemId } = req.params;
    const { rowCount } = await query(
      "delete from items where id=$1 and device_id=$2",
      [itemId, id]
    );
    res.json({ deleted: rowCount > 0, itemId });
  }
);

// Barcode scan (device or owner)
devicesRouter.post(
  "/:id/items/barcode-scan",
  requireDeviceOrOwner,
  async (req, res) => {
    const { id } = req.params;
    if (req.deviceIdAuth && req.deviceIdAuth !== id)
      return res.status(403).json({ error: "wrong device" });
    const { barcode, timestamp, locationOverride } = req.body || {};
    if (!barcode) return res.status(400).json({ error: "barcode required" });

    // naive GS1 parsing if in AI form e.g., (01)(17)(11)
    let parsed = { gtin: null, mfd: null, expd: null };
    try {
      const ai = String(barcode);
      const m = {
        gtin: ai.match(/\(01\)\s*([0-9]{14})/),
        exp: ai.match(/\(17\)\s*([0-9]{6})/), // YYMMDD
        mfd: ai.match(/\(11\)\s*([0-9]{6})/),
      };
      if (m.gtin) parsed.gtin = m.gtin[1];
      if (m.exp) {
        const s = m.exp[1];
        parsed.expd = `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
      }
      if (m.mfd) {
        const s = m.mfd[1];
        parsed.mfd = `20${s.slice(0, 2)}-${s.slice(2, 4)}-${s.slice(4, 6)}`;
      }
    } catch {}

    const name = "Unknown Item";
    const cls = classifyExpiry(parsed.expd);
    const { rows } = await query(
      `insert into items(device_id,name,brand,barcode,mfd,expd,quantity,unit,status,source,notes)
     values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
      [
        id,
        name,
        null,
        barcode,
        parsed.mfd,
        parsed.expd,
        1,
        "unit",
        cls.status,
        "barcode",
        locationOverride || null,
      ]
    );

    let buzzerTriggered = false;
    if (cls.status === "expired") {
      await query(
        "insert into outputs(device_id, ts, led_on, buzzer_on, spoilage_score) values($1, $2, $3, $4, $5)",
        [id, new Date(timestamp || Date.now()), true, true, 85]
      );
      buzzerTriggered = true;
    }
    res.json({
      item: rows[0],
      parsed,
      expired: cls.status === "expired",
      buzzerTriggered,
    });
  }
);

// Vision items (device or owner)
devicesRouter.post(
  "/:id/items/vision",
  requireDeviceOrOwner,
  async (req, res) => {
    const { id } = req.params;
    if (req.deviceIdAuth && req.deviceIdAuth !== id)
      return res.status(403).json({ error: "wrong device" });
    const { image_url, items } = req.body || {};
    if (!Array.isArray(items) || !items.length)
      return res.status(400).json({ error: "items required" });
    const created = [];
    for (const it of items) {
      const cls = classifyExpiry(it.expd);
      const { rows } = await query(
        `insert into items(device_id,name,brand,barcode,mfd,expd,quantity,unit,status,source,notes)
       values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) returning *`,
        [
          id,
          it.name,
          it.brand || null,
          it.barcode || null,
          it.mfd || null,
          it.expd || null,
          it.quantity ?? 1,
          it.unit || "unit",
          cls.status,
          "vision",
          it.notes || null,
        ]
      );
      created.push(rows[0]);
    }
    const aiSummary = await summarizeVisionItems({ image_url, items: created });
    res.json({ image_url, created, aiSummary });
  }
);

// Quick expiry check (owner)
devicesRouter.post(
  "/:id/items/check-expiries",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const { rows } = await query(
      "select * from items where device_id=$1 and expd is not null",
      [id]
    );
    const expired = rows.filter((r) => new Date(r.expd) < today);
    let buzzerTriggered = false;
    if (expired.length) {
      await query(
        "insert into outputs(device_id, ts, led_on, buzzer_on, spoilage_score) values($1,$2,$3,$4,$5)",
        [id, new Date(), true, true, 85]
      );
      buzzerTriggered = true;
    }
    res.json({
      expired: expired.map((e) => ({ id: e.id, name: e.name, expd: e.expd })),
      buzzerTriggered,
      outputs: expired.length
        ? { led_on: true, buzzer_on: true, spoilage_score: 85 }
        : null,
    });
  }
);

// ========== AGENT ==========

// Agent query (owner)
devicesRouter.post(
  "/:id/agent/query",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { question, actions } = req.body || {};
    const [snap, items] = await Promise.all([
      query("select * from device_latest_snapshot where device_id=$1", [id]),
      query(
        "select * from items where device_id=$1 order by coalesce(expd, '2999-12-31') asc",
        [id]
      ),
    ]);
    const result = await agentAnswer({
      snapshot: snap.rows[0] || {},
      items: items.rows,
      question: question || "What's the status?",
      actions: actions || [],
    });
    res.json(result);
  }
);

// Agent suggestions (owner)
devicesRouter.get(
  "/:id/agent/suggestions",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { rows } = await query("select * from items where device_id=$1", [
      id,
    ]);
    const tips = [];
    const soon = rows
      .filter((r) => classifyExpiry(r.expd).status === "expiring_soon")
      .map((r) => r.name);
    const exp = rows
      .filter((r) => classifyExpiry(r.expd).status === "expired")
      .map((r) => r.name);
    if (soon.length) tips.push(`Use soon: ${soon.slice(0, 5).join(", ")}`);
    if (exp.length) tips.push(`Discard expired: ${exp.slice(0, 5).join(", ")}`);
    if (!tips.length) tips.push("All items look fine.");
    const shopping_list = [];
    if (exp.includes("Milk") || soon.includes("Milk"))
      shopping_list.push("Milk 1L");
    res.json({ tips, shopping_list });
  }
);
