import { contentType } from '@/lib/api/upload';

describe('upload content type', () => {
  test('uses the picker’s type, fixing the non-standard image/jpg', () => {
    expect(contentType({ uri: 'file:///a', name: 'a.png', type: 'image/png' })).toBe('image/png');
    expect(contentType({ uri: 'file:///a', name: 'a.jpg', type: 'image/jpg' })).toBe('image/jpeg');
  });
  test('falls back to the file name, then JPEG (camera pictures)', () => {
    expect(contentType({ uri: 'file:///a', name: 'scan.pdf', type: '' })).toBe('application/pdf');
    expect(contentType({ uri: 'file:///a', name: 'IMG_1.HEIC', type: 'image' })).toBe('image/heic');
    expect(contentType({ uri: 'file:///a', name: 'photo', type: '' })).toBe('image/jpeg');
  });
});
