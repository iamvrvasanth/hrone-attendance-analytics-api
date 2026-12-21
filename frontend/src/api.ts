import type {
  AttendanceRecord,
  AttendanceStatus,
  DepartmentSummary,
  DepartmentTrend,
  Employee,
  EmployeeInput,
  EmployeeMonthly,
  Health,
  Leaderboard,
  PageResponse,
} from "./types";

const API_BASE = (import.meta.env.VITE_API_BASE_URL || "/api").replace(/\/+$/, "");

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  const text = await response.text();
  let payload: unknown;

  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
  }

  if (!response.ok) {
    const body = payload as { detail?: unknown; message?: string } | undefined;
    const detail = body?.detail ?? body?.message ?? payload;
    const message =
      typeof detail === "string"
        ? detail
        : Array.isArray(detail)
          ? detail
              .map((item) => {
                const error = item as { msg?: string; loc?: string[] };
                return `${error.loc?.slice(-1)[0] ?? "Request"}: ${error.msg ?? "invalid value"}`;
              })
              .join(". ")
          : `Request failed with status ${response.status}`;
    throw new Error(message);
  }

  return payload as T;
}

function query(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  Object.entries(values).forEach(([key, value]) => {
    if (value !== undefined && value !== "") params.set(key, String(value));
  });
  const result = params.toString();
  return result ? `?${result}` : "";
}

export const api = {
  health: () => request<Health>("/health"),
  employees: (page = 1, pageSize = 100) =>
    request<PageResponse<Employee>>(
      `/employees${query({ page, page_size: pageSize })}`,
    ),
  createEmployee: (body: EmployeeInput) =>
    request<Employee>("/employees", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  attendance: (filters: {
    emp_code?: string;
    date_from?: string;
    date_to?: string;
    status?: AttendanceStatus | "";
    page?: number;
    page_size?: number;
  }) =>
    request<PageResponse<AttendanceRecord>>(
      `/attendance${query(filters as Record<string, string | number | undefined>)}`,
    ),
  punchIn: (body: { emp_code: string; status: "PRESENT" | "WFH" | "ON_DUTY" }) =>
    request<AttendanceRecord>("/attendance/punch-in", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  punchOut: (body: { emp_code: string }) =>
    request<AttendanceRecord>("/attendance/punch-out", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  regularize: (
    empCode: string,
    date: string,
    body: {
      status: AttendanceStatus;
      punch_in?: number;
      punch_out?: number;
      reason: string;
      regularized_by: string;
    },
  ) =>
    request<AttendanceRecord>(
      `/attendance/${encodeURIComponent(empCode)}/${encodeURIComponent(date)}`,
      { method: "PATCH", body: JSON.stringify(body) },
    ),
  departmentSummary: (month: string) =>
    request<DepartmentSummary>(
      `/analytics/departments/summary${query({ month })}`,
    ),
  leaderboard: (month: string, department?: string, limit = 10) =>
    request<Leaderboard>(
      `/analytics/leaderboard/late${query({ month, department, limit })}`,
    ),
  departmentTrend: (department: string, from: string, to: string) =>
    request<DepartmentTrend>(
      `/analytics/departments/${encodeURIComponent(department)}/trend${query({
        from,
        to,
      })}`,
    ),
  employeeMonthly: (empCode: string, month: string) =>
    request<EmployeeMonthly>(
      `/analytics/employees/${encodeURIComponent(empCode)}/monthly${query({
        month,
      })}`,
    ),
  explain: (from: string, to: string) =>
    request<Record<string, unknown>>(
      `/admin/explain/attendance_list${query({
        date_from: from,
        date_to: to,
      })}`,
    ),
};
