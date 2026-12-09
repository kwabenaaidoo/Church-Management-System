import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { api } from '../services/api';
import { useAction, useSettings } from '../hooks';
import { Button, Card, Field, Input, PageHeader } from '../components/ui';
import { resizeImage } from '../lib/utils';

export default function SettingsPage() {
  const { churchName, logoUrl } = useSettings();
  const [name, setName] = useState(churchName);
  // undefined = keep, null = remove, string = replace
  const [logo, setLogo] = useState<string | null | undefined>();
  useEffect(() => setName(churchName), [churchName]);
  const save = useAction(() => api.put('/settings', { churchName: name, logo }), { success: 'Settings saved', onDone: () => setLogo(undefined) });
  const preview = logo === undefined ? logoUrl : logo;

  return (
    <div className="max-w-lg">
      <PageHeader title="Settings" subtitle="Shown in the app and on member cards." />
      <Card>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Field label="Church name" required><Input value={name} onChange={(e) => setName(e.target.value)} required maxLength={150} /></Field>
          <Field label="Church logo">
            <input type="file" accept="image/*" className="text-sm" onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) await resizeImage(file, 320, 'image/png').then(setLogo).catch(() => toast.error('That image could not be read.'));
            }} />
          </Field>
          {preview && (
            <div className="flex items-center gap-3">
              <img src={preview} alt="Church logo preview" className="size-24 rounded-lg border border-line bg-white object-contain p-1" />
              <Button variant="ghost" size="sm" onClick={() => setLogo(null)}>Remove logo</Button>
            </div>
          )}
          <Button type="submit" busy={save.isPending}>Save settings</Button>
        </form>
      </Card>
    </div>
  );
}
