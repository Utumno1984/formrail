import { render, screen } from '@testing-library/react';
import { EmptyValue } from './EmptyValue';

describe('EmptyValue', () => {
  it('named dash', () => {
    render(<EmptyValue />);
    const dash = screen.getByRole('img', { name: 'Empty' });
    expect(dash).toHaveTextContent('—');
  });

  it('takes the accessible name from label', () => {
    render(<EmptyValue label="Not assigned" />);
    expect(screen.getByRole('img', { name: 'Not assigned' })).toHaveTextContent('—');
  });
});
