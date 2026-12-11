import { useQuery } from '@tanstack/react-query';
import { Check, Inbox, Paperclip, Search, Undo2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { api, fileUrl } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { fmt } from '@/lib/format';
import { useAction, useDebounced } from '@/lib/hooks';
import type { Paged, RequestStatus } from '@/lib/types';
import { Avatar, Button, Card, Chip, cx, Empty, Field, Input, Modal, Skeleton, STATUS_TONE, Tabs, Textarea, useToast } from './ui';
import { tr, locale } from '@/lib/i18n';

type Base = {
  id: number; status: RequestStatus; user: { id: number; name: string; employee_code: string; position: string | null } | null;
  approver: { id: number; name: string } | null; decided_by: { id: number; name: string } | null; decided_at: string | null;
  response_note: string | null; created_at: string; reason: string; has_attachment?: boolean;
  // Leave only: whose decision a pending request waits for, and the head's approval when HR decides last.
  waiting_for?: 'substitute' | 'head' | 'hr' | null; head_approval?: { name: string | null; at: string | null; note: string | null } | null;
  substitute?: { name: string | null; status: string | null; note: string | null } | null;
};

/** Leave waiting for HR: only admins (HR) decide it. */
const hrOnly = (r: Base, isAdmin: boolean) => r.status === 'pending' && r.waiting_for === 'hr' && !isAdmin;

type Props<T extends Base> = {
  endpoint: string;
  queryKey: string;
  noun: string;
  summary: (r: T) => ReactNode;
  detail: (r: T) => [ReactNode, ReactNode][];
  extraTabs?: { value: string; label: string; render: () => ReactNode }[];
};

/** Approval inbox shared by leave, missed punches and overtime. */
export function RequestsBoard<T extends Base>({ endpoint, queryKey, noun, summary, detail, extraTabs = [] }: Props<T>) {
  const { can, me } = useAuth();
  const isAdmin = me?.type === 'tenant' && me.user.role === 'admin';
  const [tab, setTab] = useState<string>('approvals');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [deciding, setDeciding] = useState<{ r: T; approve: boolean } | null>(null);
  const [open, setOpen] = useState<T | null>(null);
  const term = useDebounced(search).toLowerCase();

  const scope = tab === 'approvals' ? 'approvals' : 'team';
  const list = useQuery({
    queryKey: [queryKey, scope, status, page],
    enabled: tab === 'approvals' || tab === 'all',
    queryFn: () => api<Paged<T>>(endpoint, { query: { scope, status: tab === 'all' ? status : '', page, per_page: 25 } }),
    placeholderData: (p) => p,
    // Supervisor and HR share this list: refresh so requests someone else decided drop off.
  });
  const pendingCount = useQuery({ queryKey: [queryKey, 'approvals', 'count'], queryFn: () => api<Paged<T>>(endpoint, { query: { scope: 'approvals', per_page: 1 } }).then((r) => r.meta.total) });
  const rows = (list.data?.data ?? []).filter((r) => !term || r.user?.name.toLowerCase().includes(term) || r.user?.employee_code.toLowerCase().includes(term));

  const cancel = useAction((r: T) => api(`${endpoint}/${r.id}/cancel`, { method: 'POST' }), { success: tr('Request revoked and balance restored.'), invalidate: [[queryKey], ['pending-counts']] });

  const custom = extraTabs.find((t) => t.value === tab);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3 px-4 pb-4 sm:px-6">
        <Tabs
          value={tab}
          onChange={(v) => (setTab(v), setPage(1))}
          items={[{ value: 'approvals', label: tr('Waiting for approval'), count: pendingCount.data }, { value: 'all', label: tr('All requests') }, ...extraTabs.map((t) => ({ value: t.value, label: t.label }))]}
        />
        {!custom && (
          <div className="ml-auto flex flex-wrap gap-2">
            {tab === 'all' && (
              <div className="flex gap-1 rounded-xl border border-line bg-subtle p-1">
                {['', 'pending', 'approved', 'rejected', 'cancelled'].map((s) => (
                  <button key={s} onClick={() => (setStatus(s), setPage(1))} className={cx('h-8 rounded-lg px-2.5 text-[13px] font-semibold capitalize', status === s ? 'bg-surface text-ink shadow-card ring-1 ring-line' : 'text-muted')}>
                    {s || tr('Any')}
                  </button>
                ))}
              </div>
            )}
            <Input icon={<Search className="size-4" />} placeholder={tr('Search people')} value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
          </div>
        )}
      </div>

      {custom ? (
        custom.render()
      ) : (
        <Card className="mx-4 overflow-hidden sm:mx-6">
          {list.isLoading && <div className="space-y-3 p-5">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}</div>}
          {!list.isLoading && rows.length === 0 && (
            <Empty icon={<Inbox className="size-5" />} title={tab === 'approvals' ? `No ${noun} requests waiting` : `No ${noun} requests`} body={tab === 'approvals' ? tr('New requests from your team will appear here.') : tr('Try a different filter.')} />
          )}
          <ul className="divide-y divide-line">
            {rows.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-4 px-5 py-4 hover:bg-subtle/50">
                <button onClick={() => setOpen(r)} className="flex min-w-[240px] flex-1 items-center gap-3 text-left">
                  <Avatar name={r.user?.name ?? '?'} size={42} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] font-semibold text-ink">{r.user?.name}</span>
                      <span className="text-xs text-muted">{r.user?.employee_code}</span>
                    </div>
                    <div className="mt-0.5 text-sm text-ink-2">{summary(r)}</div>
                    <div className="mt-0.5 line-clamp-1 text-[13px] text-muted">“{r.reason}” · {fmt.ago(r.created_at)}</div>
                    {r.status === 'pending' && r.waiting_for === 'hr' && (
                      <div className="mt-0.5 text-[13px] font-medium text-amber-700">
                        {r.head_approval?.name ? tr('Approved by {name} · waiting for HR', { name: r.head_approval.name }) : tr('Waiting for HR approval')}
                      </div>
                    )}
                  </div>
                </button>
                <div className="flex items-center gap-2">
                  {r.has_attachment && <Paperclip className="size-4 text-muted" aria-label={tr('Has attachment')} />}
                  {hrOnly(r, isAdmin) ? (
                    <Chip tone="amber">{tr('Waiting for HR')}</Chip>
                  ) : r.status === 'pending' ? (
                    <>
                      <Button size="sm" icon={<X className="size-4" />} onClick={() => setDeciding({ r, approve: false })}>{tr('Reject')}</Button>
                      <Button size="sm" variant="primary" icon={<Check className="size-4" />} onClick={() => setDeciding({ r, approve: true })}>{tr('Approve')}</Button>
                    </>
                  ) : (
                    <>
                      <Chip tone={STATUS_TONE[r.status]} className="capitalize">{r.status}</Chip>
                      {r.status === 'approved' && can('leave.manage') && endpoint === '/leave/requests' && (
                        <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => confirm(tr('Revoke this approved leave and return the days to the balance?')) && cancel.mutate(r)}>{tr('Revoke')}</Button>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {list.data && list.data.meta.last_page > 1 && (
            <div className="flex items-center justify-between border-t border-line px-5 py-3 text-sm text-muted">
              <span>{tr('Page {page} of {pages} · {n} requests', { page: list.data.meta.current_page, pages: list.data.meta.last_page, n: list.data.meta.total })}</span>
              <div className="flex gap-2">
                <Button size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{tr('Previous')}</Button>
                <Button size="sm" disabled={page >= list.data.meta.last_page} onClick={() => setPage((p) => p + 1)}>{tr('Next')}</Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <DecideModal endpoint={endpoint} queryKey={queryKey} target={deciding} onClose={() => setDeciding(null)} summary={summary} />
      <DetailModal endpoint={endpoint} r={open} isAdmin={isAdmin} onClose={() => setOpen(null)} detail={detail} summary={summary} onDecide={(approve) => open && (setDeciding({ r: open, approve }), setOpen(null))} />
    </>
  );
}

function DecideModal<T extends Base>({ endpoint, queryKey, target, onClose, summary }: { endpoint: string; queryKey: string; target: { r: T; approve: boolean } | null; onClose: () => void; summary: (r: T) => ReactNode }) {
  const [note, setNote] = useState('');
  const decide = useAction(
    () => api(`${endpoint}/${target!.r.id}/${target!.approve ? 'approve' : 'reject'}`, { method: 'POST', body: { note: note || null } }),
    { success: target?.approve ? tr('Approved — the employee has been notified.') : tr('Rejected — the employee has been notified.'), invalidate: [[queryKey], ['pending-counts'], ['grid'], ['dashboard']], onSuccess: () => (setNote(''), onClose()), onConflict: () => (setNote(''), onClose()) },
  );
  if (!target) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title={target.approve ? tr('Approve request') : tr('Reject request')}
      description={<>{target.r.user?.name} · {summary(target.r)}</>}
      footer={
        <>
          <Button onClick={onClose}>{tr('Cancel')}</Button>
          <Button variant={target.approve ? 'primary' : 'danger'} loading={decide.isPending} onClick={() => decide.mutate(undefined)}>
            {target.approve ? tr('Yes, approve') : tr('Reject request')}
          </Button>
        </>
      }
    >
      <div className="mb-4 rounded-xl border border-line bg-subtle px-4 py-3 text-sm text-ink-2">“{target.r.reason}”</div>
      <Field label={target.approve ? tr('Message to employee (optional)') : tr('Reason for rejecting')} hint={tr('Sent to their phone with the decision.')}>
        <Textarea value={note} onChange={(e) => setNote(e.target.value)} placeholder={target.approve ? tr('Enjoy your time off!') : 'e.g. Please pick another date — we are short-staffed.'} />
      </Field>
    </Modal>
  );
}

function DetailModal<T extends Base>({ endpoint, r, isAdmin, onClose, detail, summary, onDecide }: { endpoint: string; r: T | null; isAdmin: boolean; onClose: () => void; detail: (r: T) => [ReactNode, ReactNode][]; summary: (r: T) => ReactNode; onDecide: (approve: boolean) => void }) {
  const toast = useToast();
  if (!r) return null;
  const openAttachment = async () => {
    try {
      window.open(await fileUrl(`${endpoint}/${r.id}/attachment`), '_blank');
    } catch {
      toast('error', tr('Could not open the attachment.'));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={summary(r)}
      footer={
        r.status === 'pending' && !hrOnly(r, isAdmin) ? (
          <>
            <Button onClick={() => onDecide(false)} icon={<X className="size-4" />}>{tr('Reject')}</Button>
            <Button variant="primary" onClick={() => onDecide(true)} icon={<Check className="size-4" />}>{tr('Approve')}</Button>
          </>
        ) : undefined
      }
    >
      <div className="mb-5 flex items-center gap-3">
        <Avatar name={r.user?.name ?? '?'} size={46} />
        <div className="flex-1">
          <div className="font-semibold text-ink">{r.user?.name}</div>
          <div className="text-[13px] text-muted">{r.user?.employee_code} · {r.user?.position}</div>
        </div>
        <Chip tone={STATUS_TONE[r.status]} className="capitalize">{r.status}</Chip>
      </div>
      <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-3 text-sm">
        {[...detail(r), [tr('Reason'), r.reason], [tr('Submitted'), new Date(r.created_at).toLocaleString(locale())], [tr('Approver'), r.waiting_for === 'hr' && !r.head_approval ? tr('HR') : r.approver?.name ?? tr('Company admin')],
          ...(r.substitute ? [[tr('Substitute'), `${r.substitute.name ?? ''} · ${r.substitute.status === 'accepted' ? tr('accepted') : r.substitute.status === 'declined' ? tr('declined') : tr('not answered yet')}${r.substitute.note ? ` · “${r.substitute.note}”` : ''}`] as [ReactNode, ReactNode]] : []),
          ...(r.head_approval ? [[tr('Head approval'), `${r.head_approval.name ?? ''}${r.head_approval.at ? ` · ${new Date(r.head_approval.at).toLocaleString(locale())}` : ''}${r.head_approval.note ? ` · “${r.head_approval.note}”` : ''}`] as [ReactNode, ReactNode]] : []),
          ...(r.decided_by ? [[tr('Decided by'), `${r.decided_by.name}${r.decided_at ? ` · ${new Date(r.decided_at).toLocaleString(locale())}` : ''}`] as [ReactNode, ReactNode]] : []),
          ...(r.response_note ? [[tr('Response'), r.response_note] as [ReactNode, ReactNode]] : [])].map(([k, v], i) => (
          <div key={i} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      {r.has_attachment && (
        <Button className="mt-5" icon={<Paperclip className="size-4" />} onClick={openAttachment}>{tr('View attachment')}</Button>
      )}
    </Modal>
  );
}
