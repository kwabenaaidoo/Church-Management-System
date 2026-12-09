// Small shadcn-style component set.
import { forwardRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import * as RadixDialog from '@radix-ui/react-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertCircle, Inbox, Loader2, X } from 'lucide-react';
import { cn, label as toLabel } from '../lib/utils';
import { usePhoto } from '../hooks';

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap transition disabled:opacity-50 disabled:pointer-events-none cursor-pointer',
  {
    variants: {
      variant: {
        primary: 'bg-primary text-on-primary hover:opacity-90',
        secondary: 'border border-line bg-surface hover:bg-raised',
        ghost: 'hover:bg-raised',
        danger: 'border border-bad/40 text-bad hover:bg-bad/10',
      },
      size: { md: 'h-10 px-4 text-sm', sm: 'h-8 px-3 text-xs', icon: 'h-10 w-10' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof button> & { busy?: boolean };
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ variant, size, busy, className, children, disabled, type = 'button', ...props }, ref) => (
  <button ref={ref} type={type} className={cn(button({ variant, size }), className)} disabled={disabled || busy} {...props}>
    {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
    {children}
  </button>
));
export const buttonClass = (props?: VariantProps<typeof button>) => button(props);

const control = 'w-full rounded-lg border border-line bg-surface px-3 text-base sm:text-sm placeholder:text-muted/70 aria-invalid:border-bad';
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn(control, 'h-10', className)} {...p} />
));
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, ...p }, ref) => (
  <select ref={ref} className={cn(control, 'h-10', className)} {...p} />
));
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => (
  <textarea ref={ref} className={cn(control, 'min-h-24 py-2', className)} {...p} />
));

export function Field({ label, required, error, children, className }: { label: string; required?: boolean; error?: string; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1 block text-sm font-medium">
        {label}
        {required && <span className="text-bad" title="Required"> *</span>}
      </span>
      {children}
      {error && <span role="alert" className="mt-1 block text-xs text-bad">{error}</span>}
    </label>
  );
}

export const Card = ({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section className={cn('min-w-0 rounded-xl border border-line bg-surface p-4 sm:p-5', className)}>
    {(title || action) && (
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        {action}
      </div>
    )}
    {children}
  </section>
);

export const PageHeader = ({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) => (
  <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
    </div>
    {children && <div className="flex flex-wrap gap-2">{children}</div>}
  </header>
);

const TONES: Record<string, string> = {
  ACTIVE: 'text-ok bg-ok/10', COMPLETED: 'text-muted bg-raised', SCHEDULED: 'text-primary bg-primary/10',
  INACTIVE: 'text-warn bg-warn/10', DISABLED: 'text-warn bg-warn/10', CANCELLED: 'text-bad bg-bad/10',
  REVOKED: 'text-bad bg-bad/10', DECEASED: 'text-muted bg-raised', TRANSFERRED: 'text-muted bg-raised',
};
export const Badge = ({ value, children }: { value: string; children?: ReactNode }) => (
  <span className={cn('inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold', TONES[value] ?? 'bg-raised text-muted')}>
    {children ?? toLabel(value)}
  </span>
);

export function Dialog({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  return (
    <RadixDialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="fixed inset-0 z-40 bg-black/50" />
        <RadixDialog.Content
          aria-describedby={undefined}
          className="fixed inset-x-3 top-1/2 z-50 mx-auto max-h-[90dvh] max-w-lg -translate-y-1/2 overflow-y-auto rounded-xl border border-line bg-surface p-5 text-text shadow-xl"
        >
          <div className="mb-4 flex items-start justify-between gap-3">
            <RadixDialog.Title className="font-display text-xl font-semibold">{title}</RadixDialog.Title>
            <RadixDialog.Close aria-label="Close" className="cursor-pointer rounded p-1 hover:bg-raised">
              <X className="size-5" />
            </RadixDialog.Close>
          </div>
          {children}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}

/** A button that asks before doing something destructive. */
export function ConfirmButton({ title, message, confirmText = 'Confirm', onConfirm, children, ...props }: ButtonProps & { title: string; message: string; confirmText?: string; onConfirm: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button {...props} onClick={() => setOpen(true)}>{children}</Button>
      <Dialog open={open} onClose={() => setOpen(false)} title={title}>
        <p className="text-sm text-muted">{message}</p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={() => { setOpen(false); onConfirm(); }}>{confirmText}</Button>
        </div>
      </Dialog>
    </>
  );
}

export const Spinner = ({ text = 'Loading…' }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
    <Loader2 className="size-4 animate-spin" aria-hidden /> {text}
  </div>
);
export const ErrorState = ({ error, retry }: { error: Error; retry?: () => void }) => (
  <div role="alert" className="flex flex-col items-center gap-3 py-10 text-center">
    <AlertCircle className="size-7 text-bad" aria-hidden />
    <p className="text-sm">{error.message}</p>
    {retry && <Button variant="secondary" size="sm" onClick={retry}>Try again</Button>}
  </div>
);
export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted">
    <Inbox className="size-7" aria-hidden />
    {children}
  </div>
);

export interface Column<T> { header: string; cell: (row: T) => ReactNode; className?: string }

/** Table on wide screens, stacked cards on phones. */
export function DataTable<T extends { id: number | string }>({ columns, rows, empty = 'Nothing to show yet.' }: { columns: Column<T>[]; rows: T[]; empty?: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-line text-xs tracking-wide text-muted uppercase">
              {columns.map((c) => <th key={c.header} scope="col" className="px-3 py-2 font-semibold">{c.header}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-line/60 last:border-0 hover:bg-raised/60">
                {columns.map((c) => <td key={c.header} className={cn('px-3 py-2.5 align-middle', c.className)}>{c.cell(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((row) => (
          <li key={row.id} className="py-3">
            {columns.map((c, i) => (
              <div key={c.header} className={cn('flex justify-between gap-3 text-sm', i === 0 ? 'mb-1 font-semibold' : 'py-0.5')}>
                {i > 0 && <span className="text-muted">{c.header}</span>}
                <span className={i > 0 ? 'text-right' : ''}>{c.cell(row)}</span>
              </div>
            ))}
          </li>
        ))}
      </ul>
    </>
  );
}

export function Pagination({ page, pageSize, total, onChange }: { page: number; pageSize: number; total: number; onChange: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <nav aria-label="Pagination" className="mt-4 flex items-center justify-between gap-3 text-sm text-muted">
      <span>{total.toLocaleString()} record{total === 1 ? '' : 's'}</span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onChange(page - 1)}>Previous</Button>
        <span>{page} / {pages}</span>
        <Button variant="secondary" size="sm" disabled={page >= pages} onClick={() => onChange(page + 1)}>Next</Button>
      </div>
    </nav>
  );
}

export function Avatar({ id, name, version, className }: { id: number; name: string; version: number | null | undefined; className?: string }) {
  const { data } = usePhoto(id, version);
  const parts = name.split(' ').filter(Boolean);
  return data ? (
    <img src={data} alt="" className={cn('size-10 shrink-0 rounded-full object-cover', className)} />
  ) : (
    <span aria-hidden className={cn('flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/15 text-sm font-bold text-primary', className)}>
      {(parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')}
    </span>
  );
}
