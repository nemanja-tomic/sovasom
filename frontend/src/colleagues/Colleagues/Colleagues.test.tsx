import { useState } from 'react';
import { VisitDrafts } from '@/runs/VisitDrafts/VisitDrafts';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Colleagues } from '@/colleagues/Colleagues/Colleagues';

const person = {
  id: 'test',
  display_name: 'New colleague',
  email: 'new@example.com',
  is_administrator: false,
  is_menu_maintainer: false,
};
it('shows the credential once and dismisses it without offering retrieval', async () => {
  const user = userEvent.setup();
  const create = vi.fn().mockResolvedValue({
    colleague: person,
    temporary_password: 'synthetic-once-only',
    expires_at: '2026-12-01T12:00:00Z',
  });
  render(<Colleagues load={async () => []} create={create} save={vi.fn()} />);
  await user.type(screen.getByLabelText('Display name'), 'New colleague');
  await user.type(screen.getByLabelText('Login email'), 'new@example.com');
  await user.click(screen.getByRole('button', { name: 'Add colleague' }));
  expect(create).toHaveBeenCalledWith({
    display_name: 'New colleague',
    email: 'new@example.com',
    is_administrator: false,
    is_menu_maintainer: false,
  });
  expect(await screen.findByText('synthetic-once-only')).toBeVisible();
  await user.click(
    screen.getByRole('button', { name: 'I’ve saved it privately' }),
  );
  expect(screen.queryByText('synthetic-once-only')).not.toBeInTheDocument();
});
it('shows duplicate email and permission denial without showing a password', async () => {
  const user = userEvent.setup();
  render(
    <Colleagues
      load={async () => [person]}
      create={async () => {
        throw new Error('That email is already in use.');
      }}
      save={async () => {
        throw new Error('Only office administrators can manage colleagues.');
      }}
    />,
  );
  await user.type(screen.getByLabelText('Display name'), 'New colleague');
  await user.type(screen.getByLabelText('Login email'), 'new@example.com');
  await user.click(screen.getByRole('button', { name: 'Add colleague' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('already in use');
  await user.click(
    screen.getByLabelText('Office administrator for New colleague'),
  );
  expect(await screen.findByRole('alert')).toHaveTextContent(
    'Only office administrators',
  );
  expect(
    screen.getByLabelText('Office administrator for New colleague'),
  ).not.toBeChecked();
});

it('changes only the explicitly selected permission from a stale colleague view', async () => {
  const user = userEvent.setup();
  const save = vi.fn().mockResolvedValue({
    ...person,
    is_administrator: true,
    is_menu_maintainer: true,
  });
  render(
    <Colleagues load={async () => [person]} create={vi.fn()} save={save} />,
  );
  await user.click(
    await screen.findByLabelText('Office administrator for New colleague'),
  );
  expect(save).toHaveBeenCalledWith('test', { is_administrator: true });
  expect(
    await screen.findByLabelText('Menu maintainer for New colleague'),
  ).toBeChecked();
});

it('keeps non-credential drafts scoped to creation and each colleague across navigation, and discards explicitly', async () => {
  const user = userEvent.setup();
  const other = {
    ...person,
    id: 'other',
    display_name: 'Other colleague',
    email: 'other@example.com',
  };
  const load = async () => [person, other];
  function Visit() {
    const [visible, setVisible] = useState(true);
    return (
      <VisitDrafts>
        <button onClick={() => setVisible(!visible)}>Navigate</button>
        {visible && (
          <Colleagues
            load={load}
            create={vi.fn()}
            save={vi.fn()}
            reset={vi.fn()}
          />
        )}
      </VisitDrafts>
    );
  }
  render(<Visit />);
  await user.type(screen.getByLabelText('Display name'), 'Draft colleague');
  await user.clear(
    await screen.findByLabelText('Login email for New colleague'),
  );
  await user.type(
    screen.getByLabelText('Login email for New colleague'),
    'correction@example.com',
  );
  await user.click(screen.getByRole('button', { name: 'Navigate' }));
  await user.click(screen.getByRole('button', { name: 'Navigate' }));
  expect(screen.getByLabelText('Display name')).toHaveValue('Draft colleague');
  expect(
    await screen.findByLabelText('Login email for New colleague'),
  ).toHaveValue('correction@example.com');
  expect(screen.getByLabelText('Login email for Other colleague')).toHaveValue(
    'other@example.com',
  );
  await user.click(
    screen.getByRole('button', {
      name: 'Discard email change for New colleague',
    }),
  );
  expect(screen.getByLabelText('Login email for New colleague')).toHaveValue(
    'new@example.com',
  );
  await user.click(
    screen.getByRole('button', { name: 'Discard new colleague' }),
  );
  expect(screen.getByLabelText('Display name')).toHaveValue('');
});
