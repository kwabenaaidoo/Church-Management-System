import { Suspense, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import * as RadixDialog from '@radix-ui/react-dialog';
import { BarChart3, Building2, CalendarDays, ClipboardCheck, Cross, FileText, LayoutDashboard, LogOut, Menu, Moon, ScanLine, ScrollText, Settings, Sun, UserCog, Users } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useSettings } from '../hooks';
import { cn, label } from '../lib/utils';
import { Button, Spinner } from '../components/ui';
import { readQueue } from '../lib/offlineQueue';

const NAV = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, permission: 'dashboard.read' },
  { to: '/scanner', label: 'Attendance Scanner', icon: ScanLine, permission: 'attendance.record' },
  { to: '/members', label: 'Members', icon: Users, permission: 'members.read' },
  { to: '/attendance', label: 'Attendance', icon: ClipboardCheck, permission: 'attendance.read' },
  { to: '/services', label: 'Services & Events', icon: CalendarDays, permission: 'services.read' },
  { to: '/departments', label: 'Departments', icon: Building2, permission: 'departments.read' },
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'reports.read' },
  { to: '/users', label: 'Users', icon: UserCog, permission: 'users.manage' },
  { to: '/audit', label: 'Audit Log', icon: ScrollText, permission: 'audit.read' },
  { to: '/settings', label: 'Settings', icon: Settings, permission: 'settings.manage' },
];

export function toggleTheme() {
  const dark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch { /* private mode */ }
}

export function Brand() {
  const { churchName, logoUrl } = useSettings();
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logoUrl ? (
        <img src={logoUrl} alt="" className="size-9 rounded-lg bg-white object-contain p-0.5" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-[#352a5f] text-[#e8b84b]"><Cross className="size-5" aria-hidden /></span>
      )}
      <span className="truncate font-display text-lg font-semibold">{churchName}</span>
    </div>
  );
}

export default function AppLayout() {
  const { user, can, logout } = useAuth();
  const [open, setOpen] = useState(false);

  const signOut = () => {
    const pending = readQueue(user!.id).length;
    if (pending && !window.confirm(`${pending} scan(s) have not synced. They stay on this device until you sign in again. Sign out?`)) return;
    void logout();
  };

  const nav = (
    <div className="flex h-full flex-col gap-4 p-4">
      <Brand />
      <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Main">
        {NAV.filter((n) => can(n.permission)).map(({ to, label: text, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            end={to === '/'}
            onClick={() => setOpen(false)}
            className={({ isActive }) =>
              cn('flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium', isActive ? 'bg-primary text-on-primary' : 'hover:bg-raised')
            }
          >
            <Icon className="size-4" aria-hidden /> {text}
          </NavLink>
        ))}
      </nav>
      <div className="border-t border-line pt-3">
        <p className="truncate text-sm font-semibold">{user!.name}</p>
        <p className="text-xs text-muted">{label(user!.role)}</p>
        <div className="mt-2 flex flex-wrap gap-1">
          <Button variant="ghost" size="sm" onClick={toggleTheme} aria-label="Toggle dark mode">
            <Sun className="hidden size-4 dark:block" /><Moon className="size-4 dark:hidden" /> Theme
          </Button>
          <NavLink to="/password" onClick={() => setOpen(false)} className="inline-flex h-8 items-center gap-2 rounded-lg px-3 text-xs font-semibold hover:bg-raised">
            <FileText className="size-4" aria-hidden /> Password
          </NavLink>
          <Button variant="ghost" size="sm" onClick={signOut}><LogOut className="size-4" /> Sign out</Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-line bg-surface lg:block">{nav}</aside>
      <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-line bg-surface px-3 py-2 lg:hidden">
        <RadixDialog.Root open={open} onOpenChange={setOpen}>
          <RadixDialog.Trigger asChild>
            <Button variant="ghost" size="icon" aria-label="Open menu"><Menu className="size-5" /></Button>
          </RadixDialog.Trigger>
          <RadixDialog.Portal>
            <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
            <RadixDialog.Content aria-describedby={undefined} className="fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] bg-surface text-text shadow-xl">
              <RadixDialog.Title className="sr-only">Menu</RadixDialog.Title>
              {nav}
            </RadixDialog.Content>
          </RadixDialog.Portal>
        </RadixDialog.Root>
        <Brand />
      </div>
      <main className="mx-auto max-w-7xl p-4 sm:p-6">
        <Suspense fallback={<Spinner />}><Outlet /></Suspense>
      </main>
    </div>
  );
}
