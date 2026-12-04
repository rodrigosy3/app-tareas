import { useEffect, useState, type FormEvent } from "react";

type Period = "day" | "week" | "month" | "year" | "all";

interface Task {
  id: number;
  title: string;
  description: string | null;
  completed: boolean;
  due_date: string;
  created_at: string;
}

const PERIOD_LABELS: Record<Period, string> = {
  day: "Día",
  week: "Semana",
  month: "Mes",
  year: "Año",
  all: "Todas",
};

const LOCAL_STORAGE_KEY = "app_tareas_local";

function getLocalTasks(): Task[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Task[]) : [];
  } catch {
    return [];
  }
}

function saveLocalTasks(tasks: Task[]): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(tasks));
  } catch {
    // Ignorar errores de cuota
  }
}

function filterLocalTasks(tasks: Task[], period: Period, ref: string): Task[] {
  if (period === "all") return tasks;
  if (period === "day") return tasks.filter((t) => t.due_date === ref);
  if (period === "month") {
    return tasks.filter((t) => t.due_date.slice(0, 7) === ref.slice(0, 7));
  }
  if (period === "year") {
    return tasks.filter((t) => t.due_date.slice(0, 4) === ref.slice(0, 4));
  }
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

export default function App() {
  const today = new Date().toISOString().slice(0, 10);
  const [period, setPeriod] = useState<Period>("day");
  const [refDate, setRefDate] = useState<string>(today);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localMode, setLocalMode] = useState(false);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState(today);

  async function fetchTasks() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ period, date: refDate });
      const res = await fetch(`/api/tasks?${params.toString()}`);
      if (!res.ok) throw new Error("API no disponible");
      const data = (await res.json()) as Task[];
      setTasks(data);
      setLocalMode(false);
    } catch {
      setLocalMode(true);
      setTasks(filterLocalTasks(getLocalTasks(), period, refDate));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchTasks();
  }, [period, refDate]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (localMode) {
      const all = getLocalTasks();
      const nextId = all.reduce((max, t) => Math.max(max, t.id), 0) + 1;
      all.unshift({
        id: nextId,
        title: title.trim(),
        description: description.trim() || null,
        completed: false,
        due_date: dueDate,
        created_at: new Date().toISOString(),
      });
      saveLocalTasks(all);
      setTitle("");
      setDescription("");
      setTasks(filterLocalTasks(all, period, refDate));
      return;
    }
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || undefined,
          due_date: dueDate,
        }),
      });
      if (!res.ok) throw new Error("Error al crear la tarea");
      setTitle("");
      setDescription("");
      await fetchTasks();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleToggle(task: Task) {
    if (localMode) {
      const all = getLocalTasks().map((t) =>
        t.id === task.id ? { ...t, completed: !t.completed } : t
      );
      saveLocalTasks(all);
      setTasks(filterLocalTasks(all, period, refDate));
      return;
    }
    try {
      const res = await fetch(`/api/tasks/${task.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ completed: !task.completed }),
      });
      if (!res.ok) throw new Error("Error al actualizar la tarea");
      await fetchTasks();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function handleDelete(id: number) {
    if (localMode) {
      const all = getLocalTasks().filter((t) => t.id !== id);
      saveLocalTasks(all);
      setTasks(filterLocalTasks(all, period, refDate));
      return;
    }
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Error al eliminar la tarea");
      await fetchTasks();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <div className="container">
      <header className="header">
        <div>
          <h1>Lista de Tareas</h1>
          <p className="subtitle">Organiza tus pendientes por día, semana, mes o año</p>
        </div>
        <div className="mcp-links">
          <a href="/docs" target="_blank" rel="noreferrer">
            MCP Docs
          </a>
          <a href="/mcp" target="_blank" rel="noreferrer">
            MCP Endpoint
          </a>
        </div>
      </header>

      <form className="card form" onSubmit={handleCreate}>
        <div className="form-row">
          <input
            type="text"
            placeholder="Nueva tarea..."
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <input
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            required
          />
          <button type="submit">Agregar</button>
        </div>
        <input
          type="text"
          placeholder="Descripción (opcional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </form>

      <section className="controls">
        <div className="tabs">
          {(Object.keys(PERIOD_LABELS) as Period[]).map((p) => (
            <button
              key={p}
              type="button"
              className={period === p ? "tab active" : "tab"}
              onClick={() => setPeriod(p)}
            >
              {PERIOD_LABELS[p]}
            </button>
          ))}
        </div>
        {period !== "all" && (
          <input
            type="date"
            value={refDate}
            onChange={(e) => setRefDate(e.target.value)}
            aria-label="Fecha de referencia"
          />
        )}
      </section>

      {localMode && (
        <div className="subtitle">
          Modo local activo (usando localStorage del navegador).
        </div>
      )}

      {error && <div className="error">{error}</div>}

      <section className="card list">
        {loading ? (
          <p className="empty">Cargando tareas...</p>
        ) : tasks.length === 0 ? (
          <p className="empty">No hay tareas para este período.</p>
        ) : (
          <ul>
            {tasks.map((task) => (
              <li key={task.id} className={task.completed ? "task done" : "task"}>
                <label className="task-main">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    onChange={() => void handleToggle(task)}
                  />
                  <div>
                    <span className="task-title">{task.title}</span>
                    {task.description && (
                      <p className="task-desc">{task.description}</p>
                    )}
                  </div>
                </label>
                <div className="task-meta">
                  <span className="task-date">{task.due_date}</span>
                  <button
                    type="button"
                    className="delete-btn"
                    onClick={() => void handleDelete(task.id)}
                    aria-label="Eliminar tarea"
                  >
                    ✕
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
