import { describe, expect, it } from 'vitest';
import { publicAvatarCors } from './avatar-cors';

const api = 'http://127.0.0.1:8417';
const frontend = 'http://127.0.0.1:4417';
const photo = api + '/media/photos/local-fixture.png';

describe('API-owned avatar CORS', () => {
  it('uses anonymous CORS for a different configured API origin and public photo path', () => {
    expect(publicAvatarCors(photo, api, frontend)).toBe('anonymous');
  });
  it('does not alter an already same-origin image', () => {
    expect(publicAvatarCors(photo, api, api)).toBeUndefined();
  });
  it('does not change demo, relative, private, or external images', () => {
    for (const candidate of ['/media/photos/local-fixture.png', 'data:image/png;base64,abc', 'blob:http://127.0.0.1:4417/fixture',
      api + '/media/documents/private.png', api + '/private/media/photos/photo.png', api + '/media/photos/sub/path.png',
      api + '/media/photos/../documents/private.png', 'https://other.invalid/media/photos/avatar.png']) {
      expect(publicAvatarCors(candidate, api, frontend)).toBeUndefined();
    }
    expect(publicAvatarCors(photo, undefined, frontend)).toBeUndefined();
  });
});
