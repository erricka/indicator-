import { parseInvite } from '../scan';

describe('parseInvite', () => {
  it('reads the one-time sign-in code from HR', () => {
    expect(parseInvite('khatt-invite:demo:KH-0241:0123456789abcdef0123456789abcdef')).toEqual({ company: 'demo', employeeCode: 'KH-0241', token: '0123456789abcdef0123456789abcdef' });
  });

  it('keeps older codes working: they fill in the company and ID only', () => {
    expect(parseInvite('khatt-invite:demo:KH-0241')).toEqual({ company: 'demo', employeeCode: 'KH-0241', token: null });
  });

  it('refuses other QR codes', () => {
    expect(parseInvite('https://example.com')).toBeNull();
  });
});
