import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { Card, FormError } from '../../ui';
import './auth.css';

/** Рамка форм входа и регистрации: карточка по центру. */
export function AuthCard({ children }: { children: ReactNode }) {
  return <Card className="trk-auth-card" pad="lg">{children}</Card>;
}

export const emailValid = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());

/** После рендера ошибок фокусируем поле, а прокручиваем всю группу с подписью и ошибкой. */
export function focusFirstAuthError(form: HTMLFormElement, errors: Record<string, string | undefined>) {
  const name = Object.keys(errors).find((key) => errors[key]);
  if (!name) return;
  const input = form.elements.namedItem(name);
  if (!(input instanceof HTMLInputElement)) return;
  input.focus({ preventScroll: true });
  const group = input.closest('.trk-field, .p-auth-agreement') ?? input;
  group.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
}

/** Возвращает клавиатурный фокус после ответа сервера, но не мешает редактировать другое поле. */
export function AuthSubmissionError({ error, submittedFrom }: { error: string | null; submittedFrom: RefObject<Element | null> }) {
  const feedback = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!error) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== document.documentElement && active !== submittedFrom.current) return;
    const target = feedback.current;
    if (!target) return;
    const reveal = () => target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
    target.focus({ preventScroll: true });
    reveal();
    // WebKit can restore the old scroll position after a focused submit button becomes disabled.
    const frame = requestAnimationFrame(() => {
      if (document.activeElement !== target) return;
      const rect = target.getBoundingClientRect();
      if (rect.top < 0 || rect.bottom > innerHeight) reveal();
    });
    return () => cancelAnimationFrame(frame);
  }, [error, submittedFrom]);
  return error ? <div ref={feedback} className="p-auth-submission-error" tabIndex={-1}><FormError error={error} /></div> : null;
}
