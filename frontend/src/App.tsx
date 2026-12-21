import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock3,
  Download,
  LayoutDashboard,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { api } from "./api";
import type {
  AttendanceRecord,
  AttendanceStatus,
  DepartmentSummaryItem,
  DepartmentTrendItem,
  Employee,
  EmployeeInput,
  EmployeeMonthly,
  Health,
  LeaderboardItem,
  PageResponse,
} from "./types";

type Page = "overview" | "attendance" | "people" | "analytics";
type Modal = "employee" | "punch-in" | "punch-out" | AttendanceRecord | null;
type AttendanceFilters = {
  emp_code: string;
  date_from: string;
  date_to: string;
  status: AttendanceStatus | "";
};

const statusOptions: AttendanceStatus[] = [
  "PRESENT",
  "WFH",
  "ON_DUTY",
  "ABSENT",
  "LEAVE",
];

function localDate(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function currentMonth(): string {
  return localDate().slice(0, 7);
}

function monthStart(month: string): string {
  return `${month}-01`;
}

function monthEnd(month: string): string {
  const [year, value] = month.split("-").map(Number);
  return localDate(new Date(year, value, 0));
}

function rangeEnd(month: string): string {
  return month === currentMonth() ? localDate() : monthEnd(month);
}

function monthName(month: string): string {
  return new Intl.DateTimeFormat("en", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

function displayDate(value: string): string {
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function displayTime(value: number | null): string {
  if (value === null) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(value);
}

function istInput(value: number | null): string {
  if (value === null) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(value);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`;
}

function parseIstInput(value: string): number | undefined {
  if (!value) return undefined;
  return Date.parse(`${value}:00+05:30`);
}

function formatNumber(value: number, digits = 0): string {
  return new Intl.NumberFormat("en-IN", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

function statusClass(status: string): string {
  return `status status-${status.toLowerCase()}`;
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] ?? "")
    .join("")
    .toUpperCase();
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong. Please try again.";
}

function objectValue(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function findStringField(value: unknown, key: string): string | undefined {
  const record = objectValue(value);
  if (!record) return undefined;
  if (typeof record[key] === "string") return record[key] as string;
  for (const child of Object.values(record)) {
    const result = findStringField(child, key);
    if (result) return result;
  }
  return undefined;
}

function App() {
  const [page, setPage] = useState<Page>("overview");
  const [month, setMonth] = useState(currentMonth);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [health, setHealth] = useState<Health | null>(null);
  const [departmentSummary, setDepartmentSummary] = useState<DepartmentSummaryItem[]>([]);
  const [trend, setTrend] = useState<DepartmentTrendItem[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardItem[]>([]);
  const [recentAttendance, setRecentAttendance] = useState<AttendanceRecord[]>([]);
  const [selectedDepartment, setSelectedDepartment] = useState("");
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [employeeMonthly, setEmployeeMonthly] = useState<EmployeeMonthly | null>(null);
  const [diagnostic, setDiagnostic] = useState<Record<string, unknown> | null>(null);
  const [dashboardError, setDashboardError] = useState("");
  const [dashboardLoading, setDashboardLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [modal, setModal] = useState<Modal>(null);
  const [notice, setNotice] = useState("");

  const [attendanceFilters, setAttendanceFilters] = useState<AttendanceFilters>({
    emp_code: "",
    date_from: monthStart(currentMonth()),
    date_to: localDate(),
    status: "",
  });
  const [attendancePage, setAttendancePage] = useState(1);
  const [attendanceResult, setAttendanceResult] =
    useState<PageResponse<AttendanceRecord> | null>(null);
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [attendanceError, setAttendanceError] = useState("");
  const [employeesSearch, setEmployeesSearch] = useState("");

  const departments = useMemo(
    () => [...new Set(employees.map((employee) => employee.department))].sort(),
    [employees],
  );
  const visibleEmployees = useMemo(() => {
    const needle = employeesSearch.trim().toLowerCase();
    return needle
      ? employees.filter(
          (employee) =>
            employee.name.toLowerCase().includes(needle) ||
            employee.emp_code.toLowerCase().includes(needle) ||
            employee.department.toLowerCase().includes(needle),
        )
      : employees;
  }, [employees, employeesSearch]);

  const notify = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => setNotice(""), 3800);
  }, []);

  const loadDashboard = useCallback(async () => {
    setDashboardLoading(true);
    setDashboardError("");
    setDiagnostic(null);
    const results = await Promise.allSettled([
      api.health(),
      api.employees(1, 100),
      api.departmentSummary(month),
      api.leaderboard(month, undefined, 8),
      api.attendance({
        date_from: monthStart(month),
        date_to: rangeEnd(month),
        page: 1,
        page_size: 6,
      }),
    ]);

    const failed = results.find(
      (result): result is PromiseRejectedResult => result.status === "rejected",
    );
    if (failed) setDashboardError(getErrorMessage(failed.reason));

    if (results[0].status === "fulfilled") setHealth(results[0].value);
    if (results[1].status === "fulfilled") setEmployees(results[1].value.items);
    if (results[2].status === "fulfilled")
      setDepartmentSummary(results[2].value.items);
    if (results[3].status === "fulfilled") setLeaderboard(results[3].value.items);
    if (results[4].status === "fulfilled")
      setRecentAttendance(results[4].value.items);

    setDashboardLoading(false);
  }, [month, refreshKey]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  useEffect(() => {
    const department =
      selectedDepartment || departmentSummary[0]?.department || departments[0] || "";
    if (!department) {
      setTrend([]);
      return;
    }

    let active = true;
    api
      .departmentTrend(department, monthStart(month), rangeEnd(month))
      .then((response) => {
        if (active) setTrend(response.items);
      })
      .catch((error: unknown) => {
        if (active) {
          setTrend([]);
          setDashboardError((current) => current || getErrorMessage(error));
        }
      });
    return () => {
      active = false;
    };
  }, [departmentSummary, departments, month, selectedDepartment]);

  const loadAttendance = useCallback(async () => {
    setAttendanceLoading(true);
    setAttendanceError("");
    try {
      const response = await api.attendance({
        ...attendanceFilters,
        page: attendancePage,
        page_size: 10,
      });
      setAttendanceResult(response);
    } catch (error) {
      setAttendanceResult(null);
      setAttendanceError(getErrorMessage(error));
    } finally {
      setAttendanceLoading(false);
    }
  }, [attendanceFilters, attendancePage]);

  useEffect(() => {
    if (page === "attendance") void loadAttendance();
  }, [loadAttendance, page]);

  useEffect(() => {
    if (!selectedEmployee) {
      setEmployeeMonthly(null);
      return;
    }
    let active = true;
    api
      .employeeMonthly(selectedEmployee, month)
      .then((result) => {
        if (active) setEmployeeMonthly(result);
      })
      .catch((error: unknown) => {
        if (active) {
          setEmployeeMonthly(null);
          setDashboardError(getErrorMessage(error));
        }
      });
    return () => {
      active = false;
    };
  }, [month, selectedEmployee]);

  const handleMutation = async (
    action: () => Promise<unknown>,
    message: string,
  ) => {
    try {
      await action();
      setModal(null);
      notify(message);
      setRefreshKey((value) => value + 1);
      if (page === "attendance") void loadAttendance();
    } catch (error) {
      notify(getErrorMessage(error));
    }
  };

  const runDiagnostic = async () => {
    try {
      setDiagnostic(await api.explain(monthStart(month), rangeEnd(month)));
    } catch (error) {
      setDashboardError(getErrorMessage(error));
    }
  };

  const handleExport = () => {
    const rows = attendanceResult?.items ?? [];
    const columns = [
      "date",
      "emp_code",
      "status",
      "punch_in",
      "punch_out",
      "work_hours",
      "late_minutes",
      "overtime_minutes",
    ];
    const csv = [
      columns.join(","),
      ...rows.map((record) =>
        columns
          .map((key) => {
            const value = record[key as keyof AttendanceRecord];
            const text =
              key === "punch_in" || key === "punch_out"
                ? displayTime(value as number | null)
                : String(value ?? "");
            return `"${text.replace(/"/g, '""')}"`;
          })
          .join(","),
      ),
    ].join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `attendance-${localDate()}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const pageTitles: Record<Page, { title: string; subtitle: string }> = {
    overview: {
      title: "Workforce overview",
      subtitle: "A clear view of attendance, punctuality, and team activity.",
    },
    attendance: {
      title: "Attendance",
      subtitle: "Review daily attendance, record punches, and manage corrections.",
    },
    people: {
      title: "People",
      subtitle: "Your employee directory and shift information.",
    },
    analytics: {
      title: "Analytics",
      subtitle: "Explore attendance trends and monthly employee performance.",
    },
  };

  const completed = departmentSummary.reduce(
    (total, item) => total + item.present_days,
    0,
  );
  const lateCount = departmentSummary.reduce(
    (total, item) => total + item.late_count,
    0,
  );
  const activeRates = trend
    .filter((item) => item.is_working_day && item.attendance_rate !== null)
    .map((item) => item.attendance_rate as number);
  const attendanceRate = activeRates.length
    ? activeRates.reduce((total, rate) => total + rate, 0) / activeRates.length
    : null;
  const avgWorkHours = departmentSummary.filter(
    (item) => item.avg_work_hours !== null,
  );
  const workHoursAverage = avgWorkHours.length
    ? avgWorkHours.reduce((sum, item) => sum + (item.avg_work_hours ?? 0), 0) /
      avgWorkHours.length
    : null;

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <a className="brand" href="#" onClick={(event) => event.preventDefault()}>
          <span className="brand-mark">H</span>
          <span className="brand-word">hr<span>one</span></span>
        </a>
        <div className="workspace-label">WORKSPACE</div>
        <nav className="main-nav" aria-label="Main navigation">
          <NavItem
            active={page === "overview"}
            icon={<LayoutDashboard size={18} />}
            label="Overview"
            onClick={() => setPage("overview")}
          />
          <NavItem
            active={page === "attendance"}
            icon={<ClipboardList size={18} />}
            label="Attendance"
            onClick={() => setPage("attendance")}
          />
          <NavItem
            active={page === "people"}
            icon={<Users size={18} />}
            label="People"
            onClick={() => setPage("people")}
            count={employees.length || undefined}
          />
          <NavItem
            active={page === "analytics"}
            icon={<BarChart3 size={18} />}
            label="Analytics"
            onClick={() => setPage("analytics")}
          />
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-help">
            <div className="help-icon"><ShieldCheck size={18} /></div>
            <div>
              <strong>People, in sync.</strong>
              <span>Attendance data at a glance.</span>
            </div>
          </div>
          <div className="profile">
            <div className="profile-avatar">HR</div>
            <div className="profile-copy">
              <strong>HR Administrator</strong>
              <span>Workspace owner</span>
            </div>
            <ChevronDown size={16} aria-hidden="true" />
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumbs">
            <span>Workspace</span><span className="crumb-slash">/</span>
            <strong>{pageTitles[page].title}</strong>
          </div>
          <div className="topbar-actions">
            {(page === "overview" || page === "analytics") && (
              <label className="month-picker">
                <CalendarDays size={16} aria-hidden="true" />
                <span className="sr-only">Choose month</span>
                <input
                  type="month"
                  value={month}
                  onChange={(event) => setMonth(event.target.value)}
                  aria-label="Choose analytics month"
                />
              </label>
            )}
            <div
              className={`api-indicator ${health?.status === "ok" ? "online" : "offline"}`}
              title={health?.database === "connected" ? "API and database are connected" : "API connection unavailable"}
            >
              <span className="pulse-dot" />
              <span>{health?.database === "connected" ? "API connected" : "API status"}</span>
            </div>
            <button
              className="icon-button refresh-button"
              onClick={() => setRefreshKey((value) => value + 1)}
              aria-label="Refresh dashboard data"
              title="Refresh data"
            >
              <RefreshCw size={17} />
            </button>
            <div className="top-avatar" aria-label="HR Administrator">HR</div>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <p className="eyebrow">{monthName(month)} · PEOPLE OPERATIONS</p>
              <h1>{pageTitles[page].title}</h1>
              <p className="page-subtitle">{pageTitles[page].subtitle}</p>
            </div>
            {page === "attendance" && (
              <div className="heading-actions">
                <button className="button button-secondary" onClick={handleExport} disabled={!attendanceResult?.items.length}>
                  <Download size={16} /> Export CSV
                </button>
                <button className="button button-primary" onClick={() => setModal("punch-in")}>
                  <Plus size={17} /> Record attendance
                </button>
              </div>
            )}
            {page === "people" && (
              <button className="button button-primary" onClick={() => setModal("employee")}>
                <Plus size={17} /> Add employee
              </button>
            )}
          </div>

          {dashboardError && (
            <div className="inline-alert" role="alert">
              <AlertCircle size={18} />
              <span>{dashboardError}</span>
              <button onClick={() => setRefreshKey((value) => value + 1)}>Retry</button>
            </div>
          )}

          {page === "overview" && (
            <OverviewPage
              loading={dashboardLoading}
              month={month}
              departments={departments}
              department={selectedDepartment || departmentSummary[0]?.department || departments[0] || ""}
              onDepartmentChange={setSelectedDepartment}
              headcount={departmentSummary.reduce((sum, item) => sum + item.headcount, 0)}
              presentDays={completed}
              lateCount={lateCount}
              attendanceRate={attendanceRate}
              workHoursAverage={workHoursAverage}
              trend={trend}
              departmentSummary={departmentSummary}
              leaderboard={leaderboard}
              recentAttendance={recentAttendance}
              employees={employees}
              onViewAttendance={() => setPage("attendance")}
              onViewAnalytics={() => setPage("analytics")}
            />
          )}
          {page === "attendance" && (
            <AttendancePage
              filters={attendanceFilters}
              setFilters={(next) => {
                setAttendanceFilters(next);
                setAttendancePage(1);
              }}
              employees={employees}
              result={attendanceResult}
              loading={attendanceLoading}
              error={attendanceError}
              page={attendancePage}
              onPageChange={setAttendancePage}
              onSearch={() => void loadAttendance()}
              onPunchOut={() => setModal("punch-out")}
              onCorrect={(record) => setModal(record)}
              onRetry={() => void loadAttendance()}
            />
          )}
          {page === "people" && (
            <PeoplePage
              employees={visibleEmployees}
              total={employees.length}
              search={employeesSearch}
              onSearch={setEmployeesSearch}
              onAdd={() => setModal("employee")}
              onMonthly={(employee) => {
                setSelectedEmployee(employee.emp_code);
                setPage("analytics");
              }}
            />
          )}
          {page === "analytics" && (
            <AnalyticsPage
              month={month}
              departments={departments}
              department={selectedDepartment || departmentSummary[0]?.department || departments[0] || ""}
              onDepartmentChange={setSelectedDepartment}
              employees={employees}
              selectedEmployee={selectedEmployee}
              onEmployeeChange={setSelectedEmployee}
              monthly={employeeMonthly}
              trend={trend}
              departmentSummary={departmentSummary}
              leaderboard={leaderboard}
              onRunDiagnostic={() => void runDiagnostic()}
              diagnostic={diagnostic}
            />
          )}
        </div>
      </main>

      {modal === "employee" && (
        <EmployeeModal
          onClose={() => setModal(null)}
          onSave={(body) =>
            handleMutation(() => api.createEmployee(body), "Employee added successfully.")
          }
        />
      )}
      {(modal === "punch-in" || modal === "punch-out") && (
        <PunchModal
          mode={modal === "punch-in" ? "in" : "out"}
          employees={employees}
          onClose={() => setModal(null)}
          onSave={(empCode, status) =>
            handleMutation(
              () =>
                modal === "punch-in"
                  ? api.punchIn({ emp_code: empCode, status })
                  : api.punchOut({ emp_code: empCode }),
              modal === "punch-in"
                ? "Punch-in recorded."
                : "Punch-out recorded.",
            )
          }
        />
      )}
      {typeof modal === "object" && modal !== null && (
        <RegularizeModal
          record={modal}
          onClose={() => setModal(null)}
          onSave={(body) =>
            handleMutation(
              () => api.regularize(modal.emp_code, modal.date, body),
              "Attendance record updated and audit history saved.",
            )
          }
        />
      )}
      {notice && <div className="toast" role="status" aria-live="polite">{notice}</div>}
    </div>
  );
}

function NavItem({
  active,
  icon,
  label,
  onClick,
  count,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick} aria-current={active ? "page" : undefined}>
      {icon}<span>{label}</span>
      {count !== undefined && <span className="nav-count">{count}</span>}
    </button>
  );
}

function OverviewPage({
  loading,
  month,
  departments,
  department,
  onDepartmentChange,
  headcount,
  presentDays,
  lateCount,
  attendanceRate,
  workHoursAverage,
  trend,
  departmentSummary,
  leaderboard,
  recentAttendance,
  employees,
  onViewAttendance,
  onViewAnalytics,
}: {
  loading: boolean;
  month: string;
  departments: string[];
  department: string;
  onDepartmentChange: (value: string) => void;
  headcount: number;
  presentDays: number;
  lateCount: number;
  attendanceRate: number | null;
  workHoursAverage: number | null;
  trend: DepartmentTrendItem[];
  departmentSummary: DepartmentSummaryItem[];
  leaderboard: LeaderboardItem[];
  recentAttendance: AttendanceRecord[];
  employees: Employee[];
  onViewAttendance: () => void;
  onViewAnalytics: () => void;
}) {
  return (
    <>
      <section className="welcome-strip">
        <div className="welcome-orb orb-one" /><div className="welcome-orb orb-two" />
        <div className="welcome-copy">
          <div className="welcome-kicker"><Activity size={14} /> YOUR WORKFORCE, IN FOCUS</div>
          <h2>Every day, a little more in sync.</h2>
          <p>Attendance insights for {monthName(month)} are ready when you are.</p>
        </div>
        <button className="welcome-link" onClick={onViewAnalytics}>
          Explore analytics <ArrowUpRight size={16} />
        </button>
        <div className="welcome-decoration" aria-hidden="true">
          <span className="deco-bar deco-bar-a" /><span className="deco-bar deco-bar-b" />
          <span className="deco-bar deco-bar-c" /><span className="deco-bar deco-bar-d" />
          <span className="deco-bar deco-bar-e" /><span className="deco-bar deco-bar-f" />
          <span className="deco-line" />
        </div>
      </section>

      <section className="metric-grid" aria-label="Monthly key metrics">
        <MetricCard
          label="Team members"
          value={loading ? "—" : formatNumber(headcount)}
          note="Active employee records"
          icon={<Users size={19} />}
          color="blue"
        />
        <MetricCard
          label="Attendance rate"
          value={attendanceRate === null ? "—" : `${formatNumber(attendanceRate, 1)}%`}
          note="Average across working days"
          icon={<CheckCircle2 size={19} />}
          color="green"
        />
        <MetricCard
          label="Late arrivals"
          value={loading ? "—" : formatNumber(lateCount)}
          note="Across all departments"
          icon={<Clock3 size={19} />}
          color="amber"
        />
        <MetricCard
          label="Avg. work hours"
          value={workHoursAverage === null ? "—" : `${formatNumber(workHoursAverage, 1)}h`}
          note={`${formatNumber(presentDays, 0)} present days logged`}
          icon={<Activity size={19} />}
          color="violet"
        />
      </section>

      <div className="content-grid content-grid-main">
        <section className="panel trend-panel">
          <div className="panel-heading">
            <div>
              <div className="panel-title-row"><h2>Attendance trend</h2><span className="live-tag">LIVE DATA</span></div>
              <p>Daily attendance for <strong>{department || "your team"}</strong></p>
            </div>
            <label className="select-wrap compact-select">
              <span className="sr-only">Choose department for attendance trend</span>
              <select value={department} onChange={(event) => onDepartmentChange(event.target.value)}>
                {departments.map((item) => <option key={item} value={item}>{item}</option>)}
                {!departments.length && <option value="">No departments</option>}
              </select>
              <ChevronDown size={15} aria-hidden="true" />
            </label>
          </div>
          <TrendChart items={trend} />
          <div className="chart-footnote">
            <span><i className="legend-dot legend-blue" /> Daily rate</span>
            <span><i className="legend-dot legend-mint" /> 7-day average</span>
            <span className="chart-period">{trend.length ? `${trend.length} days` : monthName(month)}</span>
          </div>
        </section>

        <section className="panel department-panel">
          <div className="panel-heading">
            <div><h2>Department pulse</h2><p>Monthly attendance snapshot</p></div>
            <button className="text-button" onClick={onViewAnalytics}>Details <ArrowUpRight size={15} /></button>
          </div>
          <DepartmentList items={departmentSummary} />
        </section>
      </div>

      <div className="content-grid content-grid-bottom">
        <section className="panel leaderboard-panel">
          <div className="panel-heading">
            <div><h2>Needs a little nudge</h2><p>Top late arrivals this month</p></div>
            <span className="soft-icon amber-icon"><Clock3 size={17} /></span>
          </div>
          <LeaderboardList items={leaderboard} employees={employees} />
        </section>
        <section className="panel recent-panel">
          <div className="panel-heading">
            <div><h2>Recent attendance</h2><p>Latest records in {monthName(month)}</p></div>
            <button className="text-button" onClick={onViewAttendance}>View all <ArrowUpRight size={15} /></button>
          </div>
          <div className="recent-list">
            {recentAttendance.length ? recentAttendance.slice(0, 5).map((record) => {
              const employee = employees.find((item) => item.emp_code === record.emp_code);
              return (
                <div className="recent-row" key={`${record.emp_code}-${record.date}`}>
                  <div className={`mini-avatar avatar-${Math.abs(record.emp_code.charCodeAt(5) || 0) % 5}`}>{initials(employee?.name ?? record.emp_code)}</div>
                  <div className="recent-person"><strong>{employee?.name ?? record.emp_code}</strong><span>{record.emp_code} · {displayDate(record.date)}</span></div>
                  <span className={statusClass(record.status)}>{record.status.replace("_", " ")}</span>
                </div>
              );
            }) : <EmptyState title="No attendance records yet" detail="Records will appear here as your team punches in." />}
          </div>
        </section>
      </div>
    </>
  );
}

function MetricCard({
  label,
  value,
  note,
  icon,
  color,
}: {
  label: string;
  value: string;
  note: string;
  icon: React.ReactNode;
  color: string;
}) {
  return (
    <article className="metric-card">
      <div className="metric-top"><span>{label}</span><span className={`metric-icon ${color}`}>{icon}</span></div>
      <div className="metric-value">{value}</div>
      <div className="metric-note">{note}</div>
    </article>
  );
}

function TrendChart({ items }: { items: DepartmentTrendItem[] }) {
  const working = items.filter(
    (item) => item.is_working_day && item.attendance_rate !== null,
  );
  if (!working.length) {
    return <EmptyState title="Trend data will appear here" detail="Select a department with attendance records to view its trend." />;
  }
  const width = 720;
  const height = 220;
  const insetX = 34;
  const insetY = 22;
  const x = (index: number) =>
    insetX + (index * (width - insetX * 2)) / Math.max(working.length - 1, 1);
  const y = (value: number) =>
    insetY + ((100 - Math.max(0, Math.min(100, value))) * (height - insetY * 2)) / 100;
  const linePath = (values: Array<number | null>) =>
    values
      .map((value, index) =>
        value === null
          ? ""
          : `${index === 0 || values[index - 1] === null ? "M" : "L"}${x(index)},${y(value)}`,
      )
      .filter(Boolean)
      .join(" ");
  const rates = working.map((item) => item.attendance_rate);
  const averages = working.map((item) => item.moving_avg_7d);
  const areaPath = `${linePath(rates)} L${x(working.length - 1)},${height - insetY} L${x(0)},${height - insetY} Z`;
  const labels = [working[0], working[Math.floor(working.length / 2)], working[working.length - 1]];

  return (
    <div className="chart-wrap">
      <div className="chart-y-labels" aria-hidden="true"><span>100%</span><span>75%</span><span>50%</span><span>25%</span><span>0%</span></div>
      <svg className="trend-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Attendance rate trend with ${working.length} working days`}>
        {[0, 25, 50, 75, 100].map((value) => (
          <line key={value} x1={insetX} x2={width - insetX} y1={y(value)} y2={y(value)} className="chart-gridline" />
        ))}
        <path d={areaPath} className="chart-area" />
        <path d={linePath(averages)} className="chart-average" />
        <path d={linePath(rates)} className="chart-line" />
        {working.map((item, index) => (
          <circle key={item.date} cx={x(index)} cy={y(item.attendance_rate ?? 0)} r="3.3" className="chart-point">
            <title>{displayDate(item.date)}: {formatNumber(item.attendance_rate ?? 0, 1)}%</title>
          </circle>
        ))}
      </svg>
      <div className="chart-x-labels">
        {labels.map((item, index) => <span key={`${item.date}-${index}`}>{displayDate(item.date).replace(/\s\d{4}$/, "")}</span>)}
      </div>
    </div>
  );
}

