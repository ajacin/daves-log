import React from 'react';
import { render, screen, fireEvent, within, waitFor, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Ideas } from './Ideas';
import { useWorkspaces } from '../lib/context/workspaces';
import { useSettings } from '../lib/context/settings';
import {
  ALL_WORKSPACES_ID,
  buildPersonalWorkspace,
  buildWorkWorkspace,
} from '../lib/constants/workspaces';
import { getPresetConfig, serializeBoardConfig } from '../lib/workspaces/boardTemplates';

// ── Mocks ──────────────────────────────────────────────────────────────────────

// Mock react-router-dom
const mockNavigate = jest.fn();
jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
  useSearchParams: () => [new URLSearchParams(), jest.fn()],
}));

// Mock canvas-confetti
jest.mock('canvas-confetti', () => jest.fn());

// Mock react-hot-toast
jest.mock('react-hot-toast', () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), {
    success: jest.fn(),
    error: jest.fn(),
    dismiss: jest.fn(),
  }),
}));

// Mock FontAwesome to render simple spans instead of SVGs
jest.mock('@fortawesome/react-fontawesome', () => ({
  FontAwesomeIcon: ({ icon, ...props }) => <span data-testid="fa-icon" {...props} />,
}));

// ── Helpers for context mocks ──────────────────────────────────────────────────

const defaultUser = { $id: 'user-1', name: 'Test User' };

let mockIdeasData = [];
let mockAdd = jest.fn().mockResolvedValue(true);
let mockRemove = jest.fn().mockResolvedValue(true);
let mockUpdate = jest.fn().mockResolvedValue(true);
let mockToggleComplete = jest.fn().mockResolvedValue(true);
let mockInit = jest.fn().mockResolvedValue(undefined);
let mockIdeasHasLoaded = true;
let mockUserCurrent = defaultUser;

jest.mock('../lib/context/user', () => ({
  useUser: () => ({ current: mockUserCurrent }),
}));

jest.mock('../lib/context/ideas', () => ({
  useIdeas: () => ({
    current: mockIdeasData,
    add: mockAdd,
    remove: mockRemove,
    update: mockUpdate,
    toggleComplete: mockToggleComplete,
    init: mockInit,
    hasLoaded: mockIdeasHasLoaded,
    isLoading: false,
    error: null,
    hasPermission: true,
  }),
}));

jest.mock('../lib/hooks/useMobileNav', () => ({
  useMobileNav: () => false,
}));

// ── Test Data Helpers ──────────────────────────────────────────────────────────

const today = new Date();
today.setHours(0, 0, 0, 0);
const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

