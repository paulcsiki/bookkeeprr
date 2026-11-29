/** @vitest-environment jsdom */
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import {
  Conn,
  NumIn,
  SaveBar,
  Secret,
  Seg,
  TestButton,
  Toggle,
  Chips,
  useConnCheck,
  useDraft,
} from '@/components/settings/ui';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

afterEach(cleanup);

function SecretHarness({ stored }: { stored: boolean }): React.JSX.Element {
  const [v, setV] = useState('');
  const [removed, setRemoved] = useState(false);
  return (
    <>
      <Secret
        stored={stored}
        value={v}
        onChange={setV}
        label="API key"
        removed={removed}
        onRemove={setRemoved}
      />
      <span data-testid="draft">{v}</span>
      <button type="button" onClick={() => setV('')}>
        saved
      </button>
    </>
  );
}

describe('Secret', () => {
  it('never shows a stored secret; Replace opens an input, Cancel drops the draft', () => {
    render(<SecretHarness stored />);
    expect(screen.getByText('Saved on the server')).toBeTruthy();
    expect(screen.queryByLabelText('API key')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    const input = screen.getByLabelText('API key') as HTMLInputElement;
    expect(input.type).toBe('password');
    expect(input.value).toBe('');
    fireEvent.change(input, { target: { value: 'new-key' } });
    expect(screen.getByTestId('draft').textContent).toBe('new-key');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByTestId('draft').textContent).toBe('');
    expect(screen.getByText('Saved on the server')).toBeTruthy();
  });

  it('folds back to Saved on the server after a save clears the draft', () => {
    render(<SecretHarness stored />);
    fireEvent.click(screen.getByRole('button', { name: 'Replace API key' }));
    fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'saved' }));
    expect(screen.getByText('Saved on the server')).toBeTruthy();
  });

  it('shows an input straight away when nothing is stored', () => {
    render(<SecretHarness stored={false} />);
    expect(screen.getByLabelText('API key')).toBeTruthy();
    expect(screen.queryByText('Saved on the server')).toBeNull();
  });

  it('Remove stored value marks it for removal, Undo restores', () => {
    render(<SecretHarness stored />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove stored value' }));
    expect(screen.getByText('Removed when you save')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Undo/ }));
    expect(screen.getByText('Saved on the server')).toBeTruthy();
  });
});

describe('useDraft + SaveBar', () => {
  it('the bar appears only while dirty; Discard resets; commit accepts', () => {
    const { result } = renderHook(() => useDraft({ a: 1 }));
    expect(result.current.dirty).toBe(false);
    act(() => result.current.patch({ a: 2 }));
    expect(result.current.dirty).toBe(true);
    act(() => result.current.reset());
    expect(result.current.v).toEqual({ a: 1 });
    act(() => result.current.patch({ a: 3 }));
    act(() => result.current.commit());
    expect(result.current.dirty).toBe(false);
    expect(result.current.base).toEqual({ a: 3 });
  });

  it('renders nothing when clean; Save and Discard call back; error blocks Save', () => {
    const onSave = vi.fn();
    const onDiscard = vi.fn();
    const { rerender } = render(<SaveBar dirty={false} onSave={onSave} onDiscard={onDiscard} />);
    expect(screen.queryByText('You have unsaved changes')).toBeNull();
    rerender(<SaveBar dirty onSave={onSave} onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onSave).toHaveBeenCalledOnce();
    expect(onDiscard).toHaveBeenCalledOnce();
    rerender(<SaveBar dirty error="Port is required" onSave={onSave} onDiscard={onDiscard} />);
    expect(screen.getByText('Port is required')).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('Conn', () => {
  it.each([
    ['ok', 'Connected'],
    ['err', 'Unreachable'],
    ['off', 'Off'],
    ['checking', 'Checking'],
  ] as const)('%s reads %s', (state, word) => {
    render(<Conn state={state} detail="v5.0.2" />);
    expect(screen.getByRole('status').textContent).toContain(word);
    expect(screen.getByRole('status').textContent).toContain('v5.0.2');
  });
});

describe('useConnCheck', () => {
  it('is Off when not configured and does not check', () => {
    const check = vi.fn(async () => 'v1');
    const { result } = renderHook(() => useConnCheck(false, check));
    expect(result.current.state).toBe('off');
    expect(check).not.toHaveBeenCalled();
  });

  it('checks on mount: Checking, then Connected with the detail', async () => {
    const { result } = renderHook(() => useConnCheck(true, async () => 'v5.0.2'));
    expect(result.current.state).toBe('checking');
    await act(async () => {});
    expect(result.current).toMatchObject({ state: 'ok', detail: 'v5.0.2' });
  });

  it('a failing check is Unreachable with the error', async () => {
    const { result } = renderHook(() =>
      useConnCheck(true, async () => {
        throw new Error('ECONNREFUSED');
      }),
    );
    await act(async () => {});
    expect(result.current).toMatchObject({ state: 'err', detail: 'ECONNREFUSED' });
  });

  it('without auto it is "Not checked" until a test runs', () => {
    const { result } = renderHook(() => useConnCheck(true, async () => 'x', { auto: false }));
    expect(result.current).toMatchObject({ state: 'off', word: 'Not checked' });
  });
});

describe('TestButton', () => {
  it('shows the success detail, or the error message on failure', async () => {
    const { rerender } = render(<TestButton onTest={async () => 'answered in 41 ms'} />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Test connection/ }));
    });
    expect(screen.getByText('answered in 41 ms')).toBeTruthy();
    rerender(
      <TestButton
        onTest={async () => {
          throw new Error('401 Invalid key');
        }}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Test connection/ }));
    });
    expect(screen.getByText('401 Invalid key')).toBeTruthy();
  });
});

