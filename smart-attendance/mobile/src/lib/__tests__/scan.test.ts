import { parseInvite } from '../scan';

describe('parseInvite', () => {
  it('reads the one-time sign-in code from HR', () => {
    expect(parseInvite('khatt-invite:demo:KH-0241:0123456789abcdef0123456789abcdef')).toEqual({ company: 'demo', employeeCode: 'KH-0241', token: '0123456789abcdef0123456789abcdef' });
  });

  it('keeps older codes working: they fill in the company and ID only', () => {
    expect(parseInvite('khatt-invite:demo:KH-0241')).toEqual({ company: 'demo', employeeCode: 'KH-0241', token: null });
  });

  it('reads the same code from its web link, opened with the phone camera', () => {
    const code = 'khatt-invite:demo:KH-0241:0123456789abcdef0123456789abcdef';
    expect(parseInvite(`https://atten.example.com/app/?invite=${encodeURIComponent(code)}`)).toEqual({ company: 'demo', employeeCode: 'KH-0241', token: '0123456789abcdef0123456789abcdef' });
    expect(parseInvite('https://atten.example.com/app/?invite=%E0%A4%A')).toBeNull();
  });

  it('refuses other QR codes', () => {
    expect(parseInvite('https://example.com')).toBeNull();
  });
});
