import "dotenv/config";
import cors from "cors";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createTask,
  deleteTask,
  initDb,
  listTasks,
  toggleTask,
  type PeriodFilter,
} from "./db.js";
import { getMcpDocs, handleMcpRequest } from "./mcp.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 3000);

app.use(cors());
app.use(express.json());

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "app-tareas-api" });
});

// Documentación MCP para modelos de IA (sin OAuth)
app.get(["/docs", "/mcp/docs"], (req, res) => {
  const protocol = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.get("host") || `localhost:${port}`;
  const baseUrl = `${protocol}://${host}`;
  res.json(getMcpDocs(baseUrl));
});

// Endpoint MCP (JSON-RPC 2.0 sobre HTTP, sin OAuth)
app.get("/mcp", (_req, res) => {
  res.json({
    name: "app-tareas-mcp",
    status: "ready",
    auth: "none",
    message: "Envía peticiones JSON-RPC 2.0 vía POST a /mcp. Consulta /docs para ver las capacidades.",
  });
});

app.post("/mcp", async (req, res) => {
  const response = await handleMcpRequest(req.body);
  if (response === null) {
    res.status(204).end();
    return;
  }
  res.json(response);
});

// REST API para el frontend web
app.get("/api/tasks", async (req, res) => {
  try {
    const period = (req.query.period as PeriodFilter) || "all";
    const date = req.query.date ? String(req.query.date) : undefined;
    const tasks = await listTasks(period, date);
    res.json(tasks);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

app.post("/api/tasks", async (req, res) => {
  try {
    const title = String(req.body?.title ?? "").trim();
    if (!title) {
      res.status(400).json({ error: "El título es obligatorio." });
      return;
    }
    const task = await createTask({
      title,
      description: req.body?.description,
      due_date: req.body?.due_date,
    });
    res.status(201).json(task);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

app.patch("/api/tasks/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const completed =
      typeof req.body?.completed === "boolean" ? req.body.completed : undefined;
    const task = await toggleTask(id, completed);
    if (!task) {
      res.status(404).json({ error: "Tarea no encontrada." });
      return;
    }
    res.json(task);
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

app.delete("/api/tasks/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const deleted = await deleteTask(id);
    if (!deleted) {
      res.status(404).json({ error: "Tarea no encontrada." });
      return;
    }
    res.status(204).end();
  } catch (error) {
    res.status(500).json({ error: (error as Error).message });
  }
});

// Servir frontend compilado en producción (Railway)
const webDistPath = path.resolve(__dirname, "../../web/dist");
if (fs.existsSync(webDistPath)) {
  app.use(express.static(webDistPath));
  app.get("*", (_req, res) => {
    res.sendFile(path.join(webDistPath, "index.html"));
  });
}

initDb()
  .catch((err) => {
    console.error("[DB] Error inicializando PostgreSQL:", err);
  })
  .finally(() => {
    app.listen(port, "0.0.0.0", () => {
      console.log(`Servidor corriendo en http://0.0.0.0:${port}`);
    });
  });
