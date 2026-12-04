import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;

export const pool = new Pool({
  connectionString: databaseUrl,
  ssl:
    process.env.NODE_ENV === "production" || databaseUrl?.includes("railway")
      ? { rejectUnauthorized: false }
      : false,
});

export interface Task {
  id: number;
  title: string;
  description: string | null;
  completed: boolean;
  due_date: string; // YYYY-MM-DD
  created_at: string;
}

export type PeriodFilter = "day" | "week" | "month" | "year" | "all";

let useLocalFallback = !databaseUrl;
const localFilePath = path.resolve(process.cwd(), "tasks.local.json");

function readLocalTasks(): Task[] {
  try {
    if (!fs.existsSync(localFilePath)) return [];
    const raw = fs.readFileSync(localFilePath, "utf-8");
    return JSON.parse(raw) as Task[];
  } catch {
    return [];
  }
}

function writeLocalTasks(tasks: Task[]): void {
  try {
    fs.writeFileSync(localFilePath, JSON.stringify(tasks, null, 2), "utf-8");
  } catch {
    // Ignorar si no se puede escribir en disco
  }
}

function filterByPeriod(
  tasks: Task[],
  period: PeriodFilter,
  ref: string
): Task[] {
  if (period === "all") return tasks;
  if (period === "day") return tasks.filter((t) => t.due_date === ref);
  if (period === "month") {
    const ym = ref.slice(0, 7);
    return tasks.filter((t) => t.due_date.slice(0, 7) === ym);
  }
  if (period === "year") {
    const y = ref.slice(0, 4);
    return tasks.filter((t) => t.due_date.slice(0, 4) === y);
  }
  // week (lunes a domingo)
  const d = new Date(`${ref}T00:00:00Z`);
  const day = d.getUTCDay() || 7;
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - (day - 1));
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 7);
  const startStr = start.toISOString().slice(0, 10);
  const endStr = end.toISOString().slice(0, 10);
  return tasks.filter((t) => t.due_date >= startStr && t.due_date < endStr);
}

export async function initDb(): Promise<void> {
  if (!databaseUrl) {
    useLocalFallback = true;
    console.warn(
      "[DB] DATABASE_URL no definida. Usando almacenamiento local (tasks.local.json)."
    );
    return;
  }

  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tasks (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        completed BOOLEAN NOT NULL DEFAULT FALSE,
        due_date DATE NOT NULL DEFAULT CURRENT_DATE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    useLocalFallback = false;
    console.log("[DB] Tabla 'tasks' verificada/creada en PostgreSQL.");
  } catch (err) {
    useLocalFallback = true;
    console.warn(
      "[DB] Falló conexión a PostgreSQL, usando almacenamiento local:",
      (err as Error).message
    );
  }
}

export async function listTasks(
  period: PeriodFilter = "all",
  referenceDate?: string
): Promise<Task[]> {
  const ref = referenceDate || new Date().toISOString().slice(0, 10);

  if (useLocalFallback) {
    return filterByPeriod(readLocalTasks(), period, ref);
  }

  let whereClause = "";
  const params: string[] = [];

  if (period === "day") {
    whereClause = "WHERE due_date = $1::date";
    params.push(ref);
  } else if (period === "week") {
    // Semana ISO (lunes a domingo) que contiene referenceDate
    whereClause =
      "WHERE due_date >= date_trunc('week', $1::date)::date AND due_date < (date_trunc('week', $1::date) + interval '7 days')::date";
    params.push(ref);
  } else if (period === "month") {
    whereClause =
      "WHERE date_trunc('month', due_date) = date_trunc('month', $1::date)";
    params.push(ref);
  } else if (period === "year") {
    whereClause =
      "WHERE date_trunc('year', due_date) = date_trunc('year', $1::date)";
    params.push(ref);
  }

  const query = `
    SELECT id, title, description, completed, to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at
    FROM tasks
    ${whereClause}
    ORDER BY due_date ASC, completed ASC, id DESC
  `;

  try {
    const result = await pool.query<Task>(query, params);
    return result.rows;
  } catch {
    useLocalFallback = true;
    return filterByPeriod(readLocalTasks(), period, ref);
  }
}

export async function createTask(input: {
  title: string;
  description?: string;
  due_date?: string;
}): Promise<Task> {
  const dueDate = input.due_date || new Date().toISOString().slice(0, 10);

  if (useLocalFallback) {
    const tasks = readLocalTasks();
    const nextId = tasks.reduce((max, t) => Math.max(max, t.id), 0) + 1;
    const task: Task = {
      id: nextId,
      title: input.title,
      description: input.description ?? null,
      completed: false,
      due_date: dueDate,
      created_at: new Date().toISOString(),
    };
    tasks.unshift(task);
    writeLocalTasks(tasks);
    return task;
  }

  try {
    const result = await pool.query<Task>(
      `
      INSERT INTO tasks (title, description, due_date)
      VALUES ($1, $2, $3::date)
      RETURNING id, title, description, completed, to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at
      `,
      [input.title, input.description ?? null, dueDate]
    );
    return result.rows[0];
  } catch {
    useLocalFallback = true;
    return createTask(input);
  }
}

export async function toggleTask(
  id: number,
  completed?: boolean
): Promise<Task | null> {
  if (useLocalFallback) {
    const tasks = readLocalTasks();
    const idx = tasks.findIndex((t) => t.id === id);
    if (idx === -1) return null;
    tasks[idx].completed =
      typeof completed === "boolean" ? completed : !tasks[idx].completed;
    writeLocalTasks(tasks);
    return tasks[idx];
  }

  const query =
    typeof completed === "boolean"
      ? `
        UPDATE tasks
        SET completed = $2
        WHERE id = $1
        RETURNING id, title, description, completed, to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at
      `
      : `
        UPDATE tasks
        SET completed = NOT completed
        WHERE id = $1
        RETURNING id, title, description, completed, to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at
      `;

  const params = typeof completed === "boolean" ? [id, completed] : [id];
  try {
    const result = await pool.query<Task>(query, params);
    return result.rows[0] ?? null;
  } catch {
    useLocalFallback = true;
    return toggleTask(id, completed);
  }
}

export async function deleteTask(id: number): Promise<boolean> {
  if (useLocalFallback) {
    const tasks = readLocalTasks();
    const filtered = tasks.filter((t) => t.id !== id);
    if (filtered.length === tasks.length) return false;
    writeLocalTasks(filtered);
    return true;
  }

  try {
    const result = await pool.query("DELETE FROM tasks WHERE id = $1", [id]);
    return (result.rowCount ?? 0) > 0;
  } catch {
    useLocalFallback = true;
    return deleteTask(id);
  }
}
