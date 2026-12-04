import {
  createTask,
  deleteTask,
  listTasks,
  toggleTask,
  type PeriodFilter,
} from "./db.js";

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "list_tasks",
    description:
      "Lista las tareas filtradas por período: día (day), semana (week), mes (month), año (year) o todas (all), tomando como referencia una fecha YYYY-MM-DD (por defecto hoy).",
    inputSchema: {
      type: "object",
      properties: {
        period: {
          type: "string",
          enum: ["day", "week", "month", "year", "all"],
          description: "Período de tiempo a consultar. Por defecto 'all'.",
        },
        date: {
          type: "string",
          description:
            "Fecha de referencia en formato YYYY-MM-DD. Por defecto la fecha actual.",
        },
      },
    },
  },
  {
    name: "create_task",
    description: "Crea una nueva tarea en la lista.",
    inputSchema: {
      type: "object",
      properties: {
        title: {
          type: "string",
          description: "Título corto de la tarea.",
        },
        description: {
          type: "string",
          description: "Descripción opcional de la tarea.",
        },
        due_date: {
          type: "string",
          description:
            "Fecha objetivo en formato YYYY-MM-DD. Por defecto hoy.",
        },
      },
      required: ["title"],
    },
  },
  {
    name: "toggle_task",
    description:
      "Marca una tarea como completada o pendiente, o invierte su estado actual.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "number",
          description: "ID numérico de la tarea.",
        },
        completed: {
          type: "boolean",
          description:
            "Estado deseado (true = completada, false = pendiente). Si se omite, se invierte el estado actual.",
        },
      },
      required: ["id"],
    },
  },
  {
    name: "delete_task",
    description: "Elimina una tarea por su ID.",
    inputSchema: {
      type: "object",
      properties: {
        id: {
          type: "number",
          description: "ID numérico de la tarea a eliminar.",
        },
      },
      required: ["id"],
    },
  },
];

export function getMcpDocs(baseUrl: string) {
  return {
    name: "app-tareas-mcp",
    version: "1.0.0",
    description:
      "Servidor MCP público (sin OAuth) para gestionar una lista de tareas por día, semana, mes y año en PostgreSQL.",
    auth: {
      required: false,
      type: "none",
      note: "Acceso directo sin autenticación OAuth.",
    },
    endpoints: {
      mcp: `${baseUrl}/mcp`,
      docs: `${baseUrl}/docs`,
      rest_api: `${baseUrl}/api/tasks`,
    },
    protocol: "JSON-RPC 2.0 (Model Context Protocol - Streamable HTTP)",
    supported_methods: ["initialize", "tools/list", "tools/call", "ping"],
    tools: MCP_TOOLS,
    examples: {
      tools_list: {
        method: "POST",
        url: `${baseUrl}/mcp`,
        body: {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/list",
        },
      },
      list_tasks_week: {
        method: "POST",
        url: `${baseUrl}/mcp`,
        body: {
          jsonrpc: "2.0",
          id: 2,
          method: "tools/call",
          params: {
            name: "list_tasks",
            arguments: { period: "week" },
          },
        },
      },
      create_task: {
        method: "POST",
        url: `${baseUrl}/mcp`,
        body: {
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: {
            name: "create_task",
            arguments: {
              title: "Revisar despliegue en Railway",
              due_date: new Date().toISOString().slice(0, 10),
            },
          },
        },
      },
    },
  };
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export async function handleMcpRequest(body: JsonRpcRequest) {
  const id = body.id ?? null;
  const method = body.method;

  if (!method) {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Invalid Request: missing method" },
    };
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: {},
        },
        serverInfo: {
          name: "app-tareas-mcp",
          version: "1.0.0",
        },
      },
    };
  }

  if (method === "notifications/initialized") {
    return null;
  }

  if (method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        tools: MCP_TOOLS,
      },
    };
  }

  if (method === "tools/call") {
    const params = body.params ?? {};
    const toolName = String(params.name ?? "");
    const args = (params.arguments ?? {}) as Record<string, unknown>;

    try {
      if (toolName === "list_tasks") {
        const period = (args.period as PeriodFilter) || "all";
        const date = args.date ? String(args.date) : undefined;
        const tasks = await listTasks(period, date);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify(tasks, null, 2),
              },
            ],
          },
        };
      }

      if (toolName === "create_task") {
        const title = String(args.title ?? "").trim();
        if (!title) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: "El campo 'title' es requerido." }],
            },
          };
        }
        const task = await createTask({
          title,
          description: args.description ? String(args.description) : undefined,
          due_date: args.due_date ? String(args.due_date) : undefined,
        });
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(task, null, 2) }],
          },
        };
      }

      if (toolName === "toggle_task") {
        const taskId = Number(args.id);
        const completed =
          typeof args.completed === "boolean" ? args.completed : undefined;
        const task = await toggleTask(taskId, completed);
        if (!task) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [
                { type: "text", text: `No se encontró la tarea con ID ${taskId}.` },
              ],
            },
          };
        }
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [{ type: "text", text: JSON.stringify(task, null, 2) }],
          },
        };
      }

      if (toolName === "delete_task") {
        const taskId = Number(args.id);
        const deleted = await deleteTask(taskId);
        return {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              {
                type: "text",
                text: deleted
                  ? `Tarea ${taskId} eliminada.`
                  : `No se encontró la tarea ${taskId}.`,
              },
            ],
          },
        };
      }

      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Tool not found: ${toolName}` },
      };
    } catch (error) {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          isError: true,
          content: [
            {
              type: "text",
              text: `Error ejecutando ${toolName}: ${(error as Error).message}`,
            },
          ],
        },
      };
    }
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}
