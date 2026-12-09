import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm, type Path } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { api, ApiError } from '../services/api';
import { useDepartments, usePhoto } from '../hooks';
import { Button, Card, ErrorState, Field, Input, PageHeader, Select, Spinner, Textarea } from '../components/ui';
import { label, resizeImage, today } from '../lib/utils';
import type { Member } from '../types';

const text = z.string().trim();
const phone = text.refine((v) => !v || /^\+?[0-9 ()-]{7,20}$/.test(v), 'Enter a valid phone number.');
const past = text.refine((v) => !v || v <= today(), 'Date cannot be in the future.');
const schema = z
  .object({
    firstName: text.min(1, 'First name is required.').max(80), middleName: text.max(80), lastName: text.min(1, 'Last name is required.').max(80),
    gender: z.string().min(1, 'Select a gender.'), dateOfBirth: past, phone, alternativePhone: phone,
    email: text.refine((v) => !v || z.string().email().safeParse(v).success, 'Enter a valid email.'),
    address: text.max(500), digitalAddress: text.max(30), maritalStatus: z.string(), membershipStatus: z.string(),
    membershipCategory: z.string(), dateJoined: past, baptismStatus: z.string(), dateBaptized: past, branch: text.max(120),
    isWorker: z.boolean(), occupation: text.max(120), departmentId: z.string(), emergencyContactName: text.max(160),
    emergencyContactPhone: phone, emergencyContactRelationship: text.max(60), notes: text.max(5000),
  })
  .refine((v) => !v.dateBaptized || v.baptismStatus === 'BAPTIZED', { path: ['dateBaptized'], message: 'Set baptism status to Baptized first.' });
type Values = z.infer<typeof schema>;

const blank: Values = {
  firstName: '', middleName: '', lastName: '', gender: '', dateOfBirth: '', phone: '', alternativePhone: '', email: '', address: '',
  digitalAddress: '', maritalStatus: '', membershipStatus: 'ACTIVE', membershipCategory: 'ADULT', dateJoined: '', baptismStatus: 'UNKNOWN',
  dateBaptized: '', branch: '', isWorker: false, occupation: '', departmentId: '', emergencyContactName: '', emergencyContactPhone: '',
  emergencyContactRelationship: '', notes: '',
};

const toValues = (m: Member): Values => {
  const out = { ...blank } as Record<string, unknown>;
  for (const key of Object.keys(blank)) out[key] = (m as unknown as Record<string, unknown>)[key] ?? (blank as Record<string, unknown>)[key];
  out.departmentId = m.departmentId ? String(m.departmentId) : '';
  return out as Values;
};

