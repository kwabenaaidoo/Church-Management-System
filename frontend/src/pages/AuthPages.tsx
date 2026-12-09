import { useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { Brand } from '../layouts/AppLayout';
import { Button, Card, Field, Input } from '../components/ui';

const Shell = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex min-h-dvh items-center justify-center p-4">
    <div className="w-full max-w-sm">
      <div className="mb-5 flex justify-center"><Brand /></div>
      <Card title={title}>{children}</Card>
    </div>
  </div>
);

const password = z.string().min(10, 'At least 10 characters.').regex(/[A-Za-z]/, 'Include a letter.').regex(/\d/, 'Include a number.');
const email = z.string().trim().email('Enter a valid email address.');

export function LoginPage() {
  const { login } = useAuth();
  const form = useForm<{ email: string; password: string }>({
    resolver: zodResolver(z.object({ email, password: z.string().min(1, 'Password is required.') })),
  });
  const { errors, isSubmitting } = form.formState;
  const submit = form.handleSubmit(async (v) => {
    try {
      await login(v.email, v.password);
      toast.success('Signed in');
    } catch (e) {
      toast.error((e as Error).message);
    }
  });
  return (
    <Shell title="Sign in">
      <form onSubmit={submit} className="space-y-3" noValidate>
        <Field label="Email" error={errors.email?.message}>
          <Input type="email" autoComplete="username" {...form.register('email')} />
        </Field>
        <Field label="Password" error={errors.password?.message}>
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </Field>
        <Button type="submit" className="w-full" busy={isSubmitting}>Sign in</Button>
        <Link to="/forgot-password" className="block text-center text-sm text-primary hover:underline">Forgot password?</Link>
      </form>
    </Shell>
  );
}

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email })) });
  const submit = form.handleSubmit(async (v) => {
    try {
      await api.post('/auth/forgot-password', v);
      setSent(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  });
  return (
    <Shell title="Reset password">
      {sent ? (
        <p className="text-sm">If that account exists, a reset link has been sent. It expires in 30 minutes.</p>
      ) : (
        <form onSubmit={submit} className="space-y-3" noValidate>
          <Field label="Email" error={form.formState.errors.email?.message}>
            <Input type="email" {...form.register('email')} />
          </Field>
          <Button type="submit" className="w-full" busy={form.formState.isSubmitting}>Send reset link</Button>
        </form>
      )}
      <Link to="/" className="mt-3 block text-center text-sm text-primary hover:underline">Back to sign in</Link>
    </Shell>
  );
}

const newPasswordShape = z
  .object({ currentPassword: z.string().optional(), password, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'Passwords do not match.' });
type NewPassword = z.infer<typeof newPasswordShape>;

function NewPasswordForm({ askCurrent, onSubmit }: { askCurrent?: boolean; onSubmit: (v: NewPassword) => Promise<void> }) {
  const form = useForm<NewPassword>({ resolver: zodResolver(newPasswordShape) });
  const { errors, isSubmitting } = form.formState;
  return (
    <form
      noValidate
      className="space-y-3"
      onSubmit={form.handleSubmit(async (v) => {
        try {
          await onSubmit(v);
          form.reset();
        } catch (e) {
          toast.error((e as Error).message);
        }
      })}
    >
      {askCurrent && (
        <Field label="Current password">
          <Input type="password" autoComplete="current-password" {...form.register('currentPassword')} />
        </Field>
      )}
      <Field label="New password" error={errors.password?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('password')} />
      </Field>
      <Field label="Confirm new password" error={errors.confirm?.message}>
        <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
      </Field>
      <Button type="submit" className="w-full" busy={isSubmitting}>Save password</Button>
    </form>
  );
}

export function ResetPasswordPage() {
  const navigate = useNavigate();
  // The token is in the URL fragment so it never reaches server logs.
  const [token] = useState(() => new URLSearchParams(location.hash.slice(1)).get('token') ?? '');
  return (
    <Shell title="Choose a new password">
      <NewPasswordForm
        onSubmit={async (v) => {
          await api.post('/auth/reset-password', { token, password: v.password });
          toast.success('Password updated. Sign in with your new password.');
          navigate('/', { replace: true });
        }}
      />
    </Shell>
  );
}

export function ChangePasswordPage({ forced }: { forced?: boolean }) {
  const { changePassword, logout } = useAuth();
  const form = (
    <NewPasswordForm
      askCurrent
      onSubmit={async (v) => {
        await changePassword(v.currentPassword ?? '', v.password);
        toast.success('Password changed');
      }}
    />
  );
  if (!forced) return <div className="max-w-sm"><Card title="Change password">{form}</Card></div>;
  return (
    <Shell title="Set your own password">
      <p className="mb-3 text-sm text-muted">Your password is temporary. Replace it to continue.</p>
      {form}
      <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => void logout()}>Sign out</Button>
    </Shell>
  );
}
