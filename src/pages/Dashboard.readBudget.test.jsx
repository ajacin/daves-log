import React from 'react';
import { render } from '@testing-library/react';

jest.mock('react-router-dom', () => ({
  Link: ({ children, ...props }) => <a {...props}>{children}</a>,
}));

jest.mock('@fortawesome/react-fontawesome', () => ({
  FontAwesomeIcon: () => null,
}));

jest.mock('../lib/context/user', () => ({
  useUser: () => ({ current: { $id: 'user-1', name: 'Test User' } }),
}));

let mockIdeas;
jest.mock('../lib/context/ideas', () => ({
  useIdeas: () => mockIdeas,
}));

jest.mock('../lib/context/dates', () => ({
  useDates: () => ({ current: [] }),
}));

jest.mock('../lib/hooks/useMobileNav', () => ({
  useMobileNav: () => false,
}));

const { Dashboard } = require('./Dashboard');

function makeIdeas(overrides = {}) {
  return {
    current: [],
    hasLoaded: false,
    isLoading: false,
    init: jest.fn(),
    ...overrides,
  };
}

it('calls init at most once while unloaded, even when the context value is recreated', () => {
  const init = jest.fn();
  mockIdeas = makeIdeas({ hasLoaded: false, init });

  const { rerender } = render(<Dashboard />);
  expect(init).toHaveBeenCalledTimes(1);

  mockIdeas = makeIdeas({ hasLoaded: false, init });
  rerender(<Dashboard />);
  rerender(<Dashboard />);
  expect(init).toHaveBeenCalledTimes(1);
});

it('does not re-fetch when the provider reports the tasks are already loaded', () => {
  const init = jest.fn();
  mockIdeas = makeIdeas({ hasLoaded: true, init });

  const { rerender } = render(<Dashboard />);
  mockIdeas = makeIdeas({ hasLoaded: true, init });
  rerender(<Dashboard />);

  expect(init).not.toHaveBeenCalled();
});
