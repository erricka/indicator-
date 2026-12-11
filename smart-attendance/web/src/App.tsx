import type { ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { AppLayout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import type { Permission, PlatformPermission } from './lib/types';
import { AccountPage } from './pages/Account';
import { AuditLogPage } from './pages/AuditLog';
import { AnnouncementsPage } from './pages/Announcements';
import { AttendancePage } from './pages/Attendance';
import { AttendanceSheetPage } from './pages/AttendanceSheet';
import { CalendarPage } from './pages/Calendar';
import { CheckinsPage } from './pages/Checkins';
import { DashboardPage } from './pages/Dashboard';
import { EmployeesPage } from './pages/Employees';
import { HolidaysPage } from './pages/Holidays';
import { LeavePage } from './pages/Leave';
import { LoginPage, PORTAL_PATH } from './pages/Login';
import { MissedPage } from './pages/Missed';
import { MyAttendancePage } from './pages/MyAttendance';
import { OvertimePage } from './pages/Overtime';
import { ReportsPage } from './pages/Reports';
import { RosterPage } from './pages/Roster';
import { SchedulesPage } from './pages/Schedules';
import { SettingsPage } from './pages/Settings';
import { SitesPage } from './pages/Sites';
import { StructurePage } from './pages/Structure';
import { MonitoringPage } from './platform/Monitoring';
import { PlatformLayout } from './platform/PlatformLayout';
import { TenantDetailPage } from './platform/TenantDetail';
import { TenantsPage } from './platform/Tenants';
import { PlatformUsersPage } from './platform/Users';

function Loading() {
  return (
    <div className="grid h-full place-items-center">
      <Spinner className="size-7" />
    </div>
  );
}

function RequireCompany({ children }: { children: ReactNode }) {
  const { me, loading, signedIn } = useAuth();
  if (!signedIn) return <Navigate to="/login" replace />;
  if (loading || !me) return <Loading />;
  if (me.type === 'super_admin') return <Navigate to="/platform" replace />;
  return children;
}

function RequirePlatform({ children }: { children: ReactNode }) {
  const { me, loading, signedIn } = useAuth();
  if (!signedIn) return <Navigate to={PORTAL_PATH} replace />;
  if (loading || !me) return <Loading />;
  if (me.type !== 'super_admin') return <Navigate to="/" replace />;
  return children;
}

function PlatformGate({ perms, children }: { perms: PlatformPermission[]; children: ReactNode }) {
  const { platformCan } = useAuth();
  return platformCan(...perms) ? children : <Navigate to="/platform" replace />;
}

function Gate({ perms, children }: { perms: Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  return can(...perms) ? children : <Navigate to="/me" replace />;
}

function Home() {
  const { can } = useAuth();
  return can('reports.department', 'reports.all', 'checkin.control', 'staff.create') ? <DashboardPage /> : <Navigate to="/me" replace />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path={PORTAL_PATH} element={<LoginPage portal />} />
      <Route path="/platform" element={<RequirePlatform><PlatformLayout /></RequirePlatform>}>
        <Route index element={<TenantsPage />} />
        <Route path="tenants/:id" element={<TenantDetailPage />} />
        <Route path="monitoring" element={<PlatformGate perms={['monitoring.view']}><MonitoringPage /></PlatformGate>} />
        <Route path="users" element={<PlatformGate perms={['users.manage']}><PlatformUsersPage /></PlatformGate>} />
      </Route>
      <Route element={<RequireCompany><AppLayout /></RequireCompany>}>
        <Route index element={<Home />} />
        <Route path="me" element={<MyAttendancePage />} />
        <Route path="calendar" element={<CalendarPage />} />
        <Route path="company/employees" element={<Gate perms={['staff.create', 'staff.manage', 'checkin.control']}><EmployeesPage /></Gate>} />
        <Route path="company/structure" element={<Gate perms={['settings.manage']}><StructurePage /></Gate>} />
        <Route path="company/sites" element={<Gate perms={['settings.manage']}><SitesPage /></Gate>} />
        <Route path="company/schedules" element={<Gate perms={['settings.manage']}><SchedulesPage /></Gate>} />
        <Route path="company/roster" element={<Gate perms={['checkin.control']}><RosterPage /></Gate>} />
        <Route path="company/holidays" element={<Gate perms={['settings.manage']}><HolidaysPage /></Gate>} />
        <Route path="company/audit-log" element={<Gate perms={['settings.manage']}><AuditLogPage /></Gate>} />
        <Route path="activities/attendance" element={<Gate perms={['reports.department', 'reports.all']}><AttendancePage /></Gate>} />
        <Route path="activities/leave" element={<Gate perms={['requests.approve', 'leave.manage']}><LeavePage /></Gate>} />
        <Route path="activities/missed" element={<Gate perms={['requests.approve']}><MissedPage /></Gate>} />
        <Route path="activities/overtime" element={<Gate perms={['requests.approve']}><OvertimePage /></Gate>} />
        <Route path="activities/check-ins" element={<Gate perms={['checkin.control', 'corrections.edit']}><CheckinsPage /></Gate>} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="reports/sheet" element={<AttendanceSheetPage />} />
        <Route path="announcements" element={<Gate perms={['settings.manage']}><AnnouncementsPage /></Gate>} />
        <Route path="settings" element={<Gate perms={['settings.manage', 'leave.manage']}><SettingsPage /></Gate>} />
        <Route path="account" element={<AccountPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
