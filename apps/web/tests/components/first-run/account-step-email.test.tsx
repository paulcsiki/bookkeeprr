/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AccountStep, type AccountDraft } from '@/app/first-run/steps/AccountStep';

afterEach(cleanup);

function Harness({ onSubmit = () => undefined }: { onSubmit?: () => void }): React.JSX.Element {
  const [draft, setDraft] = useState<AccountDraft>({ email: '', password: '', confirm: '' });
  return (
    <AccountStep created={null} draft={draft} onDraft={setDraft} error={null} onSubmit={onSubmit} />
  );
}

describe('AccountStep email error', () => {
  it('waits for blur before saying the email is invalid', () => {
    render(<Harness />);
    const input = document.querySelector('#admin-email') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'owner' } });
    expect(screen.queryByText('Enter a valid email address.')).toBeNull();
    fireEvent.blur(input);
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
  });

  it('shows it on submit too', () => {
    render(<Harness />);
    const input = document.querySelector('#admin-email') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'owner' } });
    fireEvent.submit(input.closest('form')!);
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy();
  });
});