const tomorrow = new Date(today);
tomorrow.setDate(tomorrow.getDate() + 1);
const tomorrowStr = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, '0')}-${String(tomorrow.getDate()).padStart(2, '0')}`;

const yesterday = new Date(today);
yesterday.setDate(today.getDate() - 1);
const yesterdayStr = `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`;

function dateStr(offsetDays) {
  const date = new Date(today);
  date.setDate(today.getDate() + offsetDays);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getCard(title) {
  const titleNode = screen.getAllByText(title)[0];
  return titleNode.closest('[data-severity]');
}

function getDesktopColumn(title) {
  const heading = screen.getAllByText(title).find((node) => node.tagName === 'H3');
  return heading ? heading.closest('.rounded-xl') : null;
}

function makeTask(overrides = {}) {
  return {
    $id: `task-${Math.random().toString(36).slice(2, 8)}`,
    title: 'Test Task',
    description: '',
    tags: [],
    dueDate: todayStr,
    completed: false,
    recurrence: null,
    subtasks: null,
    userId: 'user-1',
    userName: 'Test User',
    workspaceId: 'personal_user-1',
    entryDate: new Date().toISOString(),
    $createdAt: new Date().toISOString(),
    $updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

// ── Setup / Teardown ───────────────────────────────────────────────────────────

beforeEach(() => {
  jest.clearAllMocks();
  useSettings.setState({ boardLayout: 'row' });
  mockIdeasData = [];
  mockAdd = jest.fn().mockResolvedValue(true);
  mockRemove = jest.fn().mockResolvedValue(true);
  mockUpdate = jest.fn().mockResolvedValue(true);
  mockToggleComplete = jest.fn().mockResolvedValue(true);
  mockInit = jest.fn().mockResolvedValue(undefined);
  mockIdeasHasLoaded = true;
  mockUserCurrent = defaultUser;
  window.confirm = jest.fn(() => true);

  const workspaceUser = {
    $id: 'user-1',
    name: 'Test User',
    email: 'test@example.com',
  };
  useWorkspaces.setState({
    workspaces: [
      buildPersonalWorkspace(workspaceUser),
      buildWorkWorkspace(workspaceUser),
    ],
    currentUser: workspaceUser,
    currentUserId: 'user-1',
    activeWorkspaceId: 'personal_user-1',
    lastConcreteWorkspaceId: 'personal_user-1',
    isLoaded: true,
    isLoading: false,
    error: null,
  });
});

// ── 1. QuickAddTask: adds subtasks and clears input after submission ──────────

describe('QuickAddTask subtask handling', () => {
  it('adds subtasks via checklist input and clears input after submission', async () => {
    mockIdeasData = [];
    render(<Ideas />);

    // Wait for loading to finish — the page should display at least one add-task placeholder
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // Find one of the inline QuickAddTask inputs (there are multiple columns, pick the first)
    const addInputs = screen.getAllByPlaceholderText('Add a task…');
    const addInput = addInputs[0];

    // Type a title to reveal the "+ details" button
    fireEvent.change(addInput, { target: { value: 'Task with checklist' } });
    const detailsBtn = screen.getAllByText('+ details')[0];
    fireEvent.click(detailsBtn);

    // Now the expanded form should show the "Add item (enter)" input
    const subtaskInput = screen.getAllByPlaceholderText('Add item (enter)')[0];

    // Add first subtask
    fireEvent.change(subtaskInput, { target: { value: 'Sub-item 1' } });
    fireEvent.keyDown(subtaskInput, { key: 'Enter', code: 'Enter' });

    // Add second subtask
    fireEvent.change(subtaskInput, { target: { value: 'Sub-item 2' } });
    fireEvent.keyDown(subtaskInput, { key: 'Enter', code: 'Enter' });

    // Both subtask items should be visible
    expect(screen.getByText('Sub-item 1')).toBeInTheDocument();
    expect(screen.getByText('Sub-item 2')).toBeInTheDocument();

    // Submit the form via the "Add" button
    const addBtn = screen.getByRole('button', { name: 'Add' });
    await act(async () => {
      fireEvent.click(addBtn);
    });

    // Verify ideas.add was called with subtasks JSON
    expect(mockAdd).toHaveBeenCalledTimes(1);
    const callArgs = mockAdd.mock.calls[0][0];
    expect(callArgs.title).toBe('Task with checklist');
    const subtasksPayload = JSON.parse(callArgs.subtasks);
    expect(subtasksPayload).toHaveLength(2);
    expect(subtasksPayload[0]).toEqual({ text: 'Sub-item 1', done: false });
    expect(subtasksPayload[1]).toEqual({ text: 'Sub-item 2', done: false });

    // After successful submit, the subtask items should be cleared
    await waitFor(() => {
      expect(screen.queryByText('Sub-item 1')).not.toBeInTheDocument();
      expect(screen.queryByText('Sub-item 2')).not.toBeInTheDocument();
    });
  });
});

// ── 2. TaskItem: displays subtask progress indicator based on subtasks JSON ───

describe('TaskItem subtask progress indicator', () => {
  it('shows done/total subtasks when subtasks JSON is present', async () => {
    const subtasksJson = JSON.stringify([
      { text: 'Step A', done: true },
      { text: 'Step B', done: false },
      { text: 'Step C', done: true },
    ]);

    mockIdeasData = [
      makeTask({ $id: 'task-sub', title: 'Task with subtasks', subtasks: subtasksJson }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // The progress indicator should show 2/3 subtasks
    expect(screen.getByText('2/3 subtasks')).toBeInTheDocument();
  });

  it('shows 0/N subtasks when no subtasks are done', async () => {
    const subtasksJson = JSON.stringify([
      { text: 'A', done: false },
      { text: 'B', done: false },
    ]);

    mockIdeasData = [
      makeTask({ $id: 'task-none-done', title: 'None done', subtasks: subtasksJson }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.getByText('0/2 subtasks')).toBeInTheDocument();
  });

  it('does not show progress indicator when subtasks is null', async () => {
    mockIdeasData = [
      makeTask({ $id: 'task-no-sub', title: 'No subtasks', subtasks: null }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.queryByText(/items\]/)).not.toBeInTheDocument();
  });
});

describe('TaskItem expand details', () => {
  it('reveals checklist items when expanding task details (no edit modal)', async () => {
    const subtasksJson = JSON.stringify([
      { text: 'Sub visible after expand', done: false },
    ]);
    mockIdeasData = [
      makeTask({ $id: 'expand-checklist', title: 'Tap to expand', subtasks: subtasksJson }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.queryByText('Sub visible after expand')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /expand task details/i }));

    expect(screen.getByText('Sub visible after expand')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /edit task/i })).not.toBeInTheDocument();
  });
});

// ── 3. Workspace scoping and All view ────────────────────────────────────────

describe('Workspace scoping', () => {
  it('shows only the active workspace and switches via the switcher', async () => {
    mockIdeasData = [
      makeTask({ $id: 'p1', title: 'Personal task', workspaceId: 'personal_user-1' }),
      makeTask({ $id: 'w1', title: 'Work task', workspaceId: 'work_user-1' }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Personal task')).toBeInTheDocument();
    expect(screen.queryByText('Work task')).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: /Switch workspace, currently Personal/i })
    );
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Work' }));

    await waitFor(() => {
      expect(screen.getByText('Work task')).toBeInTheDocument();
    });
    expect(screen.queryByText('Personal task')).not.toBeInTheDocument();
  });

  it('All workspaces shows user-facing workspaces and excludes Shopping', async () => {
    mockIdeasData = [
      makeTask({ $id: 'p1', title: 'Personal task', workspaceId: 'personal_user-1' }),
      makeTask({ $id: 'w1', title: 'Work task', workspaceId: 'work_user-1' }),
      makeTask({
        $id: 's1',
        title: 'Shopping task',
        workspaceId: 'shopping',
        tags: ['shopping'],
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole('button', { name: /Switch workspace, currently Personal/i })
    );
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'All workspaces' }));

    await waitFor(() => {
      expect(screen.getByText('Personal task')).toBeInTheDocument();
      expect(screen.getByText('Work task')).toBeInTheDocument();
    });
    expect(screen.queryByText('Shopping task')).not.toBeInTheDocument();
  });

  it('moves a task to another workspace from the card menu', async () => {
    mockIdeasData = [
      makeTask({ $id: 'move-1', title: 'Move me', workspaceId: 'personal_user-1' }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Move me');
    fireEvent.click(within(card).getByRole('button', { name: /Actions for Move me/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Workspace/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Work' }));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        'move-1',
        { workspaceId: 'work_user-1' },
        expect.objectContaining({ source: 'workspace-change' })
      );
    });
  });

  it('requires choosing a workspace before adding from All', async () => {
    useWorkspaces.setState({ activeWorkspaceId: ALL_WORKSPACES_ID });
    mockIdeasData = [];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const input = screen.getAllByLabelText('Add a task')[0];
    fireEvent.change(input, { target: { value: 'New all task' } });
    fireEvent.submit(input.closest('form'));

    const dialog = await screen.findByRole('dialog', {
      name: 'Add to which workspace?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Work' }));

    await waitFor(() => {
      expect(mockAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'New all task',
          workspaceId: 'work_user-1',
        }),
        expect.objectContaining({ source: 'manual' })
      );
    });
  });
});

// ── 5. Edit modal: editing, reordering, and deleting subtasks ─────────────────

describe('Edit modal subtask management', () => {
  const taskWithSubtasks = makeTask({
    $id: 'edit-task-1',
    title: 'Editable Task',
    subtasks: JSON.stringify([
      { text: 'First', done: false },
      { text: 'Second', done: true },
      { text: 'Third', done: false },
    ]),
    dueDate: todayStr,
  });

  it('opens edit modal and displays existing subtasks', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // Open the 3-dot menu and click Edit
    const menuBtns = screen.getAllByTestId('fa-icon');
    // Find the ellipsis button for the task row — click on the task's menu button
    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);

    // Click "Edit"
    const editBtn = await screen.findByText('Edit');
    fireEvent.click(editBtn);

    // Edit modal should be open
    expect(screen.getByText('Edit task')).toBeInTheDocument();

    // Existing subtasks should be displayed
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();
  });

  it('adds a new subtask in edit modal', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // Open edit modal
    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText('Edit'));

    // Add a new subtask
    const subtaskInput = screen.getByPlaceholderText('Add item (enter)');
    fireEvent.change(subtaskInput, { target: { value: 'Fourth' } });
    fireEvent.keyDown(subtaskInput, { key: 'Enter', code: 'Enter' });

    expect(screen.getByText('Fourth')).toBeInTheDocument();

    // Save and verify the update call includes the new subtask
    const saveBtn = screen.getByText('Save changes');
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    const updateArgs = mockUpdate.mock.calls[0];
    expect(updateArgs[0]).toBe('edit-task-1');
    const savedSubtasks = JSON.parse(updateArgs[1].subtasks);
    expect(savedSubtasks).toHaveLength(4);
    expect(savedSubtasks[3]).toEqual({ text: 'Fourth', done: false });
  });

  it('reorders subtasks with up/down buttons', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // Open edit modal
    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText('Edit'));

    // "Second" item (index 1) has Move item up — click it to move it before "First"
    const upButtons = screen.getAllByRole('button', { name: /move item up/i });
    fireEvent.click(upButtons[0]);

    // Save and check order
    const saveBtn = screen.getByText('Save changes');
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    const savedSubtasks = JSON.parse(mockUpdate.mock.calls[0][1].subtasks);
    expect(savedSubtasks[0].text).toBe('Second');
    expect(savedSubtasks[1].text).toBe('First');
    expect(savedSubtasks[2].text).toBe('Third');
  });

  it('deletes a subtask in edit modal', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    // Open edit modal
    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText('Edit'));

    // Verify all three subtasks exist
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Second')).toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();

    // Find the delete buttons (× icons) in the checklist section
    // Each subtask row has a delete button with a FontAwesome × icon
    const editModal = screen.getByRole('dialog');
    const checklistLabel = within(editModal).getByText('Checklist (subtasks)');
    const checklistSection = checklistLabel.closest('div');
    
    // Get all subtask row delete buttons (the ones with × icon at the end)
    const subtaskRows = within(checklistSection).getAllByText(/^(First|Second|Third)$/);
    // Delete "Second" — find its row and the delete button
    const secondRow = screen.getByText('Second').closest('.flex');
    const deleteButtons = within(secondRow).getAllByRole('button');
    // The last button in the row is the delete button (has × icon)
    const deleteBtn = deleteButtons[deleteButtons.length - 1];
    fireEvent.click(deleteBtn);

    // "Second" should be gone
    expect(screen.queryByText('Second')).not.toBeInTheDocument();
    expect(screen.getByText('First')).toBeInTheDocument();
    expect(screen.getByText('Third')).toBeInTheDocument();

    // Save and verify
    const saveBtn = screen.getByText('Save changes');
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    const savedSubtasks = JSON.parse(mockUpdate.mock.calls[0][1].subtasks);
    expect(savedSubtasks).toHaveLength(2);
    expect(savedSubtasks.map(s => s.text)).toEqual(['First', 'Third']);
  });

  it('changes the workspace through the custom listbox', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText('Edit'));

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Workspace: Personal' }));

    const listbox = within(dialog).getByRole('listbox');
    expect(
      within(listbox).getByRole('option', { name: 'Personal' })
    ).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(within(listbox).getByRole('option', { name: 'Work' }));
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    const saveBtn = screen.getByText('Save changes');
    await act(async () => {
      fireEvent.click(saveBtn);
    });

    expect(mockUpdate).toHaveBeenCalledTimes(1);
    expect(mockUpdate.mock.calls[0][1]).toEqual(
      expect.objectContaining({ workspaceId: 'work_user-1' })
    );
  });

  it('closes the workspace listbox on Escape without closing the dialog', async () => {
    mockIdeasData = [taskWithSubtasks];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const taskRow = screen.getByText('Editable Task').closest('.group');
    const menuBtn = within(taskRow).getAllByRole('button').find(btn =>
      btn.querySelector('[data-testid="fa-icon"]') && btn.textContent === ''
    );
    fireEvent.click(menuBtn);
    fireEvent.click(await screen.findByText('Edit'));

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Workspace: Personal' }));

    const listbox = within(dialog).getByRole('listbox');
    fireEvent.keyDown(within(listbox).getByRole('option', { name: 'Work' }), {
      key: 'Escape',
    });

    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

// ── 6. Board layout: separated columns and cards ─────────────────────────────

describe('Task board card structure', () => {
  it('renders rounded column cards with gaps and distinct task cards', async () => {
    mockIdeasData = [
      makeTask({ $id: 'layout-1', title: 'Layout Task', tags: ['finance'], dueDate: todayStr }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const column = getDesktopColumn('TODAY');
    expect(column).not.toBeNull();
    expect(column).toHaveClass(
      'rounded-xl',
      'border',
      'border-td-faint/60',
      'h-full',
      'min-h-0',
      'lg:flex-1',
      'lg:min-w-[210px]',
      'lg:max-w-[300px]'
    );

    const board = column.parentElement;
    expect(board).toHaveClass('gap-4', 'p-4', 'overflow-x-auto');
    expect(board).not.toHaveClass('overflow-y-auto');

    const card = getCard('Layout Task');
    expect(card).not.toBeNull();
    expect(card).toHaveClass('task-card', 'rounded-[10px]', 'border', 'p-3');
    expect(card.parentElement).toHaveClass('space-y-2.5');
  });

  it('folds overdue tasks into TODAY and marks them with a red edge', async () => {
    mockIdeasData = [
      makeTask({ $id: 'overdue-task', title: 'Overdue Task', dueDate: yesterdayStr }),
      makeTask({ $id: 'today-task', title: 'Today Task', dueDate: todayStr }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.queryByText('OVERDUE')).not.toBeInTheDocument();
    const column = getDesktopColumn('TODAY');
    expect(column).not.toBeNull();
    expect(within(column).getByText(/1 overdue/)).toBeInTheDocument();

    const overdueCard = getCard('Overdue Task');
    const todayCard = getCard('Today Task');
    expect(overdueCard).toHaveClass('border-l-red-500', 'border-l-[3px]');
    expect(todayCard).not.toHaveClass('border-l-red-500');
    expect(within(column).getByText('Overdue Task')).toBeInTheDocument();
    expect(within(column).getByText('Today Task')).toBeInTheDocument();
  });

  it('sorts overdue tasks by due date, most overdue first', async () => {
    mockIdeasData = [
      makeTask({
        $id: 'newer-overdue',
        title: 'Newer Overdue Task',
        dueDate: dateStr(-1),
      }),
      makeTask({
        $id: 'older-overdue',
        title: 'Older Overdue Task',
        dueDate: dateStr(-10),
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const column = getDesktopColumn('TODAY');
    const titles = within(column)
      .getAllByText(/Overdue Task/)
      .map((node) => node.textContent);

    expect(titles).toEqual(['Older Overdue Task', 'Newer Overdue Task']);
  });

  it('renders the wrapped grid layout when selected', async () => {
    useSettings.setState({ boardLayout: 'grid' });
    mockIdeasData = [
      makeTask({ $id: 'grid-task', title: 'Grid Task', dueDate: todayStr }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const column = getDesktopColumn('TODAY');
    expect(column).not.toBeNull();
    expect(column).toHaveClass('lg:w-full', 'lg:max-w-none');

    const grid = column.parentElement;
    expect(grid).toHaveClass(
      'grid',
      'h-full',
      'min-h-0',
      'auto-rows-[minmax(0,1fr)]',
      'lg:grid-cols-3'
    );

    const board = grid.parentElement;
    expect(board).toHaveClass('overflow-hidden');
    expect(board).not.toHaveClass('overflow-x-auto');
  });

  it('shows an UNSCHEDULED section in list view', async () => {
    mockIdeasData = [
      makeTask({ $id: 'dated-task', title: 'Dated Task', dueDate: todayStr }),
      makeTask({ $id: 'undated-task', title: 'Undated Task', dueDate: null }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'list view' }));

    await waitFor(() => {
      expect(screen.getByText('Unscheduled')).toBeInTheDocument();
    });
    expect(screen.getByText('Dated Task')).toBeInTheDocument();
    expect(screen.getByText('Undated Task')).toBeInTheDocument();
  });

  it('collapses multiple tags into one summary and expands to show all', async () => {
    mockIdeasData = [
      makeTask({
        $id: 'multi-tag',
        title: 'Multi Tag Task',
        tags: ['finance', 'subscription', 'documents'],
        dueDate: todayStr,
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Multi Tag Task');
    expect(within(card).getByText('finance')).toBeInTheDocument();
    expect(within(card).queryByText('subscription')).not.toBeInTheDocument();
    expect(within(card).getByText('+2')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: /expand task details/i }));

    expect(within(card).getByText('subscription')).toBeInTheDocument();
    expect(within(card).getByText('documents')).toBeInTheDocument();
    expect(within(card).queryByText('+2')).not.toBeInTheDocument();
  });
});

// ── 7. Checkbox accessibility and contrast ───────────────────────────────────

describe('Task card checkbox accessibility', () => {
  it('exposes checkbox semantics and high-contrast styling', async () => {
    mockIdeasData = [
      makeTask({ $id: 'check-1', title: 'Check Me', dueDate: todayStr }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Check Me');
    const checkbox = within(card).getByRole('checkbox', {
      name: /mark "check me" complete/i,
    });

    expect(checkbox).toHaveAttribute('aria-checked', 'false');
    expect(checkbox).toHaveClass(
      'border-td-text',
      'bg-white',
      'focus-visible:outline-2',
      'after:-inset-2'
    );

    fireEvent.click(checkbox);
    await waitFor(() => {
      expect(mockToggleComplete).toHaveBeenCalledWith('check-1');
    });
  });

  it('uses a filled checkbox and no whole-card opacity when complete', async () => {
    mockIdeasData = [
      makeTask({
        $id: 'check-2',
        title: 'Done Task',
        completed: true,
        completedAt: new Date().toISOString(),
        dueDate: todayStr,
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByTitle('Show done'));

    const card = getCard('Done Task');
    const checkbox = within(card).getByRole('checkbox', {
      name: /mark "done task" incomplete/i,
    });

    expect(checkbox).toHaveAttribute('aria-checked', 'true');
    expect(checkbox).toHaveClass('border-td-text', 'bg-td-text');
    expect(card).not.toHaveClass('opacity-60');
    expect(within(card).getByText('Done Task')).toHaveClass('line-through', 'text-td-muted');
  });
});

// ── 8. Column header actions and quick add ──────────────────────────────────

describe('Task column header and quick add', () => {
  it('renders count/actions and focuses quick add from the + button', async () => {
    mockIdeasData = [
      makeTask({ $id: 'col-1', title: 'Column Task', dueDate: todayStr }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const column = getDesktopColumn('TODAY');
    const heading = within(column).getByRole('heading', { name: /TODAY/i });
    expect(within(heading.parentElement).getByText('1')).toBeInTheDocument();

    fireEvent.click(within(column).getByRole('button', { name: 'Add task to TODAY' }));
    expect(document.activeElement).toHaveAttribute('placeholder', 'Add a task…');

    const quickAddForm = within(column).getByPlaceholderText('Add a task…').closest('form');
    expect(quickAddForm).toHaveClass('quick-add-box', 'rounded-lg', 'border');
  });

  it('hides completed tasks by default and toggles them from the column menu', async () => {
    mockIdeasData = [
      makeTask({ $id: 'col-2', title: 'Menu Column Task', dueDate: todayStr }),
      makeTask({
        $id: 'col-3',
        title: 'Hidden Done Task',
        completed: true,
        completedAt: new Date().toISOString(),
        dueDate: todayStr,
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(screen.queryByText('Hidden Done Task')).not.toBeInTheDocument();
    expect(screen.getByTitle('Show done')).toBeInTheDocument();

    const column = getDesktopColumn('TODAY');
    fireEvent.click(within(column).getByRole('button', { name: 'TODAY column options' }));
    expect(within(column).getByText('Show completed')).toBeInTheDocument();

    fireEvent.click(within(column).getByText('Show completed'));
    expect(screen.getByTitle('Hide done')).toBeInTheDocument();
    expect(screen.getByText('Hidden Done Task')).toBeInTheDocument();
  });
});

// ── 9. Unified task action menu ─────────────────────────────────────────────

describe('Task card action menu', () => {
  const menuTask = () => makeTask({
    $id: 'menu-1',
    title: 'Menu Task',
    dueDate: todayStr,
  });

  async function openMenuFor(title) {
    const card = getCard(title);
    fireEvent.click(within(card).getByRole('button', { name: `Actions for ${title}` }));
    return screen.getByRole('menu', { name: `Actions for ${title}` });
  }

  async function renderMenuTask() {
    mockIdeasData = [menuTask()];
    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });
  }

  it('offers Edit, Move to, Due Date and Delete', async () => {
    await renderMenuTask();
    const menu = await openMenuFor('Menu Task');

    expect(within(menu).getByRole('menuitem', { name: /Edit/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Move to/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Due Date/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Delete/ })).toBeInTheDocument();
  });

  it('reschedules from the Due Date submenu and date picker', async () => {
    await renderMenuTask();
    const menu = await openMenuFor('Menu Task');

    fireEvent.click(within(menu).getByRole('menuitem', { name: /Due Date/ }));
    expect(within(menu).getByText('Pick a date')).toBeInTheDocument();

    fireEvent.click(within(menu).getByText('Tomorrow'));
    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        'menu-1',
        { dueDate: tomorrowStr },
        expect.anything()
      );
    });
  });

  it('moves to Unscheduled and deletes through the menu', async () => {
    await renderMenuTask();
    let menu = await openMenuFor('Menu Task');

    fireEvent.click(within(menu).getByRole('menuitem', { name: /Move to/ }));
    expect(within(menu).getByText('UNSCHEDULED')).toBeInTheDocument();
    expect(within(menu).queryByText('OVERDUE')).not.toBeInTheDocument();

    fireEvent.click(within(menu).getByText('UNSCHEDULED'));
    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        'menu-1',
        { dueDate: null },
        expect.anything()
      );
    });

    // The async Move action closes the menu after the update resolves.
    await waitFor(() => {
      expect(screen.queryByRole('menu', { name: 'Actions for Menu Task' })).not.toBeInTheDocument();
    });

    menu = await openMenuFor('Menu Task');
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete/ }));

    // The native confirm is replaced by an in-app dialog.
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText('Delete task?')).toBeInTheDocument();
    expect(mockRemove).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete task' }));
    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith('menu-1', expect.anything());
    });
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('cancels task deletion from the confirmation dialog', async () => {
    await renderMenuTask();
    const menu = await openMenuFor('Menu Task');

    fireEvent.click(within(menu).getByRole('menuitem', { name: /Delete/ }));
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(mockRemove).not.toHaveBeenCalled();
  });

  it('opens on right-click and closes on outside click or Escape', async () => {
    await renderMenuTask();
    const card = getCard('Menu Task');

    fireEvent.contextMenu(card);
    expect(screen.getByRole('menu', { name: 'Actions for Menu Task' })).toBeInTheDocument();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu', { name: 'Actions for Menu Task' })).not.toBeInTheDocument();

    fireEvent.contextMenu(card);
    expect(screen.getByRole('menu', { name: 'Actions for Menu Task' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Actions for Menu Task' })).not.toBeInTheDocument();
  });
});

// ── 10. Task card metadata: due date, progress, links ───────────────────────

describe('Task card metadata', () => {
  it('renders relative due date, subtask progress, and domain link chips', async () => {
    const subtasksJson = JSON.stringify([
      { text: 'Step A', done: true },
      { text: 'Step B', done: true },
      { text: 'Step C', done: false },
    ]);

    mockIdeasData = [
      makeTask({
        $id: 'meta-1',
        title: 'Meta Task',
        tags: ['tech'],
        dueDate: todayStr,
        description: 'See https://codesignal.com/learn/path',
        subtasks: subtasksJson,
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Meta Task');
    const monthDay = today.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    expect(within(card).getByText(`Today, ${monthDay}`)).toBeInTheDocument();
    expect(within(card).getByText('tech')).toBeInTheDocument();

    const progress = within(card).getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-valuenow', '2');
    expect(progress).toHaveAttribute('aria-valuemax', '3');
    expect(within(card).getByText('2/3 subtasks')).toBeInTheDocument();

    const link = within(card).getByText('codesignal.com').closest('a');
    expect(link).toHaveAttribute('href', 'https://codesignal.com/learn/path');
  });
});


// ── 11. Configurable workspace board templates ──────────────────────────────

describe('Workspace board templates', () => {
  function useTemplate(templateId) {
    const user = useWorkspaces.getState().currentUser;
    const personal = buildPersonalWorkspace(user);
    const workspace = {
      ...personal,
      boardTemplate: templateId,
      boardConfig: serializeBoardConfig(getPresetConfig(templateId)),
    };
    useWorkspaces.setState({
      workspaces: [workspace, buildWorkWorkspace(user)],
      activeWorkspaceId: workspace.$id,
      lastConcreteWorkspaceId: workspace.$id,
    });
  }

  it('renders status columns and routes tasks by status and completion', async () => {
    useTemplate('kanban');
    mockIdeasData = [
      makeTask({ $id: 's-todo', title: 'Todo Task', dueDate: null, status: null }),
      makeTask({ $id: 's-doing', title: 'Doing Task', dueDate: null, status: 'doing' }),
      makeTask({
        $id: 's-done',
        title: 'Done Task',
        dueDate: null,
        status: 'doing',
        completed: true,
        completedAt: new Date().toISOString(),
      }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const todo = getDesktopColumn('TO DO');
    const doing = getDesktopColumn('DOING');
    const done = getDesktopColumn('DONE');

    expect(todo).not.toBeNull();
    expect(doing).not.toBeNull();
    expect(done).not.toBeNull();
    expect(within(todo).getByText('Todo Task')).toBeInTheDocument();
    expect(within(doing).getByText('Doing Task')).toBeInTheDocument();
    expect(within(done).getByText('Done Task')).toBeInTheDocument();
    // Status boards show Done unconditionally.
    expect(screen.queryByTitle('Show done')).not.toBeInTheDocument();
  });

  it('moves cards between status columns by updating status', async () => {
    useTemplate('kanban');
    mockIdeasData = [
      makeTask({ $id: 'move-status', title: 'Move Status', dueDate: null, status: 'todo' }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Move Status');
    fireEvent.click(within(card).getByRole('button', { name: 'Actions for Move Status' }));
    const menu = screen.getByRole('menu', { name: 'Actions for Move Status' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Move to/ }));
    fireEvent.click(within(menu).getByText('DOING'));

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith(
        'move-status',
        { completed: false, completedAt: null, status: 'doing' },
        expect.anything()
      );
    });
  });

  it('moving to Done uses the completion path', async () => {
    useTemplate('kanban');
    mockIdeasData = [
      makeTask({ $id: 'move-done', title: 'Move Done', dueDate: null, status: 'todo' }),
    ];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const card = getCard('Move Done');
    fireEvent.click(within(card).getByRole('button', { name: 'Actions for Move Done' }));
    const menu = screen.getByRole('menu', { name: 'Actions for Move Done' });
    fireEvent.click(within(menu).getByRole('menuitem', { name: /Move to/ }));
    fireEvent.click(within(menu).getByText('DONE'));

    await waitFor(() => {
      expect(mockToggleComplete).toHaveBeenCalledWith('move-done');
    });
  });

  it('quick-adding into a status column sets its status', async () => {
    useTemplate('kanban');
    mockIdeasData = [];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    const doing = getDesktopColumn('DOING');
    const input = within(doing).getByPlaceholderText('Add a task…');
    fireEvent.change(input, { target: { value: 'New doing task' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    await waitFor(() => {
      expect(mockAdd).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'New doing task',
          status: 'doing',
          completed: false,
        }),
        expect.anything()
      );
    });
  });
});

// ── Task read budget ───────────────────────────────────────────────────────────

describe('task read budget', () => {
  it('does not call init on mount when the provider already loaded tasks', async () => {
    mockIdeasHasLoaded = true;
    mockIdeasData = [makeTask({ $id: 'loaded-task', title: 'Loaded' })];

    render(<Ideas />);
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    expect(mockInit).not.toHaveBeenCalled();
  });

  it('calls init once on mount when unloaded and does not loop on re-renders', async () => {
    mockIdeasHasLoaded = false;
    mockIdeasData = [];

    const { rerender } = render(<Ideas />);
    await waitFor(() => {
      expect(mockInit).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).not.toBeInTheDocument();
    });

    rerender(<Ideas />);
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(mockInit).toHaveBeenCalledTimes(1);
  });
});
