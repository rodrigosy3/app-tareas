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

export async function initDb(): Promise<void> {
  if (!databaseUrl) {
    console.warn(
      "[DB] DATABASE_URL no está definida. Configura DATABASE_URL para conectar con PostgreSQL."
    );
    return;
  }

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
  console.log("[DB] Tabla 'tasks' verificada/creada en PostgreSQL.");
}

export async function listTasks(
  period: PeriodFilter = "all",
  referenceDate?: string
): Promise<Task[]> {
  const ref = referenceDate || new Date().toISOString().slice(0, 10);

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

  const result = await pool.query<Task>(query, params);
  return result.rows;
}

export async function createTask(input: {
  title: string;
  description?: string;
  due_date?: string;
}): Promise<Task> {
  const dueDate = input.due_date || new Date().toISOString().slice(0, 10);
  const result = await pool.query<Task>(
    `
    INSERT INTO tasks (title, description, due_date)
    VALUES ($1, $2, $3::date)
    RETURNING id, title, description, completed, to_char(due_date, 'YYYY-MM-DD') AS due_date, created_at
    `,
    [input.title, input.description ?? null, dueDate]
  );
  return result.rows[0];
}

export async function toggleTask(
  id: number,
  completed?: boolean
): Promise<Task | null> {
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
  const result = await pool.query<Task>(query, params);
  return result.rows[0] ?? null;
}

export async function deleteTask(id: number): Promise<boolean> {
  const result = await pool.query("DELETE FROM tasks WHERE id = $1", [id]);
  return (result.rowCount ?? 0) > 0;
}
