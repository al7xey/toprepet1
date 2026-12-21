/** Django counts Unicode code points; keep previously accepted passwords usable. */
export const PASSWORD_MAX_LENGTH = 1024;
export function passwordTooLong(value: string) {
  return [...value].length > PASSWORD_MAX_LENGTH;
}
export const passwordLengthMessage = `Пароль должен содержать не больше ${PASSWORD_MAX_LENGTH} символов`;

/** This is only the subset we can reject locally. Django's common-password list stays on the server. */
export function newPasswordError(value: string) {
  if (!value) return 'Введите пароль';
  if (passwordTooLong(value)) return passwordLengthMessage;
  if (/^\p{Decimal_Number}+$/u.test(value)) return 'Пароль не может состоять только из цифр.';
  return undefined;
}

export const newPasswordHint = 'Не используйте только цифры или распространённый пароль.';
