import { expect, test, vi } from 'vitest';
import { SIGNUP_TERMS_VERSION } from '../lib/signup-terms';

test('демо не сохраняет пароль после регистрации, смены, сброса и загрузки старого профиля', async () => {
  const values = new Map<string, string>();
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  const email = 'demo-test@example.invalid';
  const password = 'Synthetic-password-42!';
  const reload = async () => {
    vi.resetModules();
    return (await import('./mock')).createMockApi();
  };
  try {
    let api = await reload();
    const user = await api.signup({
      email,
      password,
      role: 'student',
      name: 'Проба',
      termsVersion: SIGNUP_TERMS_VERSION,
    });
    expect(user).not.toHaveProperty('password');
    const [key] = values.keys();
    const saved = () => values.get(key)!;
    expect(saved().includes(password)).toBe(false);
    await api.logout();
    api = await reload();
    await expect(api.login(email, password + 'X')).rejects.toThrow(/Неверная/);
    await api.login(email, password);
    await api.changePassword({ current: password, password: password + '2' });
    expect(saved().includes(password)).toBe(false);
    await api.logout();
    await expect(api.login(email, password)).rejects.toThrow(/Неверная/);
    await api.login(email, password + '2');
    await api.logout();
    await api.requestPasswordReset(email);
    await api.confirmPasswordReset('token', password + '3');
    expect(saved().includes(password)).toBe(false);
    await api.login(email, password + '3');
    await api.logout();
    const legacy = JSON.parse(saved());
    legacy.users.find((u: { email: string }) => u.email === email).password =
      password + '4';
    legacy.users.push({
      ...legacy.users[0],
      id: 'u-9999',
      email: 'legacy@example.invalid',
      password: 'demo',
    });
    values.set(key, JSON.stringify(legacy));
    api = await reload();
    await api.me();
    expect(JSON.parse(saved()).users.at(-1).password).not.toBe('demo');
    expect(saved().includes(password)).toBe(false);
    await api.login(email, password + '4');
    await api.logout();
    await api.login('olga@mail.ru', 'demo');
  } finally {
    vi.unstubAllGlobals();
  }
}, 15000);
