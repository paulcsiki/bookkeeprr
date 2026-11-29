/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BreadcrumbLabelProvider, useBreadcrumbLabels } from '@/components/shell/BreadcrumbLabels';
import { ProfileBreadcrumbLabel } from '@/app/(app)/profile/[userId]/ProfileBreadcrumbLabel';

function Consumer(): React.JSX.Element {
  return <div data-testid="labels">{JSON.stringify(useBreadcrumbLabels())}</div>;
}

describe('ProfileBreadcrumbLabel', () => {
  it('names the profile crumb after the member, not the numeric id', () => {
    render(
      <BreadcrumbLabelProvider>
        <ProfileBreadcrumbLabel userId={1} name="Paul" />
        <Consumer />
      </BreadcrumbLabelProvider>,
    );
    expect(screen.getByTestId('labels').textContent).toBe(JSON.stringify({ '/profile/1': 'Paul' }));
  });

  it('registers nothing when there is no name, so the id stays as the fallback', () => {
    render(
      <BreadcrumbLabelProvider>
        <ProfileBreadcrumbLabel userId={1} name={null} />
        <Consumer />
      </BreadcrumbLabelProvider>,
    );
    expect(screen.getByTestId('labels').textContent).toBe('{}');
  });
});
