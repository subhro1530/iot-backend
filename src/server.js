import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { initDb } from "./db.js";
import { authRouter } from "./routes/auth.js";
import { devicesRouter } from "./routes/devices.js";
import { sensorsRouter } from "./routes/sensors.js";
import { outputsRouter } from "./routes/outputs.js";
import { dashboardRouter } from "./routes/dashboard.js";

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/", (req, res) =>
  res.json({ ok: true, service: "IoT Kitchen Shelf API" })
);
app.get("/health", (req, res) => res.json({ ok: true }));

app.use("/auth", authRouter);
app.use("/devices", devicesRouter);
app.use("/devices", sensorsRouter);
app.use("/devices", outputsRouter);
app.use("/devices", dashboardRouter);

const port = process.env.PORT || 8080;
initDb()
  .then(() => {
    app.listen(port, () => console.log(`API listening on ${port}`));
  })
  .catch((e) => {
    console.error("DB init failed", e);
    process.exit(1);
  });
