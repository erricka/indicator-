import type { IconName, Tone } from '@/components/ui/kit';
import type { Notice } from '@/lib/api/types';
import { tr } from '@/lib/i18n';

/** Icon and colour for a notification kind. */
export function look(kind: string): { icon: IconName; tone: Tone } {
  if (kind.endsWith('approved')) return { icon: 'checkmark-circle-outline', tone: 'green' };
  if (kind.endsWith('rejected')) return { icon: 'close-circle-outline', tone: 'red' };
  if (kind.endsWith('submitted')) return { icon: 'document-text-outline', tone: 'amber' };
  if (kind.startsWith('attendance.late')) return { icon: 'time-outline', tone: 'orange' };
  if (kind === 'announcement') return { icon: 'megaphone-outline', tone: 'purple' };
  if (kind.startsWith('reminder')) return { icon: 'alarm-outline', tone: 'orange' };
  if (kind.startsWith('holidays')) return { icon: 'calendar-outline', tone: 'blue' };
  if (kind.startsWith('password')) return { icon: 'key-outline', tone: 'amber' };
  return { icon: 'notifications-outline', tone: 'blue' };
}

const REQUEST_SCREEN: Record<string, string> = { leave: '/leave', overtime: '/overtime', correction: '/missed' };

/** The screen a notification is about, with its button label; null when there is none. */
export function targetOf(data: Notice['data'] | Record<string, unknown>): { to: string; label: string } | null {
  const screen = typeof data.screen === 'string' ? data.screen : '';
  const requestType = typeof data.request_type === 'string' ? data.request_type : '';
  switch (screen) {
    case 'approvals':
      return { to: '/team', label: tr('Open requests to approve') };
    case 'requests':
    case 'leave':
    case 'overtime': {
      const to = REQUEST_SCREEN[requestType] ?? REQUEST_SCREEN[screen];
      return to ? { to, label: tr('See my requests') } : null;
    }
    case 'cover':
      return { to: '/leave', label: tr('Answer the cover request') };
    case 'team':
      return { to: '/team', label: tr('Open my team') };
    case 'home':
    case 'attendance':
      return { to: '/', label: tr('Go to check-in') };
    case 'holidays':
      return { to: '/holidays', label: tr('See public holidays') };
    case 'employees':
      return data.employee_id ? { to: `/hr/employees/${String(data.employee_id)}`, label: tr('Open their profile') } : { to: '/hr/employees', label: tr('Open staff') };
    default:
      return null;
  }
}
