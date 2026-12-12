/** Django counts Unicode code points; keep previously accepted passwords usable. */
export const PASSWORD_MAX_LENGTH = 1024;
export function passwordTooLong(value: string) {
  return [...value].length > PASSWORD_MAX_LENGTH;
}
export const passwordLengthMessage = `Пароль должен содержать не больше ${PASSWORD_MAX_LENGTH} символов`;
