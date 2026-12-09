import { lazy, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppLayout from '../layouts/AppLayout';
import { useAuth } from '../hooks/useAuth';
import { ChangePasswordPage, ForgotPasswordPage, LoginPage, ResetPasswordPage } from '../pages/AuthPages';
import { Button, Empty, Spinner } from '../components/ui';

const Dashboard = lazy(() => import('../pages/DashboardPage'));
const Members = lazy(() => import('../pages/MembersPage'));
const MemberForm = lazy(() => import('../pages/MemberFormPage'));
const MemberProfile = lazy(() => import('../pages/MemberProfilePage'));
const Scanner = lazy(() => import('../pages/ScannerPage'));
const Attendance = lazy(() => import('../pages/AttendancePage'));
const Services = lazy(() => import('../pages/ServicesPage'));
const Departments = lazy(() => import('../pages/DepartmentsPage'));
const DepartmentDetail = lazy(() => import('../pages/DepartmentDetailPage'));
const Reports = lazy(() => import('../pages/ReportsPage'));
const Users = lazy(() => import('../pages/UsersPage'));
const Audit = lazy(() => import('../pages/AuditPage'));
const SettingsPage = lazy(() => import('../pages/SettingsPage'));

/** UI convenience only: the API enforces every permission itself. */
function Guard({ permission, children }: { permission: string; children: ReactNode }) {
  const { can } = useAuth();
  return can(permission) ? <>{children}</> : <Empty>You don't have access to this page.</Empty>;
}

export default function AppRoutes() {
  const { user, loading, unreachable, retry, can } = useAuth();
  if (loading) return <Spinner />;
  if (unreachable) {
    return (
      <Empty>
        <p>Can't reach the server.</p>
        <Button onClick={retry}>Try again</Button>
      </Empty>
    );
  }
  if (!user) {
    return (
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }
  if (user.mustChangePassword) return <ChangePasswordPage forced />;

  const page = (permission: string, element: ReactNode) => <Guard permission={permission}>{element}</Guard>;
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={can('dashboard.read') ? <Dashboard /> : <Navigate to="/scanner" replace />} />
        <Route path="scanner" element={page('attendance.record', <Scanner />)} />
        <Route path="members" element={page('members.read', <Members />)} />
        <Route path="members/new" element={page('members.write', <MemberForm />)} />
        <Route path="members/:id" element={page('members.read', <MemberProfile />)} />
        <Route path="members/:id/edit" element={page('members.write', <MemberForm />)} />
        <Route path="attendance" element={page('attendance.read', <Attendance />)} />
        <Route path="services" element={page('services.read', <Services />)} />
        <Route path="departments" element={page('departments.read', <Departments />)} />
        <Route path="departments/:id" element={page('departments.read', <DepartmentDetail />)} />
        <Route path="reports" element={page('reports.read', <Reports />)} />
        <Route path="users" element={page('users.manage', <Users />)} />
        <Route path="audit" element={page('audit.read', <Audit />)} />
        <Route path="settings" element={page('settings.manage', <SettingsPage />)} />
        <Route path="password" element={<ChangePasswordPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
