import express from "express";
import { query } from "../db.js";
import { requireUser, ensureDeviceOwnership } from "../auth.js";
import { summarizeDashboard } from "../services/gemini.js";

export const dashboardRouter = express.Router();

// Single device dashboard (detailed, with history limits and AI summary)
dashboardRouter.get(
  "/:id/dashboard",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const [device, dht, mq2, hx, cam, out, cfg] = await Promise.all([
      query("select * from devices where id=$1", [id]),
      query(
        "select * from dht11_readings where device_id=$1 order by ts desc limit 10",
        [id]
      ),
      query(
        "select * from mq2_readings where device_id=$1 order by ts desc limit 10",
        [id]
      ),
      query(
        "select * from hx711_readings where device_id=$1 order by ts desc limit 10",
        [id]
      ),
      query(
        "select * from webcam_analyses where device_id=$1 order by ts desc limit 5",
        [id]
      ),
      query(
        "select * from outputs where device_id=$1 order by ts desc limit 5",
        [id]
      ),
      query("select * from device_configs where device_id=$1", [id]),
    ]);

    const latest = {
      dht11: dht.rows[0] || null,
      mq2: mq2.rows[0] || null,
      hx711: hx.rows[0] || null,
      webcam: cam.rows[0] || null,
      outputs: out.rows[0] || null,
    };

    const snapshot = {
      device: {
        id,
        name: device.rows[0]?.name,
        location: {
          label: device.rows[0]?.location_label,
          lat: device.rows[0]?.location_lat,
          lng: device.rows[0]?.location_lng,
        },
        last_seen_at: device.rows[0]?.last_seen_at,
      },
      latest,
      config: cfg.rows[0] || {},
    };

    const summary = await summarizeDashboard(snapshot);
    res.json({ snapshot, summary });
  }
);

// Fast snapshot using database view
dashboardRouter.get(
  "/:id/snapshot",
  requireUser,
  ensureDeviceOwnership,
  async (req, res) => {
    const { id } = req.params;
    const { rows } = await query(
      "select * from device_latest_snapshot where device_id=$1",
      [id]
    );
    res.json(rows[0] || null);
  }
);

// List all my device snapshots
dashboardRouter.get("/snapshots/my", requireUser, async (req, res) => {
  const { rows } = await query(
    `select s.*
     from device_latest_snapshot s
     join device_claims c on c.device_id=s.device_id
     where c.user_id=$1
     order by s.last_seen_at desc nulls last, s.device_id`,
    [req.userId]
  );
  res.json(rows);
});
