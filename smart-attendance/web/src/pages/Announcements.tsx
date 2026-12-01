import { useQuery } from '@tanstack/react-query';
import { BellRing, Megaphone, Send, Smartphone } from 'lucide-react';
import { useState } from 'react';
import { Button, Card, Checkbox, Field, Input, PageHeader, Textarea } from '@/components/ui';
import { api } from '@/lib/api';
import { useTenantUser } from '@/lib/auth';
import { fmt } from '@/lib/format';
import { useAction, useDepartments } from '@/lib/hooks';
import type { Notice } from '@/lib/types';
import { tr } from '@/lib/i18n';

export function AnnouncementsPage() {
  const me = useTenantUser();
  const departments = useDepartments();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [targets, setTargets] = useState<number[]>([]);
  const sent = useQuery({ queryKey: ['notifications'], queryFn: () => api<{ data: Notice[]; unread: number }>('/notifications') });
  const send = useAction(() => api<{ sent_to: number }>('/notifications/broadcast', { method: 'POST', body: { title, body, department_ids: targets.length ? targets : null } }), {
    success: (r) => tr('Sent to {n} people.', { n: r.sent_to }), invalidate: [['notifications']], onSuccess: () => (setTitle(''), setBody('')),
  });
  const history = (sent.data?.data ?? []).filter((n) => n.kind === 'announcement');

  return (
    <div className="pb-10">
      <PageHeader title={tr('Announcements')} subtitle={tr("Send a push notification to everyone's phone — office closures, holidays, reminders.")} />
      <div className="grid gap-4 px-4 sm:px-6 xl:grid-cols-[1fr_380px]">
        <Card className="p-5">
          <div className="space-y-4">
            <Field label={tr('Title')}><Input value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} placeholder={tr('Office closed on Friday')} /></Field>
            <Field label={tr('Message')} hint={`${body.length}/500`}><Textarea value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} placeholder={tr('Happy Water Festival! The office reopens on Monday.')} className="min-h-[120px]" /></Field>
            <div>
              <div className="mb-2 text-[13px] font-semibold text-ink-2">{tr('Send to')}</div>
              <div className="flex flex-wrap gap-x-5 gap-y-2.5">
                <Checkbox label={tr('Everyone')} checked={targets.length === 0} onChange={() => setTargets([])} />
                {departments.data?.map((d) => <Checkbox key={d.id} label={d.name} checked={targets.includes(d.id)} onChange={(on) => setTargets((t) => (on ? [...t, d.id] : t.filter((x) => x !== d.id)))} />)}
              </div>
            </div>
            <div className="flex justify-end"><Button variant="primary" icon={<Send className="size-4" />} loading={send.isPending} disabled={!title.trim() || !body.trim()} onClick={() => send.mutate(undefined)}>{tr('Send now')}</Button></div>
          </div>
        </Card>
        <div className="space-y-4">
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-[13px] font-semibold text-ink-2"><Smartphone className="size-4" /> {tr('Preview')}</div>
            <div className="rounded-[22px] bg-gradient-to-b from-slate-800 to-slate-900 p-4">
              <div className="rounded-2xl bg-white/90 p-3 backdrop-blur dark:bg-white/85">
                <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500"><span className="grid size-5 place-items-center rounded-md bg-brand-500 text-white"><BellRing className="size-3" /></span> {tr('KHCOLO ATTEN · now')}</div>
                <div className="mt-1.5 text-sm font-semibold text-slate-900">{title || tr('Office closed on Friday')}</div>
                <div className="text-[13px] text-slate-600">{body || tr('Your message appears here.')}</div>
              </div>
            </div>
            <p className="mt-3 text-xs text-muted">{tr("Also saved in each person's in-app notifications. From {name}.", { name: me.user.name })}</p>
          </Card>
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-[15px] font-semibold text-ink"><Megaphone className="size-4" /> {tr('Recent')}</div>
            {history.length === 0 && <div className="text-sm text-muted">{tr('Nothing sent yet.')}</div>}
            <ul className="space-y-3">
              {history.slice(0, 6).map((n) => <li key={n.id}><div className="text-sm font-semibold text-ink">{n.data.title}</div><div className="text-xs text-muted">{fmt.ago(n.created_at)} · {n.data.body}</div></li>)}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}