function MemberForm({ member }: { member?: Member }) {
  const navigate = useNavigate();
  const client = useQueryClient();
  const departments = useDepartments();
  const current = usePhoto(member?.id ?? 0, member?.photoVersion);
  const [photo, setPhoto] = useState<string>();
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: member ? toValues(member) : blank });
  const { errors, isSubmitting } = form.formState;

  const submit = form.handleSubmit(async (values) => {
    const body = { ...values, departmentId: values.departmentId ? Number(values.departmentId) : null };
    try {
      const saved = member ? await api.put<Member>(`/members/${member.id}`, body) : await api.post<Member>('/members', body);
      // The member is saved at this point; a photo failure must not cause a second registration.
      if (photo) await api.put(`/members/${saved.id}/photo`, { dataUrl: photo }).catch((e: Error) => toast.error(`Photo not saved: ${e.message}`));
      toast.success(member ? 'Member updated' : `Member created: ${saved.memberId}`);
      await client.invalidateQueries();
      navigate(`/members/${saved.id}`);
    } catch (e) {
      const error = e as ApiError;
      error.errors?.forEach((f) => form.setError(f.field as Path<Values>, { message: f.message }));
      toast.error(error.message);
    }
  }, () => toast.error('Check the highlighted fields.'));

  const input = (name: Path<Values>, title: string, type = 'text', required = false, className?: string) => (
    <Field label={title} required={required} error={errors[name]?.message} className={className}>
      <Input type={type} aria-invalid={!!errors[name]} max={type === 'date' ? today() : undefined} {...form.register(name)} />
    </Field>
  );
  const select = (name: Path<Values>, title: string, options: string[], required = false, placeholder?: string) => (
    <Field label={title} required={required} error={errors[name]?.message}>
      <Select aria-invalid={!!errors[name]} {...form.register(name)}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map((o) => <option key={o} value={o}>{label(o)}</option>)}
      </Select>
    </Field>
  );
  const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3';
  const preview = photo ?? current.data;

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      <PageHeader title={member ? `Edit ${member.memberId}` : 'Register member'} subtitle={<>Fields marked <span className="text-bad">*</span> are required. Everything else is optional.{!member && ' The Member ID is assigned automatically.'}</>} />
      <Card title="Personal information">
        <div className="mb-4 flex items-center gap-4">
          {preview ? <img src={preview} alt="Profile preview" className="size-20 rounded-xl object-cover" /> : <div className="size-20 rounded-xl bg-raised" />}
          <Field label="Profile photo">
            <input type="file" accept="image/*" className="text-sm" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) setPhoto(await resizeImage(file, 480, 'image/jpeg').catch(() => { toast.error('That image could not be read.'); return undefined; }));
            }} />
          </Field>
        </div>
        <div className={grid}>
          {input('firstName', 'First name', 'text', true)}
          {input('middleName', 'Middle name')}
          {input('lastName', 'Last name', 'text', true)}
          {select('gender', 'Gender', ['MALE', 'FEMALE'], true, 'Select…')}
          {input('dateOfBirth', 'Date of birth', 'date')}
          {select('maritalStatus', 'Marital status', ['SINGLE', 'MARRIED', 'DIVORCED', 'WIDOWED', 'SEPARATED'], false, 'Not recorded')}
          {input('phone', 'Phone number', 'tel')}
          {input('alternativePhone', 'Alternative phone', 'tel')}
          {input('email', 'Email', 'email')}
          {input('address', 'Residential address', 'text', false, 'sm:col-span-2')}
          {input('digitalAddress', 'Digital address (GhanaPost GPS)')}
        </div>
      </Card>
      <Card title="Church information">
        <div className={grid}>
          {select('membershipStatus', 'Membership status', ['ACTIVE', 'INACTIVE', 'TRANSFERRED', 'DECEASED'], true)}
          {select('membershipCategory', 'Membership category', ['ADULT', 'YOUTH', 'CHILD', 'NEW_CONVERT', 'ASSOCIATE'], true)}
          <Field label="Department" error={errors.departmentId?.message}>
            {/* Re-keyed so the saved value is applied once options arrive. */}
            <Select key={departments.data ? 'ready' : 'loading'} {...form.register('departmentId')}>
              <option value="">None</option>
              {departments.data?.filter((d) => d.status === 'ACTIVE' || d.id === member?.departmentId).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </Field>
          {input('dateJoined', 'Date joined', 'date')}
          {select('baptismStatus', 'Baptism status', ['UNKNOWN', 'BAPTIZED', 'NOT_BAPTIZED'])}
          {input('dateBaptized', 'Date baptized', 'date')}
          {input('branch', 'Branch / local assembly')}
          {input('occupation', 'Occupation')}
          <label className="flex items-center gap-2 self-end pb-2 text-sm font-medium">
            <input type="checkbox" className="size-4" {...form.register('isWorker')} /> Church worker
          </label>
        </div>
      </Card>
      <Card title="Emergency contact and notes">
        <div className={grid}>
          {input('emergencyContactName', 'Contact name')}
          {input('emergencyContactPhone', 'Contact phone', 'tel')}
          {input('emergencyContactRelationship', 'Relationship')}
          <Field label="Notes" error={errors.notes?.message} className="sm:col-span-2 lg:col-span-3"><Textarea {...form.register('notes')} /></Field>
        </div>
      </Card>
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={() => navigate(-1)}>Cancel</Button>
        <Button type="submit" busy={isSubmitting}>{member ? 'Save changes' : 'Register member'}</Button>
      </div>
    </form>
  );
}

export default function MemberFormPage() {
  const { id } = useParams();
  const member = useQuery({ queryKey: ['member', id], queryFn: () => api.get<Member>(`/members/${id}`), enabled: !!id });
  if (!id) return <MemberForm />;
  if (member.isError) return <ErrorState error={member.error} />;
  return member.data ? <MemberForm member={member.data} /> : <Spinner />;
}