describe('Toggle, Seg, NumIn, Chips', () => {
  it('Toggle is a switch', () => {
    const on = vi.fn();
    render(<Toggle on={false} onChange={on} label="Dry run" />);
    const sw = screen.getByRole('switch', { name: 'Dry run' });
    expect(sw.getAttribute('aria-checked')).toBe('false');
    fireEvent.click(sw);
    expect(on).toHaveBeenCalledWith(true);
  });

  it('Seg is a radiogroup', () => {
    const on = vi.fn();
    render(
      <Seg
        label="Mode"
        value="a"
        onChange={on}
        options={[
          { v: 'a', l: 'A' },
          { v: 'b', l: 'B' },
        ]}
      />,
    );
    expect(screen.getByRole('radio', { name: 'A' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('radio', { name: 'B' }));
    expect(on).toHaveBeenCalledWith('b');
  });

  it('NumIn steps within bounds', () => {
    const on = vi.fn();
    render(<NumIn label="Port" value={10} min={10} max={11} onChange={on} />);
    fireEvent.click(screen.getByRole('button', { name: 'Decrease Port' }));
    fireEvent.click(screen.getByRole('button', { name: 'Increase Port' }));
    expect(on.mock.calls).toEqual([[10], [11]]);
  });

  it('NumIn lets you type freely and clamps on blur', () => {
    const seen: number[] = [];
    function Harness(): React.JSX.Element {
      const [v, setV] = useState(300);
      return (
        <>
          <NumIn
            label="Poll every"
            value={v}
            min={60}
            max={86400}
            onChange={(n) => {
              seen.push(n);
              setV(n);
            }}
          />
          <output data-testid="v">{v}</output>
        </>
      );
    }
    render(<Harness />);
    const input = screen.getByRole('textbox', { name: 'Poll every' }) as HTMLInputElement;
    fireEvent.focus(input);
    // Clearing the field leaves it empty instead of snapping back.
    fireEvent.change(input, { target: { value: '' } });
    expect(input.value).toBe('');
    // A first digit below the minimum stays as typed, with an inline error.
    fireEvent.change(input, { target: { value: '1' } });
    expect(input.value).toBe('1');
    expect(screen.getByText('Must be at least 60')).toBeTruthy();
    fireEvent.change(input, { target: { value: '120' } });
    expect(input.value).toBe('120');
    expect(screen.queryByText(/Must be/)).toBeNull();
    expect(screen.getByTestId('v').textContent).toBe('120');
    // Out of range then blur: clamped and shown.
    fireEvent.change(input, { target: { value: '5' } });
    fireEvent.blur(input);
    expect(input.value).toBe('60');
    expect(screen.getByTestId('v').textContent).toBe('60');
    // Empty then blur: back to the current value.
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.blur(input);
    expect(input.value).toBe('60');
    expect(seen.every((n) => n >= 60 && n <= 86400)).toBe(true);
  });

  it('NumIn accepts a lone minus sign while typing a negative value', () => {
    const on = vi.fn();
    render(<NumIn label="Remake penalty" value={0} min={-1000} max={0} onChange={on} />);
    const input = screen.getByRole('textbox', { name: 'Remake penalty' }) as HTMLInputElement;
    fireEvent.focus(input);
    fireEvent.change(input, { target: { value: '-' } });
    expect(input.value).toBe('-');
    expect(on).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: '-50' } });
    expect(input.value).toBe('-50');
    expect(on).toHaveBeenLastCalledWith(-50);
    fireEvent.change(input, { target: { value: '-5000' } });
    expect(screen.getByText('Must be at least -1000')).toBeTruthy();
    fireEvent.change(input, { target: { value: '5' } });
    expect(screen.getByText('Must be at most 0')).toBeTruthy();
  });

  it('Chips add on Enter and remove', () => {
    const on = vi.fn();
    render(<Chips values={['openid']} onChange={on} placeholder="Add" label="Scopes" />);
    const input = screen.getByLabelText('Scopes');
    fireEvent.change(input, { target: { value: 'email' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(on).toHaveBeenLastCalledWith(['openid', 'email']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove openid' }));
    expect(on).toHaveBeenLastCalledWith([]);
  });
});