function DepartmentList({ items }: { items: DepartmentSummaryItem[] }) {
  const max = Math.max(...items.map((item) => item.present_days), 1);
  if (!items.length) return <EmptyState title="No department data" detail="Add employees to start seeing team summaries." />;
  return (
    <div className="department-list">
      {items.map((item, index) => (
        <div className="department-row" key={item.department}>
          <div className={`department-icon department-icon-${index % 4}`}><Building2 size={17} /></div>
          <div className="department-main">
            <div className="department-label"><strong>{item.department}</strong><span>{item.headcount} people</span></div>
            <div className="bar-track"><span style={{ width: `${Math.min(100, (item.present_days / max) * 100)}%` }} /></div>
          </div>
          <div className="department-value"><strong>{formatNumber(item.present_days, 0)}</strong><span>present days</span></div>
        </div>
      ))}
    </div>
  );
}

function LeaderboardList({
  items,
  employees,
}: {
  items: LeaderboardItem[];
  employees: Employee[];
}) {
  if (!items.length) return <EmptyState title="A punctual team" detail="No late arrivals have been recorded this month." />;
  return (
    <div className="leaderboard-list">
      {items.slice(0, 5).map((item, index) => {
        const employee = employees.find((person) => person.emp_code === item.emp_code);
        return (
          <div className="leader-row" key={item.emp_code}>
            <span className={`leader-rank ${index === 0 ? "rank-first" : ""}`}>{String(item.rank).padStart(2, "0")}</span>
            <div className={`mini-avatar avatar-${index % 5}`}>{initials(item.name)}</div>
            <div className="leader-person"><strong>{item.name}</strong><span>{employee?.department ?? item.department}</span></div>
            <div className="leader-metric"><strong>{item.total_late_minutes}m</strong><span>{item.late_count} late {item.late_count === 1 ? "day" : "days"}</span></div>
          </div>
        );
      })}
    </div>
  );
}

