// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom'

// Mock environment variables for testing
process.env.REACT_APP_PROJECT_ID = 'test-project-id'
process.env.REACT_APP_ENDPOINT = 'https://cloud.appwrite.io/v1'
process.env.REACT_APP_DATABASE_ID = 'test-database-id'
process.env.REACT_APP_TASKS_COLLECTION_ID = 'test-tasks-collection'
process.env.REACT_APP_ACTIVITIES_COLLECTION_ID = 'test-activities-collection'
process.env.REACT_APP_IDEAS_COLLECTION_ID = 'test-ideas-collection'
process.env.REACT_APP_AUTOMATIONS_COLLECTION_ID = 'test-automations-collection'
process.env.REACT_APP_INVITEES_COLLECTION_ID = 'test-invitees-collection'
process.env.REACT_APP_COLLECTION_ID_IDEAS_TRACKER = 'test-ideas-collection'
process.env.REACT_APP_COLLECTION_ID_WORKSPACES = 'test-workspaces-collection'

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation(query => ({
    matches: String(query).includes('min-width: 1024px'),
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn()
  }))
})

// jsdom in this Jest version does not expose structuredClone, which
// fake-indexeddb needs to clone stored values. Tests only persist JSON strings,
// so a JSON round-trip is sufficient.
if (typeof global.structuredClone !== 'function') {
  global.structuredClone = (value) => JSON.parse(JSON.stringify(value))
}

// Mock console methods to reduce noise in tests
global.console = {
  ...console,
  error: jest.fn(),
  warn: jest.fn()
}