function AttendancePage({
  filters,
  setFilters,
  employees,
  result,
  loading,
  error,
  page,
  onPageChange,
  onSearch,
  onPunchOut,
  onCorrect,
  onRetry,
}: {
  filters: AttendanceFilters;
  setFilters: (next: AttendanceFilters) => void;
  employees: Employee[];
  result: PageResponse<AttendanceRecord> | null;
  loading: boolean;
  error: string;
  page: number;
  onPageChange: (value: number) => void;
  onSearch: () => void;
  onPunchOut: () => void;
  onCorrect: (record: AttendanceRecord) => void;
  onRetry: () => void;
}) {
  const update = (key: keyof AttendanceFilters, value: string) =>
    setFilters({ ...filters, [key]: value });
  const totalPages = Math.max(1, Math.ceil((result?.total ?? 0) / 10));

  return (
    <>
      <section className="panel filter-panel">
        <div className="filter-title"><SlidersHorizontal size={17} /><strong>Filter records</strong></div>
        <div className="filter-controls">
          <label className="filter-field">
            <span>Employee</span>
            <div className="input-with-icon"><Search size={15} /><select value={filters.emp_code} onChange={(event) => update("emp_code", event.target.value)}><option value="">All employees</option>{employees.map((employee) => <option key={employee.emp_code} value={employee.emp_code}>{employee.name} · {employee.emp_code}</option>)}</select><ChevronDown size={14} /></div>
          </label>
          <label className="filter-field"><span>From</span><input type="date" value={filters.date_from} onChange={(event) => update("date_from", event.target.value)} /></label>
          <label className="filter-field"><span>To</span><input type="date" value={filters.date_to} onChange={(event) => update("date_to", event.target.value)} /></label>
          <label className="filter-field">
            <span>Status</span>
            <div className="select-wrap"><select value={filters.status} onChange={(event) => update("status", event.target.value)}><option value="">All statuses</option>{statusOptions.map((status) => <option key={status} value={status}>{status.replace("_", " ")}</option>)}</select><ChevronDown size={14} /></div>
          </label>
          <button className="button button-primary filter-submit" onClick={onSearch}><Search size={16} /> Apply filters</button>
        </div>
      </section>

      <section className="panel table-panel">
        <div className="table-heading">
          <div><h2>Attendance records</h2><p>{result ? `${formatNumber(result.total)} records found` : "Filter and review your attendance records"}</p></div>
          <button className="button button-secondary" onClick={onPunchOut}><Clock3 size={16} /> Punch out</button>
        </div>
        {error && <div className="table-alert" role="alert"><AlertCircle size={16} />{error}<button onClick={onRetry}>Retry</button></div>}
        <div className="table-scroll">
          <table>
            <thead><tr><th>EMPLOYEE</th><th>DATE</th><th>STATUS</th><th>PUNCH IN</th><th>PUNCH OUT</th><th>HOURS</th><th>LATE</th><th aria-label="Actions" /></tr></thead>
            <tbody>
              {loading ? <TableLoading columns={8} /> : result?.items.length ? result.items.map((record) => {
                const employee = employees.find((item) => item.emp_code === record.emp_code);
                return (
                  <tr key={`${record.emp_code}-${record.date}`}>
                    <td><div className="table-person"><div className={`mini-avatar avatar-${Math.abs(record.emp_code.charCodeAt(5) || 0) % 5}`}>{initials(employee?.name ?? record.emp_code)}</div><div><strong>{employee?.name ?? record.emp_code}</strong><span>{record.emp_code}</span></div></div></td>
                    <td>{displayDate(record.date)}</td>
                    <td><span className={statusClass(record.status)}>{record.status.replace("_", " ")}</span></td>
                    <td className="time-cell">{displayTime(record.punch_in)}</td>
                    <td className="time-cell">{displayTime(record.punch_out)}</td>
                    <td>{record.work_hours === null ? "—" : `${formatNumber(record.work_hours, 2)}h`}{record.half_day && <span className="half-day-tag">Half day</span>}</td>
                    <td>{record.late_minutes ? <span className="late-value">{record.late_minutes} min</span> : <span className="on-time">On time</span>}</td>
                    <td><button className="row-action" onClick={() => onCorrect(record)} aria-label={`Correct attendance for ${employee?.name ?? record.emp_code} on ${record.date}`} title="Regularize attendance"><SlidersHorizontal size={16} /></button></td>
                  </tr>
                );
              }) : <tr><td colSpan={8}><EmptyState title="No records match" detail="Try changing the filters or date range." /></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="pagination">
          <span>Showing {result?.items.length ?? 0} of {formatNumber(result?.total ?? 0)}</span>
          <div className="pagination-actions">
            <button aria-label="Previous page" disabled={page <= 1 || loading} onClick={() => onPageChange(page - 1)}><ChevronLeft size={17} /></button>
            <span>Page <strong>{page}</strong> of <strong>{totalPages}</strong></span>
            <button aria-label="Next page" disabled={page >= totalPages || loading} onClick={() => onPageChange(page + 1)}><ChevronRight size={17} /></button>
          </div>
        </div>
      </section>
    </>
  );
}

function PeoplePage({
  employees,
  total,
  search,
  onSearch,
  onAdd,
  onMonthly,
}: {
  employees: Employee[];
  total: number;
  search: string;
  onSearch: (value: string) => void;
  onAdd: () => void;
  onMonthly: (employee: Employee) => void;
}) {
  return (
    <section className="panel people-panel">
      <div className="table-heading">
        <div><h2>Employee directory <span className="count-pill">{total}</span></h2><p>Employee profiles and assigned shifts</p></div>
        <div className="people-tools">
          <label className="search-box"><Search size={16} /><span className="sr-only">Search employees</span><input value={search} onChange={(event) => onSearch(event.target.value)} placeholder="Search people..." /></label>
          <button className="button button-primary" onClick={onAdd}><Plus size={17} /> Add employee</button>
        </div>
      </div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>EMPLOYEE</th><th>DEPARTMENT</th><th>EMAIL</th><th>SHIFT</th><th>JOINED</th><th /></tr></thead>
          <tbody>
            {employees.length ? employees.map((employee, index) => (
              <tr key={employee.emp_code}>
                <td><div className="table-person"><div className={`mini-avatar avatar-${index % 5}`}>{initials(employee.name)}</div><div><strong>{employee.name}</strong><span>{employee.emp_code}</span></div></div></td>
                <td><span className="department-pill"><Building2 size={13} />{employee.department}</span></td>
                <td className="email-cell">{employee.email}</td>
                <td className="time-cell">{employee.shift_start} – {employee.shift_end}</td>
                <td>{displayDate(employee.joined_on)}</td>
                <td><button className="text-button" onClick={() => onMonthly(employee)}>Monthly report <ArrowUpRight size={14} /></button></td>
              </tr>
            )) : <tr><td colSpan={6}><EmptyState title="No people found" detail={search ? "Try another name, employee code, or department." : "Add your first employee to get started."} /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="directory-footnote"><Users size={15} /> Showing up to 100 employees. Employee list is loaded directly from the API.</div>
    </section>
  );
}

function AnalyticsPage({
  month,
  departments,
  department,
  onDepartmentChange,
  employees,
  selectedEmployee,
  onEmployeeChange,
  monthly,
  trend,
  departmentSummary,
  leaderboard,
  onRunDiagnostic,
  diagnostic,
}: {
  month: string;
  departments: string[];
  department: string;
  onDepartmentChange: (value: string) => void;
  employees: Employee[];
  selectedEmployee: string;
  onEmployeeChange: (value: string) => void;
  monthly: EmployeeMonthly | null;
  trend: DepartmentTrendItem[];
  departmentSummary: DepartmentSummaryItem[];
  leaderboard: LeaderboardItem[];
  onRunDiagnostic: () => void;
  diagnostic: Record<string, unknown> | null;
}) {
  return (
    <>
      <section className="analytics-controls">
        <label className="filter-field"><span>Department trend</span><div className="select-wrap"><select value={department} onChange={(event) => onDepartmentChange(event.target.value)}>{departments.map((item) => <option key={item} value={item}>{item}</option>)}{!departments.length && <option value="">No departments</option>}</select><ChevronDown size={14} /></div></label>
        <label className="filter-field employee-analytics-select"><span>Employee monthly summary</span><div className="select-wrap"><select value={selectedEmployee} onChange={(event) => onEmployeeChange(event.target.value)}><option value="">Choose an employee</option>{employees.map((employee) => <option key={employee.emp_code} value={employee.emp_code}>{employee.name} · {employee.emp_code}</option>)}</select><ChevronDown size={14} /></div></label>
        <div className="analytics-period"><CalendarDays size={16} /> {monthName(month)}</div>
      </section>

      {monthly && (
        <section className="employee-summary panel">
          <div className="employee-summary-heading"><div className="summary-badge"><UserRound size={18} /></div><div><h2>Monthly employee summary</h2><p>{employees.find((item) => item.emp_code === monthly.emp_code)?.name ?? monthly.emp_code} · {monthly.emp_code}</p></div></div>
          <div className="summary-stats">
            <SummaryStat label="Attendance" value={monthly.attendance_pct === null ? "—" : `${formatNumber(monthly.attendance_pct, 1)}%`} />
            <SummaryStat label="Present days" value={formatNumber(monthly.present_days, 1)} />
            <SummaryStat label="Working days" value={formatNumber(monthly.working_days)} />
            <SummaryStat label="Leave days" value={formatNumber(monthly.leave_days)} />
            <SummaryStat label="Late arrivals" value={formatNumber(monthly.late_count)} />
            <SummaryStat label="Overtime" value={`${formatNumber(monthly.total_overtime_minutes)}m`} />
          </div>
        </section>
      )}

      <div className="content-grid content-grid-main">
        <section className="panel trend-panel">
          <div className="panel-heading"><div><h2>Department attendance trend</h2><p>Daily rate and 7-day moving average · {department || "—"}</p></div><span className="soft-icon blue-icon"><BarChart3 size={17} /></span></div>
          <TrendChart items={trend} />
          <div className="chart-footnote"><span><i className="legend-dot legend-blue" /> Daily rate</span><span><i className="legend-dot legend-mint" /> 7-day average</span><span className="chart-period">{trend.length} days</span></div>
        </section>
        <section className="panel department-panel">
          <div className="panel-heading"><div><h2>Department summary</h2><p>People and attendance in {monthName(month)}</p></div></div>
          <DepartmentList items={departmentSummary} />
        </section>
      </div>

      <div className="content-grid analytics-bottom">
        <section className="panel leaderboard-panel">
          <div className="panel-heading"><div><h2>Late arrivals</h2><p>Ranked by total late minutes</p></div></div>
          <LeaderboardList items={leaderboard} employees={employees} />
        </section>
        <section className="panel diagnostics-panel">
          <div className="panel-heading"><div><h2>Database query plan</h2><p>Inspect index usage for the attendance listing query.</p></div><span className="soft-icon green-icon"><ShieldCheck size={17} /></span></div>
          <div className="diagnostic-action"><p>This read-only diagnostic uses the backend explain endpoint.</p><button className="button button-secondary" onClick={onRunDiagnostic}><Activity size={16} /> Inspect query plan</button></div>
          {diagnostic && (() => {
            const explain = objectValue(diagnostic.explain);
            const stats = objectValue(explain?.executionStats);
            const values = [
              ["Winning index", findStringField(explain?.queryPlanner, "indexName") ?? "Collection scan"],
              ["Execution time", `${String(stats?.executionTimeMillis ?? "—")} ms`],
              ["Documents examined", String(stats?.totalDocsExamined ?? "—")],
              ["Keys examined", String(stats?.totalKeysExamined ?? "—")],
              ["Documents returned", String(stats?.nReturned ?? "—")],
            ];
            return (
              <div className="diagnostic-summary" aria-live="polite">
                {values.map(([label, value]) => <div className="diagnostic-metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
              </div>
            );
          })()}
        </section>
      </div>
    </>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return <div className="summary-stat"><span>{label}</span><strong>{value}</strong></div>;
}

function TableLoading({ columns }: { columns: number }) {
  return (
    <tr><td colSpan={columns}><div className="loading-row"><span className="spinner" /> Loading attendance records…</div></td></tr>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><div className="empty-icon"><CalendarDays size={18} /></div><strong>{title}</strong><span>{detail}</span></div>;
}

function ModalFrame({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading"><div><h2 id="modal-title">{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={18} /></button></div>
        {children}
      </section>
    </div>
  );
}

function EmployeeModal({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (body: EmployeeInput) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<EmployeeInput>({
    emp_code: "",
    name: "",
    email: "",
    department: "",
    shift_start: "09:30",
    shift_end: "18:30",
    joined_on: localDate(),
  });
  const update = (key: keyof EmployeeInput, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(form);
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalFrame title="Add employee" subtitle="Create an employee profile in the attendance system." onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => void submit(event)}>
        {error && <div className="form-error" role="alert"><AlertCircle size={16} />{error}</div>}
        <div className="form-grid">
          <label className="form-field"><span>Employee code <i>*</i></span><input value={form.emp_code} onChange={(event) => update("emp_code", event.target.value)} required maxLength={40} autoFocus placeholder="e.g. EMP0007" /></label>
          <label className="form-field"><span>Full name <i>*</i></span><input value={form.name} onChange={(event) => update("name", event.target.value)} required maxLength={100} placeholder="Employee name" /></label>
          <label className="form-field"><span>Email address <i>*</i></span><input type="email" autoComplete="email" value={form.email} onChange={(event) => update("email", event.target.value)} required placeholder="name@company.com" /></label>
          <label className="form-field"><span>Department <i>*</i></span><input value={form.department} onChange={(event) => update("department", event.target.value)} required maxLength={100} placeholder="e.g. Engineering" /></label>
          <label className="form-field"><span>Shift starts <i>*</i></span><input type="time" value={form.shift_start} onChange={(event) => update("shift_start", event.target.value)} required /></label>
          <label className="form-field"><span>Shift ends <i>*</i></span><input type="time" value={form.shift_end} onChange={(event) => update("shift_end", event.target.value)} required /></label>
          <label className="form-field form-full"><span>Joining date <i>*</i></span><input type="date" value={form.joined_on} onChange={(event) => update("joined_on", event.target.value)} required /></label>
        </div>
        <div className="modal-footer"><span><i>*</i> Required fields</span><div><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy && <span className="button-spinner" />}Create employee</button></div></div>
      </form>
    </ModalFrame>
  );
}

function PunchModal({
  mode,
  employees,
  onClose,
  onSave,
}: {
  mode: "in" | "out";
  employees: Employee[];
  onClose: () => void;
  onSave: (empCode: string, status: "PRESENT" | "WFH" | "ON_DUTY") => Promise<void>;
}) {
  const [empCode, setEmpCode] = useState("");
  const [status, setStatus] = useState<"PRESENT" | "WFH" | "ON_DUTY">("PRESENT");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSave(empCode, status);
    } catch (reason) {
      setError(getErrorMessage(reason));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalFrame title={mode === "in" ? "Record punch-in" : "Record punch-out"} subtitle={mode === "in" ? "The API will use the current server time." : "The latest open attendance record will be completed."} onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => void submit(event)}>
        {error && <div className="form-error" role="alert"><AlertCircle size={16} />{error}</div>}
        <label className="form-field"><span>Employee <i>*</i></span><select value={empCode} onChange={(event) => setEmpCode(event.target.value)} required autoFocus><option value="">Select an employee</option>{employees.map((employee) => <option key={employee.emp_code} value={employee.emp_code}>{employee.name} · {employee.emp_code}</option>)}</select></label>
        {mode === "in" && <label className="form-field"><span>Attendance type <i>*</i></span><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}><option value="PRESENT">Present</option><option value="WFH">Work from home</option><option value="ON_DUTY">On duty</option></select></label>}
        <div className="modal-info"><Clock3 size={16} /><span>Times are recorded by the API in epoch milliseconds and displayed in IST.</span></div>
        <div className="modal-footer"><span /><div><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy || !employees.length}>{busy && <span className="button-spinner" />}{mode === "in" ? "Record punch-in" : "Record punch-out"}</button></div></div>
      </form>
    </ModalFrame>
  );
}

function RegularizeModal({
  record,
  onClose,
  onSave,
}: {
  record: AttendanceRecord;
  onClose: () => void;
  onSave: (body: {
    status: AttendanceStatus;
    punch_in?: number;
    punch_out?: number;
    reason: string;
    regularized_by: string;
  }) => Promise<void>;
}) {
  const [status, setStatus] = useState<AttendanceStatus>(record.status);
  const [punchIn, setPunchIn] = useState(istInput(record.punch_in));
  const [punchOut, setPunchOut] = useState(istInput(record.punch_out));
  const [reason, setReason] = useState("");
  const [regularizedBy, setRegularizedBy] = useState("HR Administrator");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body: {
        status: AttendanceStatus;
        punch_in?: number;
        punch_out?: number;
        reason: string;
        regularized_by: string;
      } = { status, reason, regularized_by: regularizedBy };
      if (status !== "ABSENT" && status !== "LEAVE") {
        const punchInMillis = parseIstInput(punchIn);
        if (punchInMillis === undefined || !Number.isFinite(punchInMillis)) {
          throw new Error("A valid punch-in time is required for a present record.");
        }
        body.punch_in = punchInMillis;
        const punchOutMillis = parseIstInput(punchOut);
        if (punchOut && Number.isFinite(punchOutMillis)) body.punch_out = punchOutMillis;
      }
      await onSave(body);
    } catch (reasonValue) {
      setError(getErrorMessage(reasonValue));
    } finally {
      setBusy(false);
    }
  };
  return (
    <ModalFrame title="Regularize attendance" subtitle={`${record.emp_code} · ${displayDate(record.date)}. Every change is added to the audit history.`} onClose={onClose}>
      <form className="modal-form" onSubmit={(event) => void submit(event)}>
        {error && <div className="form-error" role="alert"><AlertCircle size={16} />{error}</div>}
        <label className="form-field"><span>Status <i>*</i></span><select value={status} onChange={(event) => setStatus(event.target.value as AttendanceStatus)}>{statusOptions.map((item) => <option key={item} value={item}>{item.replace("_", " ")}</option>)}</select></label>
        {status !== "ABSENT" && status !== "LEAVE" && (
          <div className="form-grid">
            <label className="form-field"><span>Punch-in time · IST <i>*</i></span><input type="datetime-local" value={punchIn} onChange={(event) => setPunchIn(event.target.value)} required /></label>
            <label className="form-field"><span>Punch-out time · IST</span><input type="datetime-local" value={punchOut} onChange={(event) => setPunchOut(event.target.value)} /></label>
          </div>
        )}
        <label className="form-field"><span>Reason for correction <i>*</i></span><textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={5} maxLength={200} required rows={3} placeholder="Add context for the audit trail (5–200 characters)" /></label>
        <label className="form-field"><span>Updated by <i>*</i></span><input value={regularizedBy} onChange={(event) => setRegularizedBy(event.target.value)} maxLength={50} required /></label>
        <div className="modal-info"><ShieldCheck size={16} /><span>Original values, change details, and your reason will be retained in the record history.</span></div>
        <div className="modal-footer"><span><i>*</i> Required fields</span><div><button type="button" className="button button-secondary" onClick={onClose}>Cancel</button><button type="submit" className="button button-primary" disabled={busy}>{busy && <span className="button-spinner" />}Save correction</button></div></div>
      </form>
    </ModalFrame>
  );
}

export default App;
