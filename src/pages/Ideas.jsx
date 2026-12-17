import { useEffect, useLayoutEffect, useState, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { useUser } from "../lib/context/user";
import { useIdeas } from "../lib/context/ideas";
import { useDates } from "../lib/context/dates";
import { AITaskGenerator } from "../components/tasks/AITaskGenerator";
import { SeverityControl } from "../components/tasks/SeverityControl";
import { ConfirmDialog } from "../components/common/ConfirmDialog";
import { generateTasks } from '../lib/api/aiTaskGen';
import { useSettings } from "../lib/context/settings";
import { useWorkspaces } from "../lib/context/workspaces";
import { PREDEFINED_TAGS } from "../lib/constants/tags";
import {
  ALL_WORKSPACES_ID,
  SHOPPING_WORKSPACE_ID,
  personalWorkspaceId,
} from "../lib/constants/workspaces";
import {
  effectiveWorkspaceId,
  filterTasksByWorkspace,
  getSelectableWorkspaces,
  getWorkspaceTagPool,
  isArchivedWorkspace,
  isSelectableWorkspaceId,
} from "../lib/workspaces/scope";
import {
  dismissEventTask,
  materializeEventTasks,
  readDismissedEventTasks,
} from "../lib/dates/materialize";
import {
  formatDateOnly,
  occurrenceDateForYear,
  parseDateOnly,
} from "../lib/utils/importantDates";
import { WorkspaceSwitcher } from "../components/workspaces/WorkspaceSwitcher";
import { WorkspacePicker } from "../components/workspaces/WorkspacePicker";
import { WorkspaceSelect } from "../components/workspaces/WorkspaceSelect";
import { WorkspaceDialog } from "../components/workspaces/WorkspaceDialog";
import { WorkspaceManageDialog } from "../components/workspaces/WorkspaceManageDialog";
import { WorkspaceShareDialog } from "../components/workspaces/WorkspaceShareDialog";
import { WorkspaceDeleteDialog } from "../components/workspaces/WorkspaceDeleteDialog";
import { WorkspaceMigrationDialog } from "../components/workspaces/WorkspaceMigrationDialog";
import { WorkspaceBoardDialog } from "../components/workspaces/WorkspaceBoardDialog";
import {
  DEFAULT_SEVERITY,
  extractTagTokens,
  extractTrailingTags,
  mergeTags,
  normalizeSeverity,
} from "../lib/utils/taskSyntax";
import { getTaskBackgroundColor, normalizePaletteColor } from "../lib/utils/tagColors";
import {
  BOARD_MODES,
  addDefaultsForColumn,
  buildBoardColumns,
  getPresetConfig,
  movePatchForColumn,
  resolveBoardConfig,
} from "../lib/workspaces/boardTemplates";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import {
  faCheck,
  faEdit,
  faTrash,
  faSync,
  faFilter,
  faSearch,
  faEllipsisV,
  faShoppingCart,
  faEye,
  faEyeSlash,
  faTimes,
  faChevronLeft,
  faChevronRight,
  faInfoCircle,
  faUpload,
  faWandMagicSparkles,
  faFolder,
  faCopy,
  faArrowUp,
  faArrowDown,
  faArrowRight,
  faPlus,
  faCalendarAlt,
  faCalendarDay,
  faCalendarPlus,
  faCalendarWeek,
  faClock,
  faExclamationCircle,
  faInbox,
  faTag,
  faLink,
  faExternalLinkAlt,
  faListCheck,
  faCakeCandles
} from "@fortawesome/free-solid-svg-icons";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import toast from 'react-hot-toast';
import React from "react";
import confetti from 'canvas-confetti';
import { useMobileNav } from '../lib/hooks/useMobileNav';
import { useDesktopBoard } from '../lib/hooks/useDesktopBoard';

// When enabled, a Netlify scheduled function owns recurring occurrences, so
// completion no longer predicts/creates the next one on the client.
const RECURRING_SCHEDULER_ENABLED =
  process.env.REACT_APP_RECURRING_SCHEDULER === 'true';

// Toast configuration to prevent duplicate notifications
const toastConfig = {
  success: {
    duration: 4000,
    style: {
      background: '#10B981',
      color: 'white',
      fontWeight: 'bold',
      fontSize: '14px',
    },
  },
  error: {
    duration: 3000,
    style: {
      background: '#EF4444',
      color: 'white',
      fontWeight: 'bold',
    },
  },
};

// Format a Date as YYYY-MM-DD in *local* time (not UTC)
const toLocalDateString = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Parse a dueDate string to a local-midnight Date for comparison.
// Handles both "YYYY-MM-DD" and ISO datetime "2026-03-01T00:00:00.000+00:00".
// IMPORTANT: Always extract the date portion from the string directly,
// never through new Date() which applies timezone conversion.
// e.g. "2026-03-01T00:00:00.000+00:00" in EST becomes Feb 28 7pm via new Date(),
// but the intended date is Mar 1 — so we split on 'T' and parse the date part.
const parseDueDateToLocal = (dueDateStr) => {
  if (!dueDateStr) return null;
  try {
    // Extract just the YYYY-MM-DD portion, whether it's a plain date or ISO datetime
    const datePart = dueDateStr.split('T')[0];
    const [year, month, day] = datePart.split('-').map(Number);
    if (!year || !month || !day) return null;
    const d = new Date(year, month - 1, day);
    if (isNaN(d.getTime())) return null;
    return d;
  } catch {
    return null;
  }
};

const RECURRENCE_LABELS = {
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Bi-weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  yearly: 'Yearly',
};

// Compact frequency indicator shown beside the repeat icon on task cards.
const getRecurrenceIndicator = (recurrence) => {
  switch (recurrence) {
    case 'daily': return 'D';
    case 'weekly': return 'W';
    case 'biweekly': return 'B';
    case 'monthly': return 'M';
    case 'quarterly': return 'Q';
    case 'yearly': return 'Y';
    default: return '';
  }
};

// Helper function for text rendering with links
const renderTextWithLinks = (text) => {
  if (!text) return '';
  
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  const parts = text.split(urlRegex);
  
  return parts.map((part, index) => {
    if (urlRegex.test(part)) {
      return (
        <a
          key={index}
          href={part}
          target="_blank"
          rel="noopener noreferrer"
          className="text-td-muted hover:text-td-text underline break-all"
          onClick={(e) => e.stopPropagation()}
        >
          {part}
        </a>
      );
    }
    return part;
  });
};





// Tag component
function TaskTag({ tag, onRemove, readOnly = false }) {
  return (
    <span className="etm-tag-pill">
      <span>{tag}</span>
      {!readOnly && onRemove && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRemove(tag);
          }}
          aria-label={`Remove ${tag}`}
        >
          <FontAwesomeIcon icon={faTimes} className="h-2 w-2" />
        </button>
      )}
    </span>
  );
}

// Quick Add Task Component — inline, minimal, TeuxDeux-like
function QuickAddTask({ onAdd, placeholder = "Add a task…", inputRef: externalInputRef, suggestedTags = PREDEFINED_TAGS }) {
  const [title, setTitle] = useState("");
  const [isExpanded, setIsExpanded] = useState(false);
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState([]);
  const [dueDate, setDueDate] = useState("");
  const [recurrence, setRecurrence] = useState("");
  const [customTagInput, setCustomTagInput] = useState("");
  const [subtasks, setSubtasks] = useState([]);
  const [newSubtaskInput, setNewSubtaskInput] = useState("");
  const [severity, setSeverity] = useState(DEFAULT_SEVERITY);
  const internalInputRef = useRef(null);
  const inputRef = externalInputRef || internalInputRef;
  const expandedFooterRef = useRef(null);

  useEffect(() => {
    if (!isExpanded) return;
    const t = window.setTimeout(() => {
      const el = expandedFooterRef.current;
      if (el && typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }
    }, 50);
    return () => window.clearTimeout(t);
  }, [isExpanded]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;

    // Trailing hashtags carry tags/severity: "... #work #4".
    const parsedTitle = extractTrailingTags(title);
    const finalTitle = parsedTitle.title || title.trim();
    const finalTags = mergeTags(tags, parsedTitle.tags);
    const finalSeverity =
      parsedTitle.severity != null ? parsedTitle.severity : severity;

    let finalDueDate = dueDate || null;
    if (!finalDueDate && recurrence) {
      finalDueDate = toLocalDateString(new Date());
    }

    const taskData = {
      title: finalTitle,
      description: description.trim(),
      tags: finalTags,
      dueDate: finalDueDate,
      recurrence: recurrence || null,
      subtasks: subtasks.length > 0 ? JSON.stringify(subtasks) : null,
      severity: finalSeverity,
    };

    const success = await onAdd(taskData);
    if (success) {
      setTitle("");
      setDescription("");
      setTags([]);
      setDueDate("");
      setRecurrence("");
      setCustomTagInput("");
      setSubtasks([]);
      setNewSubtaskInput("");
      setSeverity(DEFAULT_SEVERITY);
      // Keep focus in input for fast successive entry
      if (!isExpanded) {
        inputRef.current?.focus();
      }
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !isExpanded && !e.shiftKey) {
      handleSubmit(e);
    }
    if (e.key === 'Escape') {
      setIsExpanded(false);
      setTitle("");
      setDescription("");
      setTags([]);
      setDueDate("");
      setRecurrence("");
      setCustomTagInput("");
      setSubtasks([]);
      setNewSubtaskInput("");
      setSeverity(DEFAULT_SEVERITY);
    }
  };

  const handleTagAdd = (tag) => {
    if (tag && !tags.includes(tag)) {
      setTags([...tags, tag]);
    }
  };

  const handleCustomTagAdd = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const tag = customTagInput.trim().toLowerCase();
      if (tag) {
        handleTagAdd(tag);
        setCustomTagInput("");
      }
    }
  };

  return (
    <div className="px-3 pt-3">
      <form
        onSubmit={handleSubmit}
        className={`quick-add-box rounded-lg border border-td-border bg-white transition-colors focus-within:border-td-border-strong ${
          isExpanded ? 'p-2.5' : 'px-3 py-2'
        }`}
      >
        <div className="flex items-center gap-2">
          <FontAwesomeIcon icon={faPlus} className="h-3 w-3 shrink-0 text-td-faint" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label="Add a task"
            className="min-w-0 flex-1 bg-transparent text-td-sm text-td-text outline-none placeholder-td-faint"
          />
        </div>

        {/* Expand link */}
        {title.trim() && !isExpanded && (
          <button
            type="button"
            onClick={() => setIsExpanded(true)}
            className="mt-1 pl-5 text-td-xs text-td-faint hover:text-td-muted"
          >
            + details
          </button>
        )}

        {isExpanded && (
          <div className="mt-2 space-y-2">
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Description…"
                className="w-full text-td-sm border-b border-td-border bg-transparent p-0 resize-none outline-none placeholder-td-faint"
                rows="2"
              />

              {/* Tags */}
              <div>
                {tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mb-1">
                    {tags.map((tag) => (
                      <span key={tag} className="inline-flex items-center text-td-xs text-td-muted">
                        {tag}
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setTags(tags.filter(t => t !== tag));
                          }}
                          className="ml-0.5 text-td-faint hover:text-td-text"
                        >
                          <FontAwesomeIcon icon={faTimes} className="h-2 w-2" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={customTagInput}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  onKeyDown={handleCustomTagAdd}
                  placeholder="Tag (enter to add)"
                  className="w-full text-td-xs border-b border-td-border bg-transparent py-0.5 outline-none placeholder-td-faint"
                />
                <div className="flex flex-wrap gap-1 mt-1">
                  {suggestedTags.filter(tag => !tags.includes(tag)).slice(0, 6).map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => handleTagAdd(tag)}
                      className="text-td-xs text-td-faint hover:text-td-muted"
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>

              {/* Due Date and Recurrence */}
              <div className="flex gap-2">
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="flex-1 text-td-xs border-b border-td-border bg-transparent py-0.5 outline-none"
                />
                <select
                  value={recurrence}
                  onChange={(e) => setRecurrence(e.target.value)}
                  className="flex-1 text-td-xs border-b border-td-border bg-transparent py-0.5 outline-none"
                >
                  <option value="">No repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                </select>
              </div>

              {recurrence && !dueDate && (
                <div className="text-td-xs text-td-muted">
                  Recurring — starts today
                </div>
              )}

              <SeverityControl
                value={severity}
                onChange={setSeverity}
                hint
              />

              <div className="text-td-xs text-td-faint">
                Tip: end the title with <span className="text-td-muted">#work</span> for a tag
                or <span className="text-td-muted">#4</span> for severity.
              </div>

              {/* Subtasks / Checklist */}
              <div>
                <label className="text-td-xs text-td-muted">Checklist</label>
                {subtasks.length > 0 && (
                  <div className="mt-1 space-y-1">
                    {subtasks.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={item.done}
                          onChange={() => {
                            const updated = [...subtasks];
                            updated[idx] = { ...updated[idx], done: !updated[idx].done };
                            setSubtasks(updated);
                          }}
                          className="h-3 w-3 accent-current flex-shrink-0"
                        />
                        <span className={`text-td-xs flex-1 ${item.done ? 'line-through text-td-faint' : 'text-td-text'}`}>
                          {item.text}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSubtasks(subtasks.filter((_, i) => i !== idx))}
                          className="text-td-faint hover:text-td-text"
                        >
                          <FontAwesomeIcon icon={faTimes} className="h-2 w-2" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <input
                  type="text"
                  value={newSubtaskInput}
                  onChange={(e) => setNewSubtaskInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      const text = newSubtaskInput.trim();
                      if (text) {
                        setSubtasks([...subtasks, { text, done: false }]);
                        setNewSubtaskInput("");
                      }
                    }
                  }}
                  placeholder="Add item (enter)"
                  className="w-full text-td-xs border-b border-td-border bg-transparent py-0.5 mt-1 outline-none placeholder-td-faint"
                />
              </div>

              {/* Actions — sticky, compact row (visible on small screens without a tall chrome bar) */}
              <div
                ref={expandedFooterRef}
                className="sticky bottom-0 z-[2] -mx-2.5 px-2.5 py-1 mt-1 pb-[max(0.125rem,env(safe-area-inset-bottom))] bg-white border-t border-td-border flex justify-between items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => {
                    setIsExpanded(false);
                    setTitle("");
                    setDescription("");
                    setTags([]);
                    setDueDate("");
                    setRecurrence("");
                    setCustomTagInput("");
                    setSubtasks([]);
                    setNewSubtaskInput("");
                  }}
                  className="h-9 min-w-[3rem] px-2 text-td-xs text-td-faint hover:text-td-text flex items-center justify-center rounded active:bg-td-hover touch-manipulation"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!title.trim()}
                  className="h-9 px-3 text-td-xs font-medium text-td-text border border-td-border rounded-md bg-td-bg hover:bg-td-hover disabled:opacity-30 disabled:cursor-not-allowed touch-manipulation"
                >
                  Add
                </button>
              </div>
            </div>
          )}
      </form>
    </div>
  );
}

// Task Row Component — flat row, not a card
function TaskItem({ task, onToggleComplete, onEdit, onDelete, onQuickDateUpdate, onSetDate, onMove, moveTargets = [], workspaceTargets = [], onMoveToWorkspace, onToggleSubtask, isProcessing }) {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 0, left: 0 });
  const [submenu, setSubmenu] = useState(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const menuButtonRef = useRef(null);
  const menuRef = useRef(null);
  const { tagColors, fallbackTagColor } = useSettings();

  const parsedSubtasks = useMemo(() => {
    if (!task.subtasks) return [];
    try {
      const items = JSON.parse(task.subtasks);
      return Array.isArray(items) ? items : [];
    } catch {
      return [];
    }
  }, [task.subtasks]);

  const movableWorkspaces = useMemo(() => {
    const currentWorkspaceId = effectiveWorkspaceId(task);
    return workspaceTargets.filter(
      (workspace) => workspace.$id !== currentWorkspaceId
    );
  }, [workspaceTargets, task]);

  const hasExpandableContent = Boolean(task.description?.trim()) ||
    parsedSubtasks.length > 0 ||
    (task.tags && task.tags.length > 1);

  useEffect(() => {
    if (!isMenuOpen) return;

    const handleClickOutside = (event) => {
      if (
        menuRef.current?.contains(event.target) ||
        menuButtonRef.current?.contains(event.target)
      ) {
        return;
      }
      setIsMenuOpen(false);
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        setSubmenu(null);
      }
    };
    const handleViewportChange = () => setIsMenuOpen(false);

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('scroll', handleViewportChange, true);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('scroll', handleViewportChange, true);
    };
  }, [isMenuOpen]);

  useLayoutEffect(() => {
    if (!isMenuOpen || !menuRef.current) return;

    const rect = menuRef.current.getBoundingClientRect();
    setMenuPosition((prev) => ({
      top: Math.min(Math.max(8, prev.top), Math.max(8, window.innerHeight - rect.height - 8)),
      left: Math.min(Math.max(8, prev.left), Math.max(8, window.innerWidth - rect.width - 8)),
    }));
  }, [isMenuOpen, submenu]);

  const openMenu = (event) => {
    event?.preventDefault?.();
    event?.stopPropagation?.();

    const isContextMenu = event?.type === 'contextmenu';
    const rect = isContextMenu
      ? { right: event.clientX, bottom: event.clientY }
      : menuButtonRef.current.getBoundingClientRect();
    const width = 208;

    setMenuPosition({
      top: rect.bottom + 4,
      left: Math.min(
        Math.max(8, rect.right - width),
        Math.max(8, window.innerWidth - width - 8)
      ),
    });
    setSubmenu(null);
    setIsMenuOpen(true);
  };

  const closeMenu = () => {
    setIsMenuOpen(false);
    setSubmenu(null);
  };

  const handleContentClick = () => {
    if (!hasExpandableContent) return;
    setIsExpanded((prev) => !prev);
  };

  const handleContentKeyDown = (e) => {
    if (!hasExpandableContent) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsExpanded((prev) => !prev);
    }
  };

  const isOverdue = task.dueDate && (() => {
    const dueDate = parseDueDateToLocal(task.dueDate);
    if (!dueDate) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return dueDate < today;
  })() && !task.completed;

  const handleDragStart = (e) => {
    e.dataTransfer.setData('text/plain', JSON.stringify({
      taskId: task.$id,
      sourceColumn: task.dueDate || 'unscheduled'
    }));
    e.dataTransfer.effectAllowed = 'move';
    e.currentTarget.style.opacity = '0.4';
  };

  const handleDragEnd = (e) => {
    e.currentTarget.style.opacity = '1';
  };

  const severity = normalizeSeverity(task.severity);
  const rowBackground = getTaskBackgroundColor(task, tagColors, fallbackTagColor);

  const subtaskCount = parsedSubtasks.length;
  const subtaskDone = parsedSubtasks.filter((item) => item.done).length;
  const subtaskPercent = subtaskCount > 0 ? Math.round((subtaskDone / subtaskCount) * 100) : 0;

  const dueDate = parseDueDateToLocal(task.dueDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  const isToday = Boolean(dueDate && dueDate.getTime() === today.getTime());
  const isTomorrow = Boolean(dueDate && dueDate.getTime() === tomorrow.getTime());

  const dateLabel = (() => {
    if (!dueDate) return '';
    const monthDay = dueDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    if (isToday) return `Today, ${monthDay}`;
    if (isTomorrow) return `Tomorrow, ${monthDay}`;
    return monthDay;
  })();

  const linkChips = useMemo(() => {
    const urls = new Set(
      (`${task.title || ''} ${task.description || ''}`.match(/https?:\/\/[^\s]+/g) || [])
    );

    return Array.from(urls)
      .slice(0, 3)
      .map((url) => {
        try {
          return { url, domain: new URL(url).hostname.replace(/^www\./, '') };
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  }, [task.title, task.description]);

  return (
    <div
      draggable={!task.completed}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onContextMenu={openMenu}
      data-severity={severity}
      style={{ backgroundColor: rowBackground }}
      className={`task-card group flex items-start gap-2.5 rounded-[10px] border border-td-border p-3 transition-shadow duration-150 ${
        !task.completed ? 'cursor-move' : 'cursor-default'
      } ${isOverdue ? 'border-l-[3px] border-l-red-500' : ''}`}
    >
      {/* Checkbox — 18px visual, wider hit area, 3:1+ non-text contrast */}
      <button
        type="button"
        onClick={() => onToggleComplete(task.$id)}
        disabled={isProcessing}
        role="checkbox"
        aria-checked={task.completed}
        aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}
        className={`relative mt-0.5 flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full border-[1.5px] transition-colors duration-150 after:absolute after:-inset-2 after:content-[''] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-td-text ${
          isProcessing
            ? 'cursor-not-allowed border-td-muted bg-white opacity-60'
            : task.completed
              ? 'border-td-text bg-td-text'
              : 'border-td-text bg-white'
        }`}
      >
        {task.completed && (
          <FontAwesomeIcon icon={faCheck} className="h-2.5 w-2.5 text-white" />
        )}
      </button>

      {/* Main content — tap/click to expand description & checklist */}
      <div
        className={`min-w-0 flex-1 outline-none ${hasExpandableContent ? 'cursor-pointer' : ''}`}
        onClick={handleContentClick}
        onKeyDown={handleContentKeyDown}
        role={hasExpandableContent ? 'button' : undefined}
        tabIndex={hasExpandableContent ? 0 : undefined}
        aria-expanded={hasExpandableContent ? isExpanded : undefined}
        aria-label={hasExpandableContent ? (isExpanded ? 'Collapse task details' : 'Expand task details') : undefined}
      >
        <p
          className={`text-[14px] font-medium leading-snug md:text-[15px] ${
            task.completed ? 'line-through text-td-muted' : 'text-td-text'
          } ${isExpanded ? 'break-words' : 'line-clamp-3 break-words'}`}
        >
          {task.title}
        </p>

        {(task.dueDate || task.recurrence || (task.tags && task.tags.length > 0)) && (
          <div className={`mt-2 flex items-center gap-1.5 ${isExpanded ? 'flex-wrap' : 'flex-nowrap overflow-hidden'}`}>
            {task.dueDate && (
              <span
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium ${
                  isOverdue
                    ? 'border-red-200 bg-red-50 text-red-600'
                    : 'border-td-border bg-white/70 text-td-muted'
                }`}
              >
                <FontAwesomeIcon
                  icon={isOverdue ? faClock : faCalendarAlt}
                  className="h-2.5 w-2.5"
                  aria-hidden
                />
                <span className="whitespace-nowrap">{dateLabel}</span>
              </span>
            )}

            {task.recurrence && (() => {
              const recurrenceLabel = RECURRENCE_LABELS[task.recurrence] || task.recurrence;
              const recurrenceIndicator = getRecurrenceIndicator(task.recurrence);
              return (
                <span
                  title={`Recurring (${recurrenceLabel})`}
                  aria-label={`Recurring ${recurrenceLabel}`}
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-td-border bg-white/70 px-1.5 py-1 text-[10px] font-semibold uppercase text-td-muted"
                >
                  <FontAwesomeIcon icon={faSync} className="h-2 w-2" aria-hidden />
                  {recurrenceIndicator && <span aria-hidden>{recurrenceIndicator}</span>}
                </span>
              );
            })()}

            {!isExpanded && task.tags && task.tags.length > 0 && (() => {
              const firstTag = task.tags[0];
              const tagColor = normalizePaletteColor(tagColors[firstTag]);
              return (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md border border-td-border bg-white/70 px-2 py-1 text-[11px] font-medium text-td-muted">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tagColor || '#9ca3af' }}
                    aria-hidden
                  />
                  <span className="truncate">{firstTag}</span>
                  {task.tags.length > 1 && (
                    <span className="shrink-0 text-td-muted">+{task.tags.length - 1}</span>
                  )}
                </span>
              );
            })()}

            {isExpanded && task.tags && task.tags.map((tag) => {
              const tagColor = normalizePaletteColor(tagColors[tag]);
              return (
                <span
                  key={tag}
                  className="inline-flex items-center gap-1 rounded-md border border-td-border bg-white/70 px-2 py-1 text-[11px] font-medium text-td-muted"
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: tagColor || '#9ca3af' }}
                    aria-hidden
                  />
                  {tag}
                </span>
              );
            })}
          </div>
        )}

        {subtaskCount > 0 && (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-td-muted">
            <FontAwesomeIcon icon={faListCheck} className="h-3 w-3 shrink-0" aria-hidden />
            <div className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-td-border">
              <div
                className="h-full rounded-full bg-td-text transition-all"
                style={{ width: `${subtaskPercent}%` }}
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={subtaskCount}
                aria-valuenow={subtaskDone}
                aria-label={`${subtaskDone} of ${subtaskCount} subtasks complete`}
              />
            </div>
            <span className="whitespace-nowrap tabular-nums">
              {subtaskDone}/{subtaskCount} subtasks
            </span>
          </div>
        )}

        {task.description && (
          <div
            className={`mt-2 text-[12px] text-td-muted ${
              isExpanded ? 'whitespace-pre-wrap break-words' : 'truncate'
            }`}
          >
            {renderTextWithLinks(task.description)}
          </div>
        )}

        {linkChips.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {linkChips.map(({ url, domain }) => (
              <a
                key={url}
                href={url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 rounded-md border border-td-border bg-white/80 px-2 py-1 text-[11px] font-medium text-td-muted hover:text-td-text"
              >
                <FontAwesomeIcon icon={faLink} className="h-2.5 w-2.5" aria-hidden />
                {domain}
                <FontAwesomeIcon icon={faExternalLinkAlt} className="h-2 w-2 text-td-faint" aria-hidden />
              </a>
            ))}
          </div>
        )}

        {isExpanded && subtaskCount > 0 && onToggleSubtask && (
          <ul className="mt-2 list-none space-y-1.5" onClick={(e) => e.stopPropagation()}>
            {parsedSubtasks.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <button
                  type="button"
                  disabled={task.completed || isProcessing}
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleSubtask(task.$id, idx);
                  }}
                  className={`mt-0.5 flex h-3.5 w-3.5 flex-shrink-0 items-center justify-center rounded-sm border ${
                    task.completed || isProcessing
                      ? 'cursor-not-allowed border-td-border opacity-50'
                      : 'border-td-border-strong hover:border-td-text'
                  } ${item.done ? 'border-td-muted bg-td-muted' : ''}`}
                  aria-label={item.done ? `Mark "${item.text}" not done` : `Mark "${item.text}" done`}
                >
                  {item.done && <FontAwesomeIcon icon={faCheck} className="h-2 w-2 text-white" />}
                </button>
                <span
                  className={`flex-1 pt-0.5 text-[12px] ${
                    item.done ? 'line-through text-td-faint' : 'text-td-text'
                  }`}
                >
                  {item.text}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Unified action menu — portaled so it never clips */}
      <div className="relative flex-shrink-0" ref={menuButtonRef}>
        <button
          type="button"
          onClick={isMenuOpen ? closeMenu : openMenu}
          aria-label={`Actions for ${task.title}`}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          className="flex h-8 w-8 items-center justify-center rounded-md text-td-faint hover:bg-td-hover hover:text-td-text"
        >
          <FontAwesomeIcon icon={faEllipsisV} className="h-3.5 w-3.5" />
        </button>

        {isMenuOpen && createPortal(
          <div
            ref={menuRef}
            role="menu"
            aria-label={`Actions for ${task.title}`}
            className="task-popover fixed z-[1200] overflow-y-auto rounded-lg border border-td-border bg-white py-1"
            style={{
              top: menuPosition.top,
              left: menuPosition.left,
              width: 208,
              maxHeight: 'calc(100vh - 16px)',
            }}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => { onEdit(task); closeMenu(); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faEdit} className="h-3 w-3 text-td-muted" />
              Edit
            </button>

            {moveTargets.length > 0 && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={submenu === 'move'}
                  onClick={() => setSubmenu(submenu === 'move' ? null : 'move')}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                >
                  <FontAwesomeIcon icon={faArrowRight} className="h-3 w-3 text-td-muted" />
                  <span className="flex-1">Move to</span>
                  <FontAwesomeIcon
                    icon={faChevronRight}
                    className={`h-2.5 w-2.5 text-td-faint transition-transform ${submenu === 'move' ? 'rotate-90' : ''}`}
                  />
                </button>
                {submenu === 'move' && (
                  <div className="border-t border-td-border py-1">
                    {moveTargets.map((target) => (
                      <button
                        key={target.key}
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          if (onMove) await onMove(task.$id, target.key, target.targetDate, target.column);
                          closeMenu();
                        }}
                        className="flex w-full items-center px-8 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                      >
                        {target.title}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            {movableWorkspaces.length > 0 && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  aria-expanded={submenu === 'workspace'}
                  onClick={() => setSubmenu(submenu === 'workspace' ? null : 'workspace')}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                >
                  <FontAwesomeIcon icon={faFolder} className="h-3 w-3 text-td-muted" />
                  <span className="flex-1">Workspace</span>
                  <FontAwesomeIcon
                    icon={faChevronRight}
                    className={`h-2.5 w-2.5 text-td-faint transition-transform ${submenu === 'workspace' ? 'rotate-90' : ''}`}
                  />
                </button>
                {submenu === 'workspace' && (
                  <div className="border-t border-td-border py-1">
                    {movableWorkspaces.map((target) => (
                      <button
                        key={target.$id}
                        type="button"
                        role="menuitem"
                        onClick={async () => {
                          if (onMoveToWorkspace) {
                            await onMoveToWorkspace(task.$id, target.$id);
                          }
                          closeMenu();
                        }}
                        className="flex w-full items-center gap-2 px-8 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: target.color || '#6b7280' }}
                          aria-hidden
                        />
                        <span className="truncate">{target.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}

            <button
              type="button"
              role="menuitem"
              aria-expanded={submenu === 'date'}
              onClick={() => setSubmenu(submenu === 'date' ? null : 'date')}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
            >
              <FontAwesomeIcon icon={faCalendarAlt} className="h-3 w-3 text-td-muted" />
              <span className="flex-1">Due Date</span>
              <FontAwesomeIcon
                icon={faChevronRight}
                className={`h-2.5 w-2.5 text-td-faint transition-transform ${submenu === 'date' ? 'rotate-90' : ''}`}
              />
            </button>
            {submenu === 'date' && (
              <div className="border-t border-td-border py-1">
                {[
                  { label: 'Today', key: 'today' },
                  { label: 'Tomorrow', key: 'tomorrow' },
                  { label: '+7d', key: 'week' },
                  { label: '+30d', key: 'month' },
                ].map(({ label, key }) => (
                  <button
                    key={key}
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      await onQuickDateUpdate(task.$id, key);
                      closeMenu();
                    }}
                    className="flex w-full items-center px-8 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                  >
                    {label}
                  </button>
                ))}
                <div className="px-3 pb-2 pt-1">
                  <label
                    htmlFor={`task-date-${task.$id}`}
                    className="mb-1 block text-[10px] uppercase tracking-wider text-td-faint"
                  >
                    Pick a date
                  </label>
                  <input
                    id={`task-date-${task.$id}`}
                    type="date"
                    defaultValue={task.dueDate ? task.dueDate.split('T')[0] : ''}
                    onChange={async (event) => {
                      if (!event.target.value) return;
                      if (onSetDate) await onSetDate(task.$id, event.target.value);
                      closeMenu();
                    }}
                    className="w-full rounded-md border border-td-border bg-white px-2 py-1.5 text-td-xs text-td-text focus:outline-none"
                  />
                </div>
              </div>
            )}

            <div className="my-1 border-t border-td-border" />

            <button
              type="button"
              role="menuitem"
              onClick={() => { onDelete(task.$id); closeMenu(); }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-red-600 hover:bg-red-50"
            >
              <FontAwesomeIcon icon={faTrash} className="h-3 w-3" />
              Delete
            </button>
          </div>,
          document.body
        )}
      </div>
    </div>
  );
}

// Timeline Column Component — card-based column
function TimelineColumn({
  title,
  subtitle,
  tasks,
  onAddTask,
  type,
  targetDate,
  column = null,
  isToday = false,
  isOverdue = false,
  boardLayout = 'row',
  processingTasks,
  hideMobileHeader = false,
  onTaskDrop,
  hideCompleted = false,
  onToggleHideCompleted,
  moveTargets = [],
  suggestedTags = PREDEFINED_TAGS,
  ...taskActions
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [isColumnMenuOpen, setIsColumnMenuOpen] = useState(false);
  const addInputRef = useRef(null);
  const columnMenuRef = useRef(null);

  useEffect(() => {
    if (!isColumnMenuOpen) return;

    const handleClickOutside = (event) => {
      if (!columnMenuRef.current?.contains(event.target)) {
        setIsColumnMenuOpen(false);
      }
    };
    const handleEscape = (event) => {
      if (event.key === 'Escape') setIsColumnMenuOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isColumnMenuOpen]);

  const handleAddTask = async (taskData) => {
    if (type === 'unscheduled') {
      return await onAddTask(taskData);
    }
    return await onAddTask(taskData, targetDate);
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setIsDragOver(true);
  };

  const handleDragLeave = (e) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX;
    const y = e.clientY;
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) {
      setIsDragOver(false);
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setIsDragOver(false);
    try {
      const data = JSON.parse(e.dataTransfer.getData('text/plain'));
      const { taskId } = data;
      if (onTaskDrop) {
        await onTaskDrop(taskId, type, targetDate, column);
      }
    } catch (error) {
      console.error('Error handling drop:', error);
    }
  };

  const bucket = column?.bucket || type;
  const columnIcon = isOverdue
    ? faExclamationCircle
    : bucket === 'today'
      ? faCalendarDay
      : bucket === 'tomorrow'
        ? faCalendarPlus
        : bucket === 'dayAfterTomorrow'
          ? faCalendarAlt
          : bucket === 'unscheduled'
            ? faInbox
            : bucket === 'remainingWeek' || bucket === 'future' || bucket === 'nextWeek'
              ? faCalendarWeek
              : bucket === 'overdue'
                ? faExclamationCircle
                : column?.done
                  ? faCheck
                  : column?.mode === BOARD_MODES.STATUS
                    ? faListCheck
                    : faTag;

  return (
    <div
      className={`flex h-full min-h-0 w-full min-w-0 flex-col rounded-xl border border-td-faint/60 bg-td-bg transition-colors ${
        boardLayout === 'grid'
          ? 'lg:w-full lg:min-w-0 lg:max-w-none'
          : 'lg:w-auto lg:flex-1 lg:min-w-[210px] lg:max-w-[300px]'
      } ${
        isDragOver ? 'border-td-border-strong bg-td-hover' : ''
      }`}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Column Header */}
      {!hideMobileHeader && (
        <div className="flex shrink-0 items-start justify-between gap-2 border-b border-td-border px-3 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <FontAwesomeIcon
                icon={columnIcon}
                className={`h-3 w-3 ${isOverdue ? 'text-red-500' : 'text-td-muted'}`}
                aria-hidden
              />
              <h3 className="truncate text-[11px] font-semibold uppercase tracking-wider text-td-text">
                {title}
              </h3>
              <span className="rounded-full bg-td-hover px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-td-muted">
                {tasks.length}
              </span>
            </div>
            {subtitle && <p className="mt-0.5 truncate text-[10px] text-td-faint">{subtitle}</p>}
          </div>

          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => addInputRef.current?.focus()}
              aria-label={`Add task to ${title}`}
              className="flex h-7 w-7 items-center justify-center rounded-md text-td-muted hover:bg-td-hover hover:text-td-text"
            >
              <FontAwesomeIcon icon={faPlus} className="h-3 w-3" />
            </button>
            <div className="relative" ref={columnMenuRef}>
              <button
                type="button"
                onClick={() => setIsColumnMenuOpen(!isColumnMenuOpen)}
                aria-label={`${title} column options`}
                aria-haspopup="menu"
                aria-expanded={isColumnMenuOpen}
                className="flex h-7 w-7 items-center justify-center rounded-md text-td-faint hover:bg-td-hover hover:text-td-text"
              >
                <FontAwesomeIcon icon={faEllipsisV} className="h-3 w-3" />
              </button>
              {isColumnMenuOpen && (
                <div
                  role="menu"
                  aria-label={`${title} column options`}
                  className="task-popover absolute right-0 top-full z-30 mt-1 w-48 rounded-lg border border-td-border bg-white py-1"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsColumnMenuOpen(false);
                      addInputRef.current?.focus();
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                  >
                    <FontAwesomeIcon icon={faPlus} className="h-3 w-3 text-td-muted" />
                    Add task
                  </button>
                  {onToggleHideCompleted && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsColumnMenuOpen(false);
                        onToggleHideCompleted();
                      }}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left text-td-sm text-td-text hover:bg-td-hover"
                    >
                      <FontAwesomeIcon icon={hideCompleted ? faEye : faEyeSlash} className="h-3 w-3 text-td-muted" />
                      {hideCompleted ? 'Show completed' : 'Hide completed'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Content — flex-1 + min-h-0: single column scroll inside viewport (mobile + desktop) */}
      <div className={`flex-1 min-h-0 overflow-y-auto overscroll-y-contain ${hideMobileHeader ? 'pt-1' : ''}`}>
        {/* Inline Add */}
        <QuickAddTask
          onAdd={handleAddTask}
          placeholder="Add a task…"
          inputRef={addInputRef}
          suggestedTags={suggestedTags}
        />

        <div className="space-y-2.5 px-3 pb-3 pt-2.5">
          {/* Task List */}
          <div className="space-y-2.5">
            {tasks.map((task) => (
              <TaskItem
                key={task.$id}
                task={task}
                isProcessing={processingTasks?.has(task.$id)}
                onMove={onTaskDrop}
                moveTargets={moveTargets}
                {...taskActions}
              />
            ))}
          </div>

          {tasks.length === 0 && (
            <div className="rounded-lg border border-dashed border-td-border px-3 py-8 text-center text-td-xs text-td-faint">
              No tasks
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function Ideas() {
  const user = useUser();
  const ideas = useIdeas();
  const dates = useDates();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const isMobileNav = useMobileNav();
  const isDesktopBoard = useDesktopBoard();
  const boardLayout = useSettings((state) => state.boardLayout);

  const workspaces = useWorkspaces((state) => state.workspaces);
  const activeWorkspaceId = useWorkspaces((state) => state.activeWorkspaceId);
  const setActiveWorkspace = useWorkspaces((state) => state.setActiveWorkspace);
  const getCreationWorkspaceId = useWorkspaces((state) => state.getCreationWorkspaceId);

  const effectiveActiveWorkspaceId =
    activeWorkspaceId ||
    (user.current?.$id
      ? personalWorkspaceId(user.current.$id)
      : getCreationWorkspaceId());

  const isAllWorkspaces = effectiveActiveWorkspaceId === ALL_WORKSPACES_ID;
  const activeWorkspace = useMemo(
    () => workspaces.find((workspace) => workspace.$id === effectiveActiveWorkspaceId) || null,
    [workspaces, effectiveActiveWorkspaceId]
  );
  const boardConfig = useMemo(
    () => (isAllWorkspaces
      ? getPresetConfig('schedule')
      : resolveBoardConfig(activeWorkspace)),
    [isAllWorkspaces, activeWorkspace]
  );
  const boardMode = boardConfig.mode;

  // State
  const [isLoading, setIsLoading] = useState(true);
  const [workspaceDialog, setWorkspaceDialog] = useState(null);
  const [isManageOpen, setIsManageOpen] = useState(false);
  const [boardTarget, setBoardTarget] = useState(null);
  const [shareTarget, setShareTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [isMigrationOpen, setIsMigrationOpen] = useState(false);
  const [isAddPickerOpen, setIsAddPickerOpen] = useState(false);
  const addPickerResolverRef = useRef(null);
  const [bulkWorkspaceId, setBulkWorkspaceId] = useState(null);
  const [aiWorkspaceId, setAiWorkspaceId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [showTimezoneWarning, setShowTimezoneWarning] = useState(false);
  const [hideCompleted, setHideCompleted] = useState(true);
  const [selectedTags, setSelectedTags] = useState([]);
  const [timeFilter, setTimeFilter] = useState(null); // 'today', 'tomorrow', 'overdue', 'week', 'next_week', 'next_month'
  const [userFilter, setUserFilter] = useState(null);
  const [isShoppingList, setIsShoppingList] = useState(false);
  const [commonTag, setCommonTag] = useState("");
  const [viewMode, setViewMode] = useState('timeline'); // 'timeline', 'tags', or 'list'
  const [currentColumnIndex, setCurrentColumnIndex] = useState(0);
  const [isBulkUploadOpen, setIsBulkUploadOpen] = useState(false);
  const [isAIGenOpen, setIsAIGenOpen] = useState(false);
  const [bulkTasksInput, setBulkTasksInput] = useState("");
  const [bulkUploadMode, setBulkUploadMode] = useState('text');
  const [jsonInput, setJsonInput] = useState("");
  const [jsonParsedTasks, setJsonParsedTasks] = useState([]);
  const [jsonError, setJsonError] = useState("");
  const [jsonPromptCopied, setJsonPromptCopied] = useState(false);
  const jsonFileInputRef = useRef(null);
  const [aiBulkInput, setAiBulkInput] = useState("");
  const [aiBulkLoading, setAiBulkLoading] = useState(false);
  const [aiBulkTasks, setAiBulkTasks] = useState([]);
  const [aiBulkWarnings, setAiBulkWarnings] = useState([]);
  const [aiBulkError, setAiBulkError] = useState(null);
  const aiAbortRef = useRef(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState(null);
  const [taskToDelete, setTaskToDelete] = useState(null);
  const [isDeletingTask, setIsDeletingTask] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editWorkspaceId, setEditWorkspaceId] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editTags, setEditTags] = useState([]);
  const [editDueDate, setEditDueDate] = useState("");
  const [editRecurrence, setEditRecurrence] = useState("");
  const [editSeverity, setEditSeverity] = useState(DEFAULT_SEVERITY);
  const [editCustomTagInput, setEditCustomTagInput] = useState("");
  const [editSubtasks, setEditSubtasks] = useState([]);
  const [newSubtaskText, setNewSubtaskText] = useState("");
  const [showRecurringInfo, setShowRecurringInfo] = useState(false);
  const [showMobileTools, setShowMobileTools] = useState(false);
  const [datesBannerDismissed, setDatesBannerDismissed] = useState(false);
  
  // Debounce mechanism to prevent rapid-fire clicks
  const [processingTasks, setProcessingTasks] = useState(new Set());

  // Local calendar day key — refreshed across midnight so column dates stay current
  const [todayKey, setTodayKey] = useState(() => toLocalDateString(new Date()));
  
  // Track recent completions to prevent duplicate notifications
  const recentCompletions = useRef(new Map());
  const mobileToolsRef = useRef(null);
  const editModalRef = useRef(null);
  const editTagInputRef = useRef(null);
  const editWorkspaceMenuOpenRef = useRef(false);

  // Edit modal: Escape closes, and Tab is trapped between the dialog's controls.
  useEffect(() => {
    if (!isEditModalOpen) return undefined;

    const modal = editModalRef.current;
    modal?.focus();

    const focusableSelector =
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        // Let an open workspace listbox consume Escape first.
        if (editWorkspaceMenuOpenRef.current) return;
        event.preventDefault();
        event.stopPropagation();
        setIsEditModalOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !modal) return;

      const nodes = Array.from(modal.querySelectorAll(focusableSelector));
      if (nodes.length === 0) return;

      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('keydown', handleKeyDown, true);
      editWorkspaceMenuOpenRef.current = false;
    };
  }, [isEditModalOpen]);

  const activeFilterCount = selectedTags.length + (timeFilter ? 1 : 0) + (userFilter ? 1 : 0);

  // Tasks visible in the current workspace (or all user-facing workspaces).
  const scopedTasks = useMemo(
    () =>
      filterTasksByWorkspace(
        ideas.current,
        effectiveActiveWorkspaceId,
        workspaces
      ),
    [ideas, effectiveActiveWorkspaceId, workspaces]
  );

  const workspaceTagPool = useMemo(
    () => getWorkspaceTagPool(scopedTasks),
    [scopedTasks]
  );

  const workspaceMoveTargets = useMemo(
    () => getSelectableWorkspaces(workspaces),
    [workspaces]
  );

  // In All mode, every add action must choose a destination first. The helper
  // returns a promise so the inline add form can wait for the choice.
  const requestAddWorkspace = useCallback(() => {
    if (effectiveActiveWorkspaceId !== ALL_WORKSPACES_ID) {
      return Promise.resolve(effectiveActiveWorkspaceId);
    }
    return new Promise((resolve) => {
      addPickerResolverRef.current = resolve;
      setIsAddPickerOpen(true);
    });
  }, [effectiveActiveWorkspaceId]);

  const finishAddPicker = useCallback((workspaceId) => {
    setIsAddPickerOpen(false);
    const resolve = addPickerResolverRef.current;
    addPickerResolverRef.current = null;
    resolve?.(workspaceId || null);
  }, []);

  // Hydrate the active workspace from ?workspace=. The store is router-agnostic.
  useEffect(() => {
    const param = searchParams.get("workspace");
    if (!param || param === activeWorkspaceId) return;
    if (isSelectableWorkspaceId(param, workspaces)) {
      setActiveWorkspace(param);
    }
  }, [searchParams, workspaces, activeWorkspaceId, setActiveWorkspace]);

  const currentUser = user.current;
  const ideasHasLoaded = ideas.hasLoaded;
  const ideasInit = ideas.init;
  useEffect(() => {
    if (!currentUser) {
      navigate("/login");
      return;
    }

    let active = true;
    if (!ideasHasLoaded) {
      setIsLoading(true);
      Promise.resolve(ideasInit()).finally(() => {
        if (active) setIsLoading(false);
      });
    } else {
      setIsLoading(false);
    }

    return () => {
      active = false;
    };
  }, [navigate, currentUser, ideasHasLoaded, ideasInit]);

  // Turn due Important Dates into ordinary wish tasks. The deterministic
  // document ID + the materializer's in-flight guard make this safe under
  // StrictMode, re-renders, and multiple tabs.
  useEffect(() => {
    if (!dates.isConfigured || dates.isLoading || ideas.isLoading) return;
    if (!user.current || !dates.current?.length) return;

    const workspaceState = useWorkspaces.getState();
    const today = todayKey || formatDateOnly(new Date());

    materializeEventTasks({
      dates: dates.current,
      tasks: ideas.current,
      user: user.current,
      today,
      createTask: ideas.addAutoEventTask,
      dismissed: readDismissedEventTasks(),
      workspaceExists: (workspaceId) => {
        const workspace = workspaceState.getWorkspace(workspaceId);
        return Boolean(workspace) && !isArchivedWorkspace(workspace);
      },
    }).catch((error) => {
      console.error("Could not materialize important-date tasks:", error);
    });
  }, [dates, ideas, user, todayKey]);

  const todaysEventOccurrences = useMemo(() => {
    const parsed = parseDateOnly(todayKey);
    if (!parsed || !dates.current?.length) return [];

    return dates.current
      .map((event) => ({
        event,
        date: occurrenceDateForYear(event, parsed.y),
      }))
      .filter((item) => item.date === todayKey);
  }, [dates, todayKey]);

  useEffect(() => {
    if (!showMobileTools) return;

    const handleClickOutside = (event) => {
      if (mobileToolsRef.current && !mobileToolsRef.current.contains(event.target)) {
        setShowMobileTools(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, [showMobileTools]);

  // Check for new task URL parameter
  useEffect(() => {
    const newParam = searchParams.get('new');
    if (newParam === 'true') {
      // Could trigger new task modal or focus on quick add
    }
  }, [searchParams]);

  // Helper functions
  const triggerCelebration = () => {
    confetti({
      particleCount: 100,
      spread: 70,
      origin: { y: 0.6 },
      colors: ['#10B981', '#3B82F6', '#8B5CF6']
    });
  };

  // Check for timezone/date shift issues
  const checkForTimezoneIssues = useCallback(() => {
    if (!ideas.current || ideas.current.length === 0) return false;

    let hasIssues = false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    ideas.current.forEach(task => {
      if (task.dueDate) {
        try {
          // Check if task due date parsing creates unexpected results
          const dueDate1 = new Date(task.dueDate);
          const dueDate2 = new Date(task.dueDate + 'T00:00:00');
          
          // If the dates differ by a day, there's likely a timezone issue
          const diff = Math.abs(dueDate1.getTime() - dueDate2.getTime());
          if (diff >= 24 * 60 * 60 * 1000) { // 24 hours in milliseconds
            hasIssues = true;
          }

          // Also check for "Invalid Date" scenarios
          if (isNaN(dueDate1.getTime()) || task.dueDate.includes('Invalid')) {
            hasIssues = true;
          }
        } catch (error) {
          hasIssues = true;
        }
      }
    });

    return hasIssues;
  }, [ideas]);

  // Check for timezone issues whenever tasks change
  useEffect(() => {
    const hasIssues = checkForTimezoneIssues();
    setShowTimezoneWarning(hasIssues);
  }, [checkForTimezoneIssues]);

  // Keep todayKey current when the tab stays open past midnight
  useEffect(() => {
    const refreshTodayKey = () => {
      const nextKey = toLocalDateString(new Date());
      setTodayKey((prev) => (prev === nextKey ? prev : nextKey));
    };

    const onVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible') refreshTodayKey();
    };

    window.addEventListener('focus', onVisibilityOrFocus);
    document.addEventListener('visibilitychange', onVisibilityOrFocus);

    // Poll so an open tab crossing midnight updates columns without a refresh
    const intervalId = setInterval(refreshTodayKey, 60 * 1000);

    return () => {
      window.removeEventListener('focus', onVisibilityOrFocus);
      document.removeEventListener('visibilitychange', onVisibilityOrFocus);
      clearInterval(intervalId);
    };
  }, []);

  // Date helper functions — depends on todayKey so columns refresh after midnight
  const getDateInfo = useCallback(() => {
    const [year, month, day] = todayKey.split('-').map(Number);
    const today = new Date(year, month - 1, day);
    today.setHours(0, 0, 0, 0);

    const yesterday = new Date(today);
    yesterday.setDate(today.getDate() - 1);

    const tomorrow = new Date(today);
    tomorrow.setDate(today.getDate() + 1);

    const dayAfterTomorrow = new Date(today);
    dayAfterTomorrow.setDate(today.getDate() + 2);

    // Get remaining days of this week (after day after tomorrow)
    const remainingWeekDays = [];
    const dayOfWeek = today.getDay();
    const daysLeftInWeek = 6 - dayOfWeek; // Saturday is the end

    for (let i = 3; i <= daysLeftInWeek; i++) {
      const nextDay = new Date(today);
      nextDay.setDate(today.getDate() + i);
      remainingWeekDays.push(nextDay);
    }

    return {
      today,
      yesterday,
      tomorrow,
      dayAfterTomorrow,
      remainingWeekDays
    };
  }, [todayKey]);

  // Get unique users for filtering
  const uniqueUsers = useMemo(() => {
    return scopedTasks.reduce((acc, task) => {
      if (!acc[task.userId]) {
        acc[task.userId] = {
          id: task.userId,
          name: task.userName || (task.userId === user.current?.$id ? "You" : "Unknown User"),
        };
      }
      return acc;
    }, {});
  }, [scopedTasks, user]);

  // Get available tags
  const availableTags = useMemo(() => {
    const tagSet = new Set();
    scopedTasks.forEach(task => {
      if (task.tags) {
        task.tags.forEach(tag => tagSet.add(tag));
      }
    });
    return Array.from(tagSet).sort();
  }, [scopedTasks]);

  // Filter and organize tasks
  const filteredTasks = useMemo(() => {
    let filtered = scopedTasks;

    // Status templates show their Done column regardless of the day-board
    // hide-completed preference.
    if (boardMode !== BOARD_MODES.STATUS && hideCompleted) {
      filtered = filtered.filter(task => !task.completed);
    }

    // User filter
    if (userFilter) {
      filtered = filtered.filter(task => task.userId === userFilter);
    }

    // Time filter
    if (timeFilter) {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const tomorrow = new Date(today);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const dayAfterTomorrow = new Date(today);
      dayAfterTomorrow.setDate(dayAfterTomorrow.getDate() + 2);
      const weekEnd = new Date(today);
      weekEnd.setDate(weekEnd.getDate() + 7);
      const nextWeekStart = new Date(today);
      nextWeekStart.setDate(nextWeekStart.getDate() + 7);
      const nextWeekEnd = new Date(today);
      nextWeekEnd.setDate(nextWeekEnd.getDate() + 14);
      const nextMonthStart = new Date(today);
      nextMonthStart.setMonth(nextMonthStart.getMonth() + 1);

      filtered = filtered.filter(task => {
        const taskDate = parseDueDateToLocal(task.dueDate || task.entryDate) || new Date(0);
        
        switch (timeFilter) {
          case 'today':
            return taskDate >= today && taskDate < tomorrow;
          case 'tomorrow':
            return taskDate >= tomorrow && taskDate < dayAfterTomorrow;
          case 'overdue':
            return taskDate < today && !task.completed && task.dueDate;
          case 'week':
            return taskDate >= today && taskDate <= weekEnd;
          case 'next_week':
            return taskDate >= nextWeekStart && taskDate < nextWeekEnd;
          case 'next_month':
            return taskDate >= nextMonthStart;
          default:
            return true;
        }
      });
    }

    // Search filter
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(task => 
        task.title.toLowerCase().includes(query) ||
        task.description?.toLowerCase().includes(query) ||
        task.tags?.some(tag => tag.toLowerCase().includes(query))
      );
    }

    // Tag filter
    if (selectedTags.length > 0) {
      filtered = filtered.filter(task =>
        selectedTags.some(tag => task.tags?.includes(tag))
      );
    }

    return filtered;
  }, [scopedTasks, boardMode, hideCompleted, userFilter, timeFilter, searchQuery, selectedTags]);

  // Get date periods
  const dateInfo = useMemo(() => getDateInfo(), [getDateInfo]);

  // Get priority tags for columns (most used tags)
  const priorityTags = useMemo(() => {
    const tagCounts = {};
    scopedTasks.forEach(task => {
      if (task.tags) {
        task.tags.forEach(tag => {
          tagCounts[tag] = (tagCounts[tag] || 0) + 1;
        });
      }
    });

    // Sort by count and take top tags, exclude 'recurring' as it's system-generated
    return Object.entries(tagCounts)
      .filter(([tag]) => tag !== 'recurring')
      .sort(([, countA], [, countB]) => countB - countA)
      .slice(0, 6) // Show top 6 tags as columns
      .map(([tag]) => tag);
  }, [scopedTasks]);

  // Organize tasks by time periods
  const organizedTasks = useMemo(() => {
    if (viewMode === 'tags') {
      // Organize by tags
      const tagGroups = {
        untagged: []
      };
      
      // Initialize groups for priority tags
      priorityTags.forEach(tag => {
        tagGroups[tag] = [];
      });
      
      filteredTasks.forEach(task => {
        if (!task.tags || task.tags.length === 0) {
          tagGroups.untagged.push(task);
        } else {
          // Check if task has any of the priority tags
          const matchingTags = task.tags.filter(tag => priorityTags.includes(tag));
          
          if (matchingTags.length > 0) {
            // Add to the first matching priority tag column
            tagGroups[matchingTags[0]].push(task);
          } else {
            // Task has tags but none are in priority list
            tagGroups.untagged.push(task);
          }
        }
      });
      
      return tagGroups;
    } else {
      // Original time-based organization
      const { today, tomorrow, dayAfterTomorrow, remainingWeekDays } = dateInfo;
      
      const periods = {
        overdue: [],
        today: [],
        tomorrow: [],
        dayAfterTomorrow: [],
        remainingWeek: [],
        future: [],
        unscheduled: []
      };

      filteredTasks.forEach(task => {
        if (!task.dueDate) {
          periods.unscheduled.push(task);
          return;
        }

        const dueDate = parseDueDateToLocal(task.dueDate);
        if (!dueDate) {
          periods.unscheduled.push(task);
          return;
        }

        // Overdue tasks (all past due tasks including yesterday)
        if (dueDate < today) {
          periods.overdue.push(task);
        }
        // Today
        else if (dueDate.getTime() === today.getTime()) {
          periods.today.push(task);
        }
        // Tomorrow
        else if (dueDate.getTime() === tomorrow.getTime()) {
          periods.tomorrow.push(task);
        }
        // Day after tomorrow
        else if (dueDate.getTime() === dayAfterTomorrow.getTime()) {
          periods.dayAfterTomorrow.push(task);
        }
        // Remaining days of this week
        else if (remainingWeekDays.some(day => day.getTime() === dueDate.getTime())) {
          periods.remainingWeek.push(task);
        }
        // Future tasks beyond this week (have due dates but are in the future)
        else {
          periods.future.push(task);
        }
      });

          return periods;
     }
   }, [filteredTasks, dateInfo, viewMode, priorityTags]);

  // Get current columns for mobile navigation
  const currentColumns = useMemo(() => {
    if (viewMode === 'timeline') {
      return buildBoardColumns(filteredTasks, boardConfig, { dateInfo });
    } else if (viewMode === 'tags') {
      const columns = priorityTags.map(tag => ({
        key: tag,
        title: tag.toUpperCase(),
        subtitle: `${organizedTasks[tag]?.length || 0} tasks`,
        tasks: organizedTasks[tag] || [],
        isTag: true,
        tagName: tag
      }));
      
      columns.push({
        key: 'untagged',
        title: 'UNTAGGED',
        subtitle: 'No tags',
        tasks: organizedTasks.untagged || [],
        isTag: true
      });
      
      return columns;
    }
    return [];
  }, [viewMode, filteredTasks, boardConfig, dateInfo, organizedTasks, priorityTags]);

  // Keep the mobile column navigator in range when columns disappear.
  useEffect(() => {
    setCurrentColumnIndex((prev) =>
      Math.min(prev, Math.max(0, currentColumns.length - 1))
    );
  }, [currentColumns.length]);

  // Columns offered by the card menu's "Move to" submenu. Status columns are
  // always targets; date columns need a concrete target date (or be the
  // Unscheduled bucket). Tag columns are excluded.
  const moveTargets = useMemo(() => (
    viewMode === 'timeline'
      ? currentColumns
          .filter((column) =>
            column.mode === BOARD_MODES.STATUS ||
            column.bucket === 'unscheduled' ||
            column.targetDate instanceof Date
          )
          .map((column) => ({
            key: column.key,
            title: column.title,
            targetDate: column.targetDate,
            column: column.column,
          }))
      : []
  ), [viewMode, currentColumns]);

  // List view: one flat, date-ordered list split into scheduled vs unscheduled
  // so the unscheduled tasks have an explicit, labeled section.
  const listViewGroups = useMemo(() => {
    const sorted = filteredTasks.slice().sort((a, b) => {
      if (a.completed !== b.completed) return a.completed ? 1 : -1;
      if (a.dueDate && b.dueDate) {
        try {
          const aDate = parseDueDateToLocal(a.dueDate);
          const bDate = parseDueDateToLocal(b.dueDate);
          if (!aDate || !bDate) return 0;
          return aDate - bDate;
        } catch {
          return 0;
        }
      }
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return new Date(b.entryDate || 0) - new Date(a.entryDate || 0);
    });

    return {
      scheduled: sorted.filter((task) => Boolean(task.dueDate)),
      unscheduled: sorted.filter((task) => !task.dueDate),
    };
  }, [filteredTasks]);

  // Mobile navigation functions
  const navigateColumn = (direction) => {
    const newIndex = currentColumnIndex + direction;
    if (newIndex >= 0 && newIndex < currentColumns.length) {
      setCurrentColumnIndex(newIndex);
    }
  };

  // Swipe gesture for mobile column navigation
  const touchStartRef = useRef(null);
  const handleTouchStart = (e) => {
    touchStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  };
  const handleTouchEnd = (e) => {
    if (!touchStartRef.current) return;
    const dx = e.changedTouches[0].clientX - touchStartRef.current.x;
    const dy = e.changedTouches[0].clientY - touchStartRef.current.y;
    // Only trigger if horizontal swipe is dominant and > 50px
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      navigateColumn(dx < 0 ? 1 : -1);
    }
    touchStartRef.current = null;
  };

  // Reset column index when view mode changes
  useEffect(() => {
    setCurrentColumnIndex(0);
  }, [viewMode]);

  // Task actions
  const handleAddTask = async (taskData, targetDate = null, column = null) => {
    let dueDate = taskData.dueDate;
    
    if (targetDate instanceof Date) {
      const date = new Date(targetDate);
      dueDate = toLocalDateString(date);
    } else if (targetDate === 'today') {
      const date = new Date();
      dueDate = toLocalDateString(date);
    } else if (targetDate === 'tomorrow') {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      dueDate = toLocalDateString(date);
    }

    let workspaceId = effectiveActiveWorkspaceId;
    if (workspaceId === ALL_WORKSPACES_ID) {
      workspaceId = await requestAddWorkspace();
      if (!workspaceId) return false;
    }

    const workspaceName = workspaces.find(
      (workspace) => workspace.$id === workspaceId
    )?.name;

    const columnDefaults =
      column?.mode === BOARD_MODES.STATUS
        ? addDefaultsForColumn(column.column || column)
        : {};

    const success = await ideas.add({
      ...taskData,
      workspaceId,
      dueDate,
      completed: false,
      entryDate: new Date().toISOString(),
      userId: user.current.$id,
      userName: user.current.name,
      ...columnDefaults,
    }, { source: 'manual' });

    if (success) {
      toast.success(
        workspaceName ? `Task added to ${workspaceName}` : "Task added successfully!"
      );
    } else {
      toast.error("Failed to add task");
    }

    return success;
  };

  const handleMoveToWorkspace = async (taskId, workspaceId) => {
    const target = workspaces.find((workspace) => workspace.$id === workspaceId);
    const success = await ideas.update(
      taskId,
      { workspaceId },
      { source: "workspace-change" }
    );

    if (success) {
      toast.success(target ? `Moved to ${target.name}` : "Task moved");
    } else {
      toast.error("Failed to move task");
    }

    return success;
  };

  const handleToggleComplete = async (taskId) => {
    const task = ideas.current.find(t => t.$id === taskId);
    if (!task) return;

    // Prevent duplicate calls using state-based debouncing
    if (processingTasks.has(taskId)) return;

    const newCompletedState = !task.completed;

    // Block completion if there are unfinished subtasks
    if (newCompletedState && task.subtasks) {
      try {
        const items = JSON.parse(task.subtasks);
        const unfinished = items.filter(st => !st.done);
        if (unfinished.length > 0) {
          toast.error(`Complete all subtasks first (${unfinished.length} remaining)`, { id: `subtask-block-${taskId}` });
          return;
        }
      } catch { /* ignore parse errors */ }
    }
    
    // Mark task as processing to prevent duplicates
    setProcessingTasks(prev => new Set([...prev, taskId]));
    
    try {
      const success = await ideas.toggleComplete(taskId);

      if (success) {
        if (newCompletedState) {
          // Check if we recently showed a notification for this task
          const now = Date.now();
          const lastNotification = recentCompletions.current.get(taskId);
          
          // If we showed a notification for this task within the last 2 seconds, skip it
          if (lastNotification && (now - lastNotification) < 2000) {
            // Still need to cleanup processing state
            setProcessingTasks(prev => {
              const newSet = new Set(prev);
              newSet.delete(taskId);
              return newSet;
            });
            return;
          }
          
          // Record this notification time
          recentCompletions.current.set(taskId, now);
          
          // Clean up old entries (older than 10 seconds)
          for (const [id, time] of recentCompletions.current.entries()) {
            if (now - time > 10000) {
              recentCompletions.current.delete(id);
            }
          }
          
          // Enhanced notification for task completion
          let message = "🎉 Task completed!";
          
          // Add recurring task information if applicable
          if (task.recurrence) {
            const isBirthdayTask = task.tags?.includes('birthday') || 
                                 task.title?.toLowerCase().includes('birthday') ||
                                 task.tags?.includes('anniversary') ||
                                 task.title?.toLowerCase().includes('anniversary');
            
            const isDateSensitiveTask = isBirthdayTask || 
                                      task.tags?.includes('bills') ||
                                      task.tags?.includes('rent') ||
                                      task.tags?.includes('mortgage') ||
                                      task.title?.toLowerCase().includes('rent') ||
                                      task.title?.toLowerCase().includes('mortgage') ||
                                      task.title?.toLowerCase().includes('bill') ||
                                      task.title?.toLowerCase().includes('payment') ||
                                      task.title?.toLowerCase().includes('due');
            
            if (isDateSensitiveTask && task.dueDate) {
              try {
                const dueDate = parseDueDateToLocal(task.dueDate);
                if (!dueDate) {
                  message = "🎉 Task completed!";
                } else {
                  let nextDate;
                  
                  // Calculate next date based on recurrence pattern
                  switch (task.recurrence) {
                    case 'monthly':
                      nextDate = new Date(dueDate);
                      nextDate.setMonth(nextDate.getMonth() + 1);
                      break;
                    case 'quarterly':
                      nextDate = new Date(dueDate);
                      nextDate.setMonth(nextDate.getMonth() + 3);
                      break;
                    case 'yearly':
                    default:
                      nextDate = new Date(dueDate);
                      nextDate.setFullYear(nextDate.getFullYear() + 1);
                      break;
                  }
                  
                  const nextDateStr = nextDate.toLocaleDateString('en-US', { 
                    month: 'short', 
                    day: 'numeric', 
                    year: 'numeric' 
                  });
                  
                  if (isBirthdayTask) {
                    message = `🎂 ${task.title} completed! Next reminder: ${nextDateStr}`;
                  } else {
                    message = `💳 ${task.title} completed! Next due: ${nextDateStr}`;
                  }
                }
              } catch (error) {
                console.error('Error processing date for notification:', error);
                message = "🎉 Task completed!";
              }
            } else {
              // Regular recurring task
              const recurrenceMap = {
                'daily': 'tomorrow',
                'weekly': 'next week',
                'biweekly': 'in 2 weeks',
                'monthly': 'next month',
                'quarterly': 'in 3 months',
                'yearly': 'next year'
              };
              const nextTime = recurrenceMap[task.recurrence] || `next ${task.recurrence}`;
              message = `🔄 Task completed! Next occurrence: ${nextTime}`;
            }

            if (RECURRING_SCHEDULER_ENABLED) {
              message = "🔄 Task completed! The next occurrence will be scheduled automatically.";
            }
          }
          
          // Dismiss any existing notifications for this task pattern
          toast.dismiss(`task-complete-${taskId}`);
          toast.dismiss(`task-error-${taskId}`);
          toast.dismiss(`task-reopen-${taskId}`);
          
          toast((t) => (
            <div className="flex items-center gap-3">
              <span className="text-sm">{message}</span>
              <button
                onClick={() => {
                  toast.dismiss(t.id);
                  ideas.update(taskId, { completed: false, completedAt: null }, { source: 'undo' });
                  setTimeout(() => {
                    const toastId = `task-reopen-${taskId}`;
                    toast.success("Task reopened", { id: toastId, duration: 2000 });
                    setTimeout(() => toast.dismiss(toastId), 2000);
                  }, 100);
                }}
                className="text-sm font-bold underline whitespace-nowrap"
              >
                Undo
              </button>
            </div>
          ), {
            id: `task-complete-${taskId}`,
            duration: 5000,
            style: toastConfig.success.style,
          });
          triggerCelebration();
        } else {
          toast.success("Task reopened", {
            id: `task-reopen-${taskId}`,
            duration: 2000,
          });
        }
      } else {
        toast.error("Failed to update task", {
          id: `task-error-${taskId}`,
          ...toastConfig.error,
        });
      }
    } catch (error) {
      console.error('Error toggling task completion:', error);
      toast.error("Failed to update task", {
        id: `task-error-${taskId}`,
        ...toastConfig.error,
      });
    } finally {
      // Always remove task from processing set
      setProcessingTasks(prev => {
        const newSet = new Set(prev);
        newSet.delete(taskId);
        return newSet;
      });
    }
  };

  const handleToggleSubtask = async (taskId, index) => {
    const task = ideas.current.find((t) => t.$id === taskId);
    if (!task?.subtasks) return;
    let items;
    try {
      items = JSON.parse(task.subtasks);
    } catch {
      return;
    }
    if (!Array.isArray(items) || index < 0 || index >= items.length) return;
    const next = items.map((st, i) =>
      (i === index ? { ...st, done: !st.done } : st)
    );
    const success = await ideas.update(taskId, { subtasks: JSON.stringify(next) }, { source: 'task-item-subtask' });
    if (!success) {
      toast.error('Failed to update checklist', { duration: 2500 });
    }
  };

  const handleEditTask = (task) => {
    setEditingTask(task);
    setEditTitle(task.title);
    setEditWorkspaceId(effectiveWorkspaceId(task));
    setEditDescription(task.description || "");
    setEditTags(task.tags || []);
    setEditDueDate(task.dueDate ? task.dueDate.split('T')[0] : "");
    setEditRecurrence(task.recurrence || "");
    setEditSeverity(normalizeSeverity(task.severity));
    setEditCustomTagInput("");
    setEditSubtasks(task.subtasks ? JSON.parse(task.subtasks) : []);
    setNewSubtaskText("");
    setIsEditModalOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!editingTask || !editTitle.trim()) return;

    // Apply any trailing "#tag" / "#4" typed into the title.
    const parsedTitle = extractTrailingTags(editTitle);
    const finalTitle = parsedTitle.title || editTitle.trim();
    const finalTags = mergeTags(editTags, parsedTitle.tags);
    const finalSeverity =
      parsedTitle.severity != null ? parsedTitle.severity : editSeverity;

    // Auto-assign today's date to recurring tasks if no due date is set
    let finalEditDueDate = editDueDate || null;
    if (!finalEditDueDate && editRecurrence) {
      finalEditDueDate = toLocalDateString(new Date());
    }

    const updates = {
      title: finalTitle,
      description: editDescription.trim(),
      tags: finalTags,
      dueDate: finalEditDueDate,
      recurrence: editRecurrence || null,
      severity: finalSeverity,
      subtasks: editSubtasks.length > 0 ? JSON.stringify(editSubtasks) : null,
    };

    const currentWorkspaceId = effectiveWorkspaceId(editingTask);
    if (editWorkspaceId && editWorkspaceId !== currentWorkspaceId) {
      updates.workspaceId = editWorkspaceId;
    }

    const success = await ideas.update(editingTask.$id, updates, { source: 'edit-modal' });

    if (success) {
      toast.success("Task updated successfully!");
      setIsEditModalOpen(false);
    } else {
      toast.error("Failed to update task");
    }
  };

  const handleDeleteTask = (taskId) => {
    const task = ideas.current.find((item) => item.$id === taskId);
    if (!task) return;
    setIsDeletingTask(false);
    setTaskToDelete(task);
  };

  const handleConfirmDeleteTask = async () => {
    if (!taskToDelete) return;

    setIsDeletingTask(true);
    const success = await ideas.remove(taskToDelete.$id, { source: 'manual-delete' });
    setIsDeletingTask(false);

    if (success) {
      // A deleted auto-generated wish task must not reappear on the next
      // Tasks-page load; remember the occurrence on this device.
      if (taskToDelete.eventId && taskToDelete.eventOccurrence) {
        dismissEventTask(taskToDelete.eventId, taskToDelete.eventOccurrence);
      }
      toast.success("Task deleted successfully!");
      setTaskToDelete(null);
    } else {
      toast.error("Failed to delete task");
    }
  };

  const handleQuickDateUpdate = async (taskId, dateType) => {
    const task = ideas.current.find(t => t.$id === taskId);
    if (!task) return;

    let dueDate = new Date();
    
    if (dateType === 'today') {
      // Keep current date
    } else if (dateType === 'tomorrow') {
      dueDate.setDate(dueDate.getDate() + 1);
    } else if (dateType === 'week') {
      dueDate.setDate(dueDate.getDate() + 7);
    } else if (dateType === 'month') {
      dueDate.setMonth(dueDate.getMonth() + 1);
    } else if (dateType === 'weekend') {
      const daysUntilSaturday = (6 - dueDate.getDay() + 7) % 7;
      dueDate.setDate(dueDate.getDate() + daysUntilSaturday);
    }

    const success = await ideas.update(taskId, {
      dueDate: toLocalDateString(dueDate)
    }, { source: 'quick-date', dateType });

    if (success) {
      const messageMap = {
        'today': 'today',
        'tomorrow': 'tomorrow',
        'week': 'in a week',
        'month': 'in a month',
        'weekend': 'this weekend'
      };
      toast.success(`Due date updated to ${messageMap[dateType] || dateType}`);
    } else {
      toast.error("Failed to update due date");
    }
  };

  const handleSetTaskDate = async (taskId, dateStr) => {
    if (!dateStr) return;

    const success = await ideas.update(taskId, {
      dueDate: dateStr
    }, { source: 'quick-date', dateType: 'custom' });

    if (success) {
      toast.success('Due date updated');
    } else {
      toast.error('Failed to update due date');
    }
  };

  const handleTaskDrop = async (taskId, columnType, targetDate, columnDescriptor = null) => {
    const task = ideas.current.find(t => t.$id === taskId);
    if (!task) {
      console.error('Task not found:', taskId);
      return;
    }

    const boardColumn = currentColumns.find((column) => column.key === columnType);
    const descriptor = columnDescriptor || boardColumn?.column;
    if (!descriptor) return;

    // Moving to Done is completion: reuse the checkbox path so subtask gating,
    // toasts, celebration, and recurring-task handling stay in one place.
    if (descriptor.done) {
      if (!task.completed) {
        await handleToggleComplete(taskId);
      }
      return;
    }

    const patch = movePatchForColumn(descriptor, { dateInfo });
    if (!patch) return;

    if (descriptor.mode === BOARD_MODES.STATUS) {
      if (!task.completed && task.status === descriptor.status) return;
    } else {
      const currentDatePart = task.dueDate ? task.dueDate.split('T')[0] : null;
      // Don't update if the calendar day is the same (normalize ISO vs YYYY-MM-DD)
      if (currentDatePart === patch.dueDate) return;
    }

    const success = await ideas.update(taskId, patch, {
      source: 'drag-drop',
      columnType,
    });

    if (success) {
      const label = boardColumn?.column?.label || boardColumn?.title || columnType;
      toast.success(`Task moved to ${String(label).toLowerCase()}!`);
    } else {
      toast.error("Failed to move task");
    }
  };

  const handleCustomTagAdd = (e, isEdit = false) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const input = isEdit ? editCustomTagInput : '';
      const tag = input.trim().toLowerCase();
      if (tag) {
        if (isEdit) {
          if (!editTags.includes(tag)) {
            setEditTags([...editTags, tag]);
          }
          setEditCustomTagInput("");
        }
      }
    }
  };

  // Bulk upload functionality
  const [showBulkSyntaxHelp, setShowBulkSyntaxHelp] = useState(false);
  const [bulkSuggestions, setBulkSuggestions] = useState([]);
  const [bulkSuggestionIndex, setBulkSuggestionIndex] = useState(0);
  const [bulkTrigger, setBulkTrigger] = useState(null); // { type: ':' | '@', start: number, query: '' }
  const bulkTextareaRef = useRef(null);

  const DATE_SUGGESTIONS = [
    { label: ':today', desc: 'Today' },
    { label: ':tomorrow', desc: 'Tomorrow' },
    { label: ':monday', desc: 'Next Monday' },
    { label: ':tuesday', desc: 'Next Tuesday' },
    { label: ':wednesday', desc: 'Next Wednesday' },
    { label: ':thursday', desc: 'Next Thursday' },
    { label: ':friday', desc: 'Next Friday' },
    { label: ':saturday', desc: 'Next Saturday' },
    { label: ':sunday', desc: 'Next Sunday' },
    { label: ':+1d', desc: 'In 1 day' },
    { label: ':+3d', desc: 'In 3 days' },
    { label: ':+7d', desc: 'In 7 days' },
    { label: ':+1w', desc: 'In 1 week' },
    { label: ':+2w', desc: 'In 2 weeks' },
    { label: ':+1m', desc: 'In 1 month' },
    { label: ':+3m', desc: 'In 3 months' },
    { label: ':jan', desc: 'January' },
    { label: ':feb', desc: 'February' },
    { label: ':mar', desc: 'March' },
    { label: ':apr', desc: 'April' },
    { label: ':may', desc: 'May' },
    { label: ':jun', desc: 'June' },
    { label: ':jul', desc: 'July' },
    { label: ':aug', desc: 'August' },
    { label: ':sep', desc: 'September' },
    { label: ':oct', desc: 'October' },
    { label: ':nov', desc: 'November' },
    { label: ':dec', desc: 'December' },
  ];

  const RECURRENCE_SUGGESTIONS = [
    { label: '@daily', desc: 'Every day' },
    { label: '@weekly', desc: 'Every week' },
    { label: '@biweekly', desc: 'Every 2 weeks' },
    { label: '@monthly', desc: 'Every month' },
    { label: '@quarterly', desc: 'Every 3 months' },
    { label: '@yearly', desc: 'Every year' },
  ];

  const handleBulkInputChange = (e) => {
    const value = e.target.value;
    const cursor = e.target.selectionStart;
    setBulkTasksInput(value);

    // Find the trigger token being typed at cursor
    const textBeforeCursor = value.slice(0, cursor);
    // Look for : or @ not preceded by a non-space char (so it's the start of a token)
    const triggerMatch = textBeforeCursor.match(/(?:^|[\s])([:|@])([\w+]*)$/);

    if (triggerMatch) {
      const type = triggerMatch[1];
      const query = triggerMatch[2].toLowerCase();
      const start = cursor - triggerMatch[2].length - 1; // position of : or @

      const pool = type === ':' ? DATE_SUGGESTIONS : RECURRENCE_SUGGESTIONS;
      const filtered = pool.filter(s =>
        s.label.slice(1).toLowerCase().startsWith(query)
      );

      if (filtered.length > 0) {
        setBulkTrigger({ type, start, query });
        setBulkSuggestions(filtered);
        setBulkSuggestionIndex(0);
        return;
      }
    }

    setBulkTrigger(null);
    setBulkSuggestions([]);
  };

  const insertSuggestion = (suggestion) => {
    if (!bulkTrigger || !bulkTextareaRef.current) return;
    const ta = bulkTextareaRef.current;
    const before = bulkTasksInput.slice(0, bulkTrigger.start);
    const after = bulkTasksInput.slice(bulkTrigger.start + 1 + bulkTrigger.query.length);
    const newValue = before + suggestion.label + ' ' + after;
    setBulkTasksInput(newValue);
    setBulkTrigger(null);
    setBulkSuggestions([]);

    // Restore focus and cursor position
    const newCursor = before.length + suggestion.label.length + 1;
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(newCursor, newCursor);
    });
  };

  const handleBulkKeyDown = (e) => {
    if (bulkSuggestions.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setBulkSuggestionIndex(i => (i + 1) % bulkSuggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setBulkSuggestionIndex(i => (i - 1 + bulkSuggestions.length) % bulkSuggestions.length);
    } else if (e.key === 'Enter' || e.key === 'Tab') {
      e.preventDefault();
      insertSuggestion(bulkSuggestions[bulkSuggestionIndex]);
    } else if (e.key === 'Escape') {
      setBulkTrigger(null);
      setBulkSuggestions([]);
    }
  };

  const MONTH_MAP = {
    jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
    jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11
  };

  const DAY_MAP = {
    sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2,
    wednesday: 3, wed: 3, thursday: 4, thu: 4, friday: 5, fri: 5,
    saturday: 6, sat: 6
  };

  const parseBulkLine = (line) => {
    let remaining = line;
    let dueDate = null;
    let recurrence = null;
    let description = "";
    let severity = null;

    // 1. Extract description (-- at the end)
    const descMatch = remaining.match(/\s--\s(.+)$/);
    if (descMatch) {
      description = descMatch[1].trim();
      remaining = remaining.slice(0, descMatch.index);
    }

    // 2. Extract recurrence (@daily, @weekly, etc.)
    const recurrenceMatch = remaining.match(/@(daily|weekly|biweekly|monthly|quarterly|yearly)\b/i);
    if (recurrenceMatch) {
      recurrence = recurrenceMatch[1].toLowerCase();
      remaining = remaining.replace(recurrenceMatch[0], '');
    }

    // 3. Extract tags and severity (#work, #4, #4#work)
    const tagTokens = extractTagTokens(remaining);
    const tags = tagTokens.tags;
    severity = tagTokens.severity;
    remaining = tagTokens.text;

    // 4. Extract date tokens (first match wins)
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // :today
    if (!dueDate && /:(today)\b/i.test(remaining)) {
      dueDate = toLocalDateString(today);
      remaining = remaining.replace(/:(today)\b/i, '');
    }

    // :tomorrow
    if (!dueDate && /:(tomorrow)\b/i.test(remaining)) {
      const d = new Date(today);
      d.setDate(d.getDate() + 1);
      dueDate = toLocalDateString(d);
      remaining = remaining.replace(/:(tomorrow)\b/i, '');
    }

    // :monday, :tue, etc.
    if (!dueDate) {
      const dayPattern = /:(monday|mon|tuesday|tue|wednesday|wed|thursday|thu|friday|fri|saturday|sat|sunday|sun)\b/i;
      const dayMatch = remaining.match(dayPattern);
      if (dayMatch) {
        const targetDay = DAY_MAP[dayMatch[1].toLowerCase()];
        const d = new Date(today);
        const currentDay = d.getDay();
        let diff = targetDay - currentDay;
        if (diff <= 0) diff += 7; // always next occurrence
        d.setDate(d.getDate() + diff);
        dueDate = toLocalDateString(d);
        remaining = remaining.replace(dayMatch[0], '');
      }
    }

    // :+3d, :+1w, :+2m
    if (!dueDate) {
      const relMatch = remaining.match(/:\+(\d+)(d|w|m)\b/i);
      if (relMatch) {
        const num = parseInt(relMatch[1], 10);
        const unit = relMatch[2].toLowerCase();
        const d = new Date(today);
        if (unit === 'd') d.setDate(d.getDate() + num);
        else if (unit === 'w') d.setDate(d.getDate() + num * 7);
        else if (unit === 'm') d.setMonth(d.getMonth() + num);
        dueDate = toLocalDateString(d);
        remaining = remaining.replace(relMatch[0], '');
      }
    }

    // :mar15, :dec25
    if (!dueDate) {
      const absMatch = remaining.match(/:([a-z]{3})(\d{1,2})\b/i);
      if (absMatch) {
        const monthIdx = MONTH_MAP[absMatch[1].toLowerCase()];
        if (monthIdx !== undefined) {
          const day = parseInt(absMatch[2], 10);
          let year = today.getFullYear();
          const candidate = new Date(year, monthIdx, day);
          // If date is in the past, use next year
          if (candidate < today) {
            candidate.setFullYear(year + 1);
          }
          dueDate = toLocalDateString(candidate);
          remaining = remaining.replace(absMatch[0], '');
        }
      }
    }

    // :2026-03-15 (explicit YYYY-MM-DD)
    if (!dueDate) {
      const isoMatch = remaining.match(/:(\d{4}-\d{2}-\d{2})\b/);
      if (isoMatch) {
        const [y, m, d] = isoMatch[1].split('-').map(Number);
        dueDate = toLocalDateString(new Date(y, m - 1, d));
        remaining = remaining.replace(isoMatch[0], '');
      }
    }

    const title = remaining.replace(/\s+/g, ' ').trim();
    return { title, tags, dueDate, recurrence, description, severity };
  };

  const formatPreviewDate = (dateStr) => {
    if (!dateStr) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const [y, m, d] = dateStr.split('-').map(Number);
    const date = new Date(y, m - 1, d);

    if (date.getTime() === today.getTime()) return 'Today';
    if (date.getTime() === tomorrow.getTime()) return 'Tomorrow';

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    // Show day name if within next 7 days
    const diffDays = Math.round((date - today) / (1000 * 60 * 60 * 24));
    if (diffDays > 0 && diffDays <= 7) {
      return `${days[date.getDay()]}, ${months[date.getMonth()]} ${date.getDate()}`;
    }
    return `${months[date.getMonth()]} ${date.getDate()}${date.getFullYear() !== today.getFullYear() ? `, ${date.getFullYear()}` : ''}`;
  };

  const getTaskPreview = (input) => {
    return input
      .split('\n')
      .map(line => line.trim())
      .filter(line => line.length > 0)
      .map(line => parseBulkLine(line))
      .filter(task => task.title.length > 0);
  };

  const handleBulkUpload = async () => {
    try {
      const tasksArray = getTaskPreview(bulkTasksInput).map(task => {
        let tags = [...task.tags];
        
        // Shopping has priority - add it first if checked
        if (isShoppingList) {
          tags.push('shopping');
        }
        
        // Add common tag if provided
        if (commonTag.trim()) {
          const cleanTag = commonTag.trim().toLowerCase().replace(/\s+/g, '');
          if (!tags.includes(cleanTag)) {
            tags.push(cleanTag);
          }
        }
        
        return { ...task, tags };
      });

      if (tasksArray.length === 0) {
        toast.error("Please enter at least one task");
        return;
      }

      let successCount = 0;
      for (const task of tasksArray) {
        const success = await ideas.add({
          userId: user.current.$id,
          userName: user.current.name,
          title: task.title,
          description: task.description || "",
          entryDate: new Date().toISOString(),
          tags: task.tags,
          completed: false,
          dueDate: task.dueDate || null,
          recurrence: task.recurrence || null,
          severity: normalizeSeverity(task.severity),
          workspaceId: isShoppingList
            ? SHOPPING_WORKSPACE_ID
            : (bulkWorkspaceId || effectiveActiveWorkspaceId),
        }, { source: 'bulk-upload' });
        if (success) successCount++;
      }

      if (successCount > 0) {
        toast.success(`Successfully added ${successCount} tasks!`, {
          id: `bulk-upload-success`,
          ...toastConfig.success,
        });
        setIsBulkUploadOpen(false);
        setBulkTasksInput("");
        setIsShoppingList(false);
        setCommonTag("");
      }
    } catch (error) {
      toast.error("Failed to create tasks");
    }
  };

  const handleAITasksApproved = async (tasks) => {
    let successCount = 0;
    for (const task of tasks) {
      try {
        const success = await ideas.add({
          userId: user.current.$id,
          userName: user.current.name,
          title: task.title,
          description: task.description || "",
          entryDate: new Date().toISOString(),
          tags: task.tags || [],
          completed: false,
          dueDate: task.dueDate || null,
          severity: normalizeSeverity(task.severity),
          workspaceId: aiWorkspaceId || effectiveActiveWorkspaceId,
        }, { source: 'ai-generator' });
        if (success) successCount++;
      } catch (err) {
        toast.error(`Failed to add "${task.title}": ${err.message}`);
      }
    }
    if (successCount > 0) {
      toast.success(`Added ${successCount} task${successCount !== 1 ? 's' : ''} from AI!`, {
        id: `ai-gen-success`,
        ...toastConfig.success,
      });
    }
    if (successCount < tasks.length) {
      toast.error(`${tasks.length - successCount} task(s) failed to save`);
    }
    return successCount;
  };

  const VALID_RECURRENCES = ['daily', 'weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'];

  const parseAndValidateJson = (rawText) => {
    setJsonError("");
    setJsonParsedTasks([]);

    if (!rawText.trim()) return;

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (e) {
      setJsonError(`Invalid JSON: ${e.message}`);
      return;
    }

    if (!Array.isArray(parsed)) {
      setJsonError("JSON must be an array of task objects: [ {...}, {...} ]");
      return;
    }

    if (parsed.length === 0) {
      setJsonError("Array is empty — add at least one task object.");
      return;
    }

    const errors = [];
    const validTasks = [];

    parsed.forEach((item, i) => {
      if (typeof item !== 'object' || item === null || Array.isArray(item)) {
        errors.push(`Item ${i + 1}: must be an object`);
        return;
      }

      if (!item.title || typeof item.title !== 'string' || !item.title.trim()) {
        errors.push(`Item ${i + 1}: "title" is required and must be a non-empty string`);
        return;
      }

      if (item.description !== undefined && typeof item.description !== 'string') {
        errors.push(`Item ${i + 1}: "description" must be a string`);
        return;
      }

      if (item.tags !== undefined) {
        if (!Array.isArray(item.tags) || !item.tags.every(t => typeof t === 'string')) {
          errors.push(`Item ${i + 1}: "tags" must be an array of strings`);
          return;
        }
      }

      if (item.dueDate !== undefined && item.dueDate !== null) {
        if (typeof item.dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate)) {
          errors.push(`Item ${i + 1}: "dueDate" must be YYYY-MM-DD format or null`);
          return;
        }
      }

      if (item.recurrence !== undefined && item.recurrence !== null) {
        if (!VALID_RECURRENCES.includes(item.recurrence)) {
          errors.push(`Item ${i + 1}: "recurrence" must be one of: ${VALID_RECURRENCES.join(', ')}`);
          return;
        }
      }

      if (item.severity !== undefined && item.severity !== null) {
        const severityNumber = Number(item.severity);
        if (!Number.isInteger(severityNumber) || severityNumber < 1 || severityNumber > 4) {
          errors.push(`Item ${i + 1}: "severity" must be an integer from 1 to 4`);
          return;
        }
      }

      if (item.subtasks !== undefined && item.subtasks !== null) {
        if (!Array.isArray(item.subtasks)) {
          errors.push(`Item ${i + 1}: "subtasks" must be an array`);
          return;
        }
        for (let j = 0; j < item.subtasks.length; j++) {
          const st = item.subtasks[j];
          if (typeof st !== 'object' || !st.text || typeof st.text !== 'string') {
            errors.push(`Item ${i + 1}, subtask ${j + 1}: must have a "text" string`);
            return;
          }
        }
      }

      const parsedTitle = extractTrailingTags(item.title.trim());

      validTasks.push({
        title: parsedTitle.title || item.title.trim(),
        description: item.description || "",
        tags: mergeTags(
          (item.tags || []).map(t => t.toLowerCase().replace(/\s+/g, '')),
          parsedTitle.tags
        ),
        dueDate: item.dueDate || null,
        recurrence: item.recurrence || null,
        severity: parsedTitle.severity != null
          ? parsedTitle.severity
          : normalizeSeverity(item.severity),
        subtasks: item.subtasks ? item.subtasks.map(st => ({ text: st.text, done: st.done === true })) : null,
      });
    });

    if (errors.length > 0) {
      setJsonError(errors.join('\n'));
    }
    setJsonParsedTasks(validTasks);
  };

  const handleJsonBulkUpload = async () => {
    try {
      if (jsonParsedTasks.length === 0) {
        toast.error("No valid tasks to upload");
        return;
      }

      let successCount = 0;
      for (const task of jsonParsedTasks) {
        const tags = [...task.tags];
        if (!tags.includes('json')) {
          tags.push('json');
        }
        if (commonTag.trim()) {
          const cleanTag = commonTag.trim().toLowerCase().replace(/\s+/g, '');
          if (!tags.includes(cleanTag)) {
            tags.push(cleanTag);
          }
        }

        const success = await ideas.add({
          userId: user.current.$id,
          userName: user.current.name,
          title: task.title,
          description: task.description || "",
          entryDate: new Date().toISOString(),
          tags,
          completed: false,
          dueDate: task.dueDate || null,
          recurrence: task.recurrence || null,
          severity: normalizeSeverity(task.severity),
          subtasks: task.subtasks ? JSON.stringify(task.subtasks) : null,
          workspaceId: isShoppingList
            ? SHOPPING_WORKSPACE_ID
            : (bulkWorkspaceId || effectiveActiveWorkspaceId),
        }, { source: 'json-upload' });
        if (success) successCount++;
      }

      if (successCount > 0) {
        toast.success(`Successfully added ${successCount} tasks!`, {
          id: `json-upload-success`,
          ...toastConfig.success,
        });
        closeBulkUploadModal();
      }
    } catch (error) {
      toast.error("Failed to create tasks");
    }
  };

  const handleAIBulkGenerate = async () => {
    if (!aiBulkInput.trim()) return;

    // Abort any previous in-flight request
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
    }
    const controller = new AbortController();
    aiAbortRef.current = controller;

    setAiBulkLoading(true);
    setAiBulkTasks([]);
    setAiBulkWarnings([]);
    setAiBulkError(null);

    try {
      const result = await generateTasks(aiBulkInput.trim(), controller.signal);

      if (controller.signal.aborted) return;

      const tasks = (result.tasks || [])
        .filter(t => t.title?.trim())
        .map((task) => {
          // Defense in depth: pull any trailing #tag / #4 out of the title even
          // if the model returned it inline instead of as metadata.
          const parsedTitle = extractTrailingTags(task.title);
          return {
            ...task,
            title: parsedTitle.title || task.title,
            tags: mergeTags(task.tags || [], parsedTitle.tags),
            severity: parsedTitle.severity != null
              ? parsedTitle.severity
              : normalizeSeverity(task.severity),
          };
        });

      if (result.warnings && result.warnings.length > 0) {
        setAiBulkWarnings(result.warnings);
      }

      if (tasks.length === 0) {
        setAiBulkError("No tasks could be extracted from your text. Try rephrasing or including more action-oriented content.");
        setAiBulkTasks([]);
      } else {
        setAiBulkTasks(tasks);
      }
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error("AI bulk generate error:", err);
      // Only show server error messages; hide raw network/fetch errors
      const message = err.name === "AbortError"
        ? "Request was cancelled."
        : err.message && err.message.includes("AI")
          ? err.message
          : "Network error — please check your connection and try again.";
      setAiBulkError(message);
      setAiBulkTasks([]);
    } finally {
      if (!controller.signal.aborted) {
        setAiBulkLoading(false);
      }
      if (aiAbortRef.current === controller) {
        aiAbortRef.current = null;
      }
    }
  };

  const handleAIBulkUpload = async () => {
    try {
      if (aiBulkTasks.length === 0) {
        toast.error("No tasks to upload");
        return;
      }

      let successCount = 0;
      for (const task of aiBulkTasks) {
        const tags = [...(task.tags || [])];
        if (commonTag.trim()) {
          const cleanTag = commonTag.trim().toLowerCase().replace(/\s+/g, '');
          if (!tags.includes(cleanTag)) {
            tags.push(cleanTag);
          }
        }

        const success = await ideas.add({
          userId: user.current.$id,
          userName: user.current.name,
          title: task.title,
          description: task.description || "",
          entryDate: new Date().toISOString(),
          tags,
          completed: false,
          dueDate: task.dueDate || null,
          severity: normalizeSeverity(task.severity),
          workspaceId: isShoppingList
            ? SHOPPING_WORKSPACE_ID
            : (bulkWorkspaceId || effectiveActiveWorkspaceId),
        }, { source: 'ai-bulk-upload' });
        if (success) successCount++;
      }

      if (successCount > 0) {
        toast.success(`Successfully added ${successCount} tasks!`, {
          id: `ai-bulk-upload-success`,
          ...toastConfig.success,
        });
        closeBulkUploadModal();
      }
    } catch (error) {
      toast.error("Failed to create tasks");
    }
  };

  const handleJsonFileUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 500 * 1024) {
      setJsonError("File too large (max 500KB)");
      return;
    }

    if (!file.name.endsWith('.json')) {
      setJsonError("Please select a .json file");
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target.result;
      setJsonInput(text);
      parseAndValidateJson(text);
    };
    reader.onerror = () => {
      setJsonError("Failed to read file");
    };
    reader.readAsText(file);

    // Reset file input so same file can be re-selected
    e.target.value = '';
  };

  const handleCopyAIPrompt = async () => {
    const prompt = `Analyze the data above — it could be plain text, a link, an email, meeting notes, a forwarded message, AI-generated analysis, or any other content. Identify all actionable tasks and convert them into a JSON array of task objects. Return ONLY valid JSON, no markdown, no explanation.

Each task object must follow this exact schema:
{
  "title": "string (REQUIRED)",
  "description": "string (optional, default "")",
  "tags": ["string"] (optional, default []),
  "severity": 1|2|3|4 (optional, default 1 — 4 is highest priority),
  "dueDate": "YYYY-MM-DD" or null (optional),
  "recurrence": "daily"|"weekly"|"biweekly"|"monthly"|"quarterly"|"yearly"|null (optional),
  "subtasks": [{"text": "string", "done": false}] or null (optional)
}

Rules:
- Output a JSON array: [ {...}, {...} ]
- "title" is the only required field
- Tags should be lowercase, no spaces
- Infer due dates from context when mentioned (use today's date as reference)
- Use "subtasks" for checklists or sub-items
- Break compound sentences into separate tasks
- For emails/messages: extract action items, follow-ups, and deadlines
- For links/articles: extract key takeaways as tasks if applicable
- Add relevant tags based on the content category (e.g. "email", "meeting", "shopping")
- If a task phrase ends with hashtags such as "#work", "#4", "#4 #work", "#4#work", or "#work #4", remove the hashtags from the title. A hashtag that is only 1, 2, 3, or 4 sets "severity"; any other hashtag becomes a tag.
`;
    try {
      await navigator.clipboard.writeText(prompt);
      setJsonPromptCopied(true);
      toast.success("AI prompt copied to clipboard!", { id: 'ai-prompt-copy', ...toastConfig.success });
      setTimeout(() => setJsonPromptCopied(false), 2000);
    } catch {
      toast.error("Failed to copy to clipboard");
    }
  };

  const closeBulkUploadModal = () => {
    if (aiAbortRef.current) {
      aiAbortRef.current.abort();
      aiAbortRef.current = null;
    }
    setIsBulkUploadOpen(false);
    setBulkTasksInput("");
    setIsShoppingList(false);
    setCommonTag("");
    setShowBulkSyntaxHelp(false);
    setBulkUploadMode('text');
    setJsonInput("");
    setJsonParsedTasks([]);
    setJsonError("");
    setJsonPromptCopied(false);
    setAiBulkInput("");
    setAiBulkTasks([]);
    setAiBulkWarnings([]);
    setAiBulkError(null);
    setAiBulkLoading(false);
    setBulkWorkspaceId(null);
  };

  const openBulkUpload = async () => {
    const workspaceId = await requestAddWorkspace();
    if (!workspaceId) return;
    setBulkWorkspaceId(workspaceId);
    setIsBulkUploadOpen(true);
  };

  const openAIGenerator = async () => {
    const workspaceId = await requestAddWorkspace();
    if (!workspaceId) return;
    setAiWorkspaceId(workspaceId);
    setIsAIGenOpen(true);
  };

  const getColumnAddHandler = (column) => {
    if (column.isTag && column.tagName) {
      return (taskData) =>
        handleAddTask({ ...taskData, tags: [...(taskData.tags || []), column.tagName] }, null, column);
    }
    return (taskData) => handleAddTask(taskData, column.targetDate ?? null, column);
  };

  const renderBoardColumn = (column) => {
    return (
      <TimelineColumn
        key={column.key}
        boardLayout={boardLayout}
        title={column.title}
        subtitle={column.subtitle}
        tasks={column.tasks}
        onAddTask={getColumnAddHandler(column)}
        type={column.key}
        targetDate={column.targetDate}
        column={column.column}
        isToday={column.isToday}
        isOverdue={column.isOverdue}
        processingTasks={processingTasks}
        onTaskDrop={handleTaskDrop}
        onToggleComplete={handleToggleComplete}
        onEdit={handleEditTask}
        onDelete={handleDeleteTask}
        onQuickDateUpdate={handleQuickDateUpdate}
        onSetDate={handleSetTaskDate}
        onToggleSubtask={handleToggleSubtask}
        hideCompleted={hideCompleted}
        onToggleHideCompleted={
          boardMode === BOARD_MODES.STATUS ? undefined : () => setHideCompleted(!hideCompleted)
        }
        moveTargets={moveTargets}
        workspaceTargets={workspaceMoveTargets}
        onMoveToWorkspace={handleMoveToWorkspace}
        suggestedTags={
          workspaceTagPool.length ? workspaceTagPool : PREDEFINED_TAGS
        }
      />
    );
  };

  const renderListTask = (task) => (
    <TaskItem
      key={task.$id}
      task={task}
      isProcessing={processingTasks.has(task.$id)}
      onToggleComplete={handleToggleComplete}
      onEdit={handleEditTask}
      onDelete={handleDeleteTask}
      onQuickDateUpdate={handleQuickDateUpdate}
      onSetDate={handleSetTaskDate}
      onMove={handleTaskDrop}
      moveTargets={moveTargets}
      workspaceTargets={workspaceMoveTargets}
      onMoveToWorkspace={handleMoveToWorkspace}
      onToggleSubtask={handleToggleSubtask}
    />
  );

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-td-bg">
        <div className="text-td-faint text-td-sm">Loading…</div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-td-bg">
      {/* Timezone Warning — subtle banner */}
      {showTimezoneWarning && (
        <div className="flex-shrink-0 border-b border-td-border px-4 py-2 flex items-center justify-between">
          <span className="text-td-xs text-td-muted">
            Some dates may appear shifted due to timezone settings.
          </span>
          <button onClick={() => setShowTimezoneWarning(false)} className="text-td-faint hover:text-td-text">
            <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Important dates today — the wish prompt, without a notification system */}
      {!datesBannerDismissed &&
        todaysEventOccurrences.length > 0 &&
        !dates.isLoading && (
          <div className="flex flex-shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2">
            <Link
              to="/dashboard/dates"
              className="flex min-w-0 flex-1 items-center gap-2 text-td-xs text-amber-900 hover:underline"
            >
              <FontAwesomeIcon icon={faCakeCandles} className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                {todaysEventOccurrences
                  .slice(0, 2)
                  .map(({ event }) => event.personName || event.title)
                  .join(" · ")}
                {todaysEventOccurrences.length > 2
                  ? ` · +${todaysEventOccurrences.length - 2} more`
                  : ""}{" "}
                — today
              </span>
            </Link>
            <button
              type="button"
              onClick={() => setDatesBannerDismissed(true)}
              aria-label="Dismiss today's dates"
              className="shrink-0 rounded p-1 text-amber-800 hover:bg-amber-100"
            >
              <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
            </button>
          </div>
        )}

      {/* Top Bar — mobile: title+search row + compact tools; md+: single row */}
      <div className="flex-shrink-0 bg-td-bg border-b border-td-border z-10 lg:sticky lg:top-0 pt-[max(0px,env(safe-area-inset-top))] lg:pt-0">
        <div className="flex flex-col gap-2 py-2 md:py-0 md:flex-row md:items-center md:h-11 md:gap-3 px-3">
          <div className="flex items-center gap-3 w-full min-h-[44px] md:min-h-0 md:w-auto md:contents">
            <div className={`flex items-center gap-2 shrink-0 ${isMobileNav ? '' : 'pl-10'}`}>
              <WorkspaceSwitcher
                onNew={() => setWorkspaceDialog({ mode: "create", workspace: null })}
                onManage={() => setIsManageOpen(true)}
                onSelect={(workspaceId) => {
                  setSearchParams({ workspace: workspaceId }, { replace: true });
                }}
              />
              <span
                className="shrink-0 text-td-xs tabular-nums text-td-faint"
                aria-label={`${filteredTasks.length} ${filteredTasks.length === 1 ? 'task' : 'tasks'}`}
              >
                {filteredTasks.length}
                <span className="hidden sm:inline">
                  {filteredTasks.length === 1 ? ' task' : ' tasks'}
                </span>
              </span>
            </div>

            <div className="flex-1 min-w-0 md:flex-1 md:max-w-md md:mx-auto">
              <div className="relative">
                <FontAwesomeIcon
                  icon={faSearch}
                  className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-td-faint"
                  aria-hidden
                />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search…"
                  aria-label="Search tasks"
                  className="w-full min-h-[44px] border border-td-border bg-transparent py-2 pl-7 pr-11 text-td-sm focus:outline-none md:min-h-0 md:py-1 md:pr-6"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-0 top-1/2 flex min-h-[44px] min-w-[44px] -translate-y-1/2 items-center justify-center text-td-faint hover:text-td-text touch-manipulation md:right-2 md:min-h-0 md:min-w-0"
                    aria-label="Clear search"
                  >
                    <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Mobile — primary actions + overflow menu (no horizontal scroll) */}
          <div className={`flex md:hidden items-center justify-end gap-1 pr-2 ${isMobileNav ? '' : 'pl-8'}`}>
            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-label={activeFilterCount > 0 ? `Filters, ${activeFilterCount} active` : 'Filters'}
              aria-expanded={showFilters}
              className={`flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center gap-0.5 rounded-md text-td-sm transition-colors ${
                showFilters || activeFilterCount > 0
                  ? 'text-td-text font-medium'
                  : 'text-td-muted hover:text-td-text'
              }`}
            >
              <FontAwesomeIcon icon={faFilter} className="h-4 w-4" />
              {activeFilterCount > 0 && (
                <span className="text-td-xs">{activeFilterCount}</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => navigate('/dashboard/shopping')}
              className="flex min-h-[44px] min-w-[44px] shrink-0 touch-manipulation items-center justify-center rounded-md text-td-sm text-td-muted hover:text-td-text"
              title="Open shopping list"
              aria-label="Open shopping list"
            >
              <FontAwesomeIcon icon={faShoppingCart} className="h-4 w-4" />
            </button>

            <div className="relative shrink-0" ref={mobileToolsRef}>
              <button
                type="button"
                onClick={() => setShowMobileTools(!showMobileTools)}
                aria-label="More task options"
                aria-expanded={showMobileTools}
                aria-haspopup="menu"
                className={`flex min-h-[44px] min-w-[44px] touch-manipulation items-center justify-center rounded-md text-td-sm ${
                  showMobileTools || (boardMode !== BOARD_MODES.STATUS && hideCompleted)
                    ? 'text-td-text font-medium'
                    : 'text-td-muted hover:text-td-text'
                }`}
              >
                <FontAwesomeIcon icon={faEllipsisV} className="h-4 w-4" />
              </button>

              {showMobileTools && (
                <div
                  role="menu"
                  className="absolute right-0 top-full z-20 mt-1 min-w-[11rem] border border-td-border bg-white py-1 shadow-sm"
                >
                  <div className="border-b border-td-border px-3 py-2">
                    <span className="text-td-xs text-td-faint">View</span>
                    <div className="mt-1 flex gap-1">
                      {['timeline', 'tags', 'list'].map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setViewMode(mode)}
                          className={`flex-1 px-2 py-1.5 text-td-xs capitalize transition-colors ${
                            viewMode === mode
                              ? 'bg-td-hover text-td-text font-medium'
                              : 'text-td-muted hover:bg-td-hover'
                          }`}
                        >
                          {mode === 'timeline' ? (boardMode === BOARD_MODES.STATUS ? 'Board' : 'Days') : mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => { openBulkUpload(); setShowMobileTools(false); }}
                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-td-sm text-td-text hover:bg-td-hover"
                  >
                    <FontAwesomeIcon icon={faUpload} className="h-3.5 w-3.5 text-td-muted" />
                    Upload tasks
                  </button>

                  {user.current?.labels?.includes('admin') && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => { openAIGenerator(); setShowMobileTools(false); }}
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-td-sm text-td-text hover:bg-td-hover"
                    >
                      <FontAwesomeIcon icon={faWandMagicSparkles} className="h-3.5 w-3.5 text-td-muted" />
                      AI generate
                    </button>
                  )}

                  {boardMode !== BOARD_MODES.STATUS && (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => setHideCompleted(!hideCompleted)}
                      className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-td-sm text-td-text hover:bg-td-hover"
                    >
                      <FontAwesomeIcon icon={hideCompleted ? faEyeSlash : faEye} className="h-3.5 w-3.5 text-td-muted" />
                      {hideCompleted ? 'Show completed' : 'Hide completed'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Desktop — full toolbar */}
          <div className="hidden md:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={openBulkUpload}
              className="flex min-h-0 items-center justify-center rounded-md px-3 py-1.5 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text"
              aria-label="Upload tasks"
            >
              <span>Upload</span>
            </button>

            {user.current?.labels?.includes('admin') && (
              <button
                type="button"
                onClick={openAIGenerator}
                className="flex min-h-0 items-center justify-center rounded-md px-3 py-1.5 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text"
                aria-label="AI Generate tasks"
              >
                <span>AI</span>
              </button>
            )}

            <div className="flex shrink-0 items-center gap-1 border border-td-border px-1.5 py-1">
              {['timeline', 'tags', 'list'].map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setViewMode(mode)}
                  aria-label={`${mode} view`}
                  aria-pressed={viewMode === mode}
                  className={`min-h-0 shrink-0 px-3 py-1.5 text-td-xs capitalize transition-colors ${
                    viewMode === mode
                      ? 'text-td-text font-medium bg-td-hover'
                      : 'text-td-faint hover:text-td-muted'
                  }`}
                >
                  {mode === 'timeline' ? (boardMode === BOARD_MODES.STATUS ? 'Board' : 'Days') : mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters(!showFilters)}
              aria-label={activeFilterCount > 0 ? `Filters, ${activeFilterCount} active` : 'Filters'}
              aria-expanded={showFilters}
              className={`flex min-h-0 min-w-[2.75rem] items-center justify-center gap-0.5 rounded-md px-2 py-1.5 text-td-sm transition-colors hover:bg-td-hover ${
                showFilters || activeFilterCount > 0
                  ? 'text-td-text font-medium'
                  : 'text-td-muted hover:text-td-text'
              }`}
            >
              <FontAwesomeIcon icon={faFilter} className="h-3.5 w-3.5" />
              {activeFilterCount > 0 && (
                <span className="text-td-xs">{activeFilterCount}</span>
              )}
            </button>

            {boardMode !== BOARD_MODES.STATUS && (
              <button
                type="button"
                onClick={() => setHideCompleted(!hideCompleted)}
                className="flex min-h-0 min-w-[2.75rem] items-center justify-center rounded-md px-2 py-1.5 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text"
                title={hideCompleted ? 'Show done' : 'Hide done'}
                aria-label={hideCompleted ? 'Show completed tasks' : 'Hide completed tasks'}
              >
                <FontAwesomeIcon icon={hideCompleted ? faEyeSlash : faEye} className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => navigate('/dashboard/shopping')}
              className="flex min-h-0 min-w-[2.75rem] items-center justify-center rounded-md px-2 py-1.5 text-td-sm text-td-muted hover:bg-td-hover hover:text-td-text"
              title="Open shopping list"
              aria-label="Open shopping list"
            >
              <FontAwesomeIcon icon={faShoppingCart} className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Filters panel — compact */}
        {showFilters && (
          <div className="border-t border-td-border px-3 py-2 space-y-2">
            {/* Time */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-td-xs text-td-faint w-12">Time</span>
              {[
                { key: 'today', label: 'Today' },
                { key: 'tomorrow', label: 'Tomorrow' },
                { key: 'overdue', label: 'Overdue' },
                { key: 'week', label: 'This Week' },
                { key: 'next_week', label: 'Next Week' },
                { key: 'next_month', label: 'Next Month' },
              ].map(({ key, label }) => (
                <button
                  key={key}
                  onClick={() => setTimeFilter(timeFilter === key ? null : key)}
                  className={`px-2 py-0.5 text-td-xs border transition-colors ${
                    timeFilter === key
                      ? 'border-td-text text-td-text'
                      : 'border-td-border text-td-muted hover:text-td-text'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* User */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-td-xs text-td-faint w-12">User</span>
              <button
                onClick={() => setUserFilter(userFilter === user.current.$id ? null : user.current.$id)}
                className={`px-2 py-0.5 text-td-xs border transition-colors ${
                  userFilter === user.current.$id
                    ? 'border-td-text text-td-text'
                    : 'border-td-border text-td-muted hover:text-td-text'
                }`}
              >
                Me
              </button>
              {Object.values(uniqueUsers).map((userInfo) => (
                userInfo.id !== user.current.$id && (
                  <button
                    key={userInfo.id}
                    onClick={() => setUserFilter(userFilter === userInfo.id ? null : userInfo.id)}
                    className={`px-2 py-0.5 text-td-xs border transition-colors ${
                      userFilter === userInfo.id
                        ? 'border-td-text text-td-text'
                        : 'border-td-border text-td-muted hover:text-td-text'
                    }`}
                  >
                    {userInfo.name}
                  </button>
                )
              ))}
            </div>

            {/* Tags */}
            <div className="flex items-center gap-1 flex-wrap">
              <span className="text-td-xs text-td-faint w-12">Tags</span>
              {availableTags.slice(0, 15).map((tag) => (
                <button
                  key={tag}
                  onClick={() => {
                    setSelectedTags(prev =>
                      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
                    );
                  }}
                  className={`px-2 py-0.5 text-td-xs border transition-colors ${
                    selectedTags.includes(tag)
                      ? 'border-td-text text-td-text'
                      : 'border-td-border text-td-muted hover:text-td-text'
                  }`}
                >
                  {tag}
                </button>
              ))}
              <button
                onClick={() => setShowRecurringInfo(true)}
                className="text-td-faint hover:text-td-muted text-td-xs ml-1"
                title="Recurring task info"
              >
                <FontAwesomeIcon icon={faInfoCircle} className="h-3 w-3" />
              </button>
            </div>

            {/* Clear */}
            {(selectedTags.length > 0 || timeFilter || userFilter) && (
              <div className="pt-1 border-t border-td-border">
                <button
                  onClick={() => { setSelectedTags([]); setTimeFilter(null); setUserFilter(null); }}
                  className="text-td-xs text-td-muted hover:text-td-text"
                >
                  Clear filters
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Content — flex-1 + min-h-0 so one scroll region on mobile */}
      <div className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-td-hover">
        {viewMode === 'timeline' || viewMode === 'tags' ? (
          <>
            {/* Mobile Navigation — single column */}
            {!isDesktopBoard && (
            <div
              className="flex flex-col flex-1 min-h-0 gap-2 overflow-hidden px-3 pb-3 pt-3 lg:hidden"
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              {currentColumns.length > 0 && (
                <div className="flex flex-col flex-1 min-h-0 gap-2 overflow-hidden">
                  {/* Mobile nav header */}
                  <div className="flex-shrink-0 flex items-center justify-between rounded-xl border border-td-border bg-white px-3 py-2">
                    <button
                      onClick={() => navigateColumn(-1)}
                      disabled={currentColumnIndex === 0}
                      className="p-2 text-td-muted disabled:opacity-30 hover:text-td-text"
                    >
                      <FontAwesomeIcon icon={faChevronLeft} className="h-4 w-4" />
                    </button>

                    <div className="text-center flex-1">
                      <div className="text-td-header uppercase font-medium text-td-muted tracking-wider">
                        {currentColumns[currentColumnIndex]?.title}
                      </div>
                      <div className="text-td-xs text-td-faint">
                        {currentColumns[currentColumnIndex]?.subtitle
                          ? `${currentColumns[currentColumnIndex].subtitle} · `
                          : ''}
                        {currentColumns[currentColumnIndex]?.tasks?.length || 0} · {currentColumnIndex + 1}/{currentColumns.length}
                      </div>
                    </div>

                    <button
                      onClick={() => navigateColumn(1)}
                      disabled={currentColumnIndex === currentColumns.length - 1}
                      className="p-2 text-td-muted disabled:opacity-30 hover:text-td-text"
                    >
                      <FontAwesomeIcon icon={faChevronRight} className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Mobile column content — fills remaining viewport height */}
                  <div className="w-full flex-1 min-h-0 flex flex-col overflow-hidden">
                    {(() => {
                      const column = currentColumns[currentColumnIndex];
                      if (!column) return null;
                      return (
                        <TimelineColumn
                          title={column.title}
                          subtitle={column.subtitle}
                          tasks={column.tasks}
                          onAddTask={getColumnAddHandler(column)}
                          type={column.key}
                          targetDate={column.targetDate}
                          column={column.column}
                          isToday={column.isToday}
                          isOverdue={column.isOverdue}
                          processingTasks={processingTasks}
                          hideMobileHeader={true}
                          onTaskDrop={handleTaskDrop}
                          onToggleComplete={handleToggleComplete}
                          onEdit={handleEditTask}
                          onDelete={handleDeleteTask}
                          onQuickDateUpdate={handleQuickDateUpdate}
                          onSetDate={handleSetTaskDate}
                          onToggleSubtask={handleToggleSubtask}
                          hideCompleted={hideCompleted}
                          onToggleHideCompleted={
          boardMode === BOARD_MODES.STATUS ? undefined : () => setHideCompleted(!hideCompleted)
        }
                          moveTargets={moveTargets}
                          workspaceTargets={workspaceMoveTargets}
                          onMoveToWorkspace={handleMoveToWorkspace}
                          suggestedTags={
                            workspaceTagPool.length
                              ? workspaceTagPool
                              : PREDEFINED_TAGS
                          }
                        />
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
            )}

            {isDesktopBoard && (
              boardLayout === 'grid' ? (
                <div className="hidden min-h-0 flex-1 overflow-hidden bg-td-hover p-4 lg:block">
                  <div className="grid h-full min-h-0 grid-cols-1 auto-rows-[minmax(0,1fr)] gap-4 lg:grid-cols-3 xl:grid-cols-4">
                    {currentColumns.map(renderBoardColumn)}
                  </div>
                </div>
              ) : (
                <div className="hidden min-h-0 flex-1 gap-4 overflow-x-auto bg-td-hover p-4 lg:flex">
                  {currentColumns.map(renderBoardColumn)}
                </div>
              )
            )}
          </>
        ) : (
          /* List View */
          <div className="mx-auto max-w-2xl flex-1 min-h-0 overflow-y-auto overscroll-y-contain px-3 py-4">
            <div className="-mx-3 mb-1">
              <QuickAddTask
                onAdd={(taskData) => handleAddTask(taskData)}
                placeholder="Add a task…"
                suggestedTags={
                  workspaceTagPool.length ? workspaceTagPool : PREDEFINED_TAGS
                }
              />
            </div>
            <div className="space-y-2.5">
              {filteredTasks.length > 0 ? (
                <div className="space-y-2.5">
                  {listViewGroups.scheduled.map(renderListTask)}

                  {listViewGroups.unscheduled.length > 0 && (
                    <div className="flex items-center gap-2 pb-0.5 pt-4">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-td-muted">
                        Unscheduled
                      </span>
                      <span className="rounded-full bg-td-hover px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-td-muted">
                        {listViewGroups.unscheduled.length}
                      </span>
                      <div className="h-px flex-1 bg-td-border" />
                    </div>
                  )}

                  {listViewGroups.unscheduled.map(renderListTask)}
                </div>
              ) : (
                <div className="py-12 text-center text-td-faint text-td-sm">
                  No tasks match your filters
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Bulk Upload Modal */}
      {isBulkUploadOpen && (
        <div className="fixed inset-0 bg-black/15 flex items-center justify-center z-50 safe-area-overlay">
          <div className="bg-td-bg border border-td-border max-w-md w-full max-h-[90vh] overflow-y-auto">
            <div className="p-5">
              <div className="flex justify-between items-center mb-3">
                <h3 className="text-td-base font-medium text-td-text">Bulk Upload</h3>
                <button
                  onClick={closeBulkUploadModal}
                  className="text-td-faint hover:text-td-text"
                >
                  <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
                </button>
              </div>

              {/* Tab bar — Text | AI | JSON */}
              <div className="flex border-b border-td-border mb-3">
                <button
                  onClick={() => {
                    if (aiAbortRef.current) {
                      aiAbortRef.current.abort();
                      aiAbortRef.current = null;
                    }
                    setBulkUploadMode('text');
                  }}
                  className={`px-4 py-1.5 text-td-sm font-medium border-b-2 -mb-px ${
                    bulkUploadMode === 'text'
                      ? 'border-td-text text-td-text'
                      : 'border-transparent text-td-faint hover:text-td-muted'
                  }`}
                >
                  Text
                </button>
                <button
                  onClick={() => {
                    if (aiAbortRef.current) {
                      aiAbortRef.current.abort();
                      aiAbortRef.current = null;
                      setAiBulkLoading(false);
                      setAiBulkError(null);
                    }
                    setBulkUploadMode('ai');
                  }}
                  className={`px-4 py-1.5 text-td-sm font-medium border-b-2 -mb-px ${
                    bulkUploadMode === 'ai'
                      ? 'border-td-text text-td-text'
                      : 'border-transparent text-td-faint hover:text-td-muted'
                  }`}
                >
                  AI
                </button>
                <button
                  onClick={() => {
                    if (aiAbortRef.current) {
                      aiAbortRef.current.abort();
                      aiAbortRef.current = null;
                    }
                    setBulkUploadMode('json');
                  }}
                  className={`px-4 py-1.5 text-td-sm font-medium border-b-2 -mb-px ${
                    bulkUploadMode === 'json'
                      ? 'border-td-text text-td-text'
                      : 'border-transparent text-td-faint hover:text-td-muted'
                  }`}
                >
                  JSON
                </button>
              </div>

              <div className="space-y-3">
                {/* === TEXT TAB === */}
                {bulkUploadMode === 'text' && (
                <div>
                  <div className="text-td-xs text-td-faint mb-2 flex items-center justify-between">
                    <span>One task per line.</span>
                    <button
                      onClick={() => setShowBulkSyntaxHelp(!showBulkSyntaxHelp)}
                      className="text-td-muted hover:text-td-text underline"
                    >
                      {showBulkSyntaxHelp ? 'Hide' : 'Syntax'} help
                    </button>
                  </div>

                  {showBulkSyntaxHelp && (
                    <div className="border border-td-border p-3 mb-2 text-td-xs text-td-muted space-y-1.5 font-mono">
                      <div className="text-td-text font-medium font-sans mb-1">Dates</div>
                      <div><span className="text-td-text">:today</span> <span className="text-td-text">:tomorrow</span> — relative day</div>
                      <div><span className="text-td-text">:monday</span> <span className="text-td-text">:fri</span> — next weekday</div>
                      <div><span className="text-td-text">:+3d</span> <span className="text-td-text">:+1w</span> <span className="text-td-text">:+2m</span> — offset (days/weeks/months)</div>
                      <div><span className="text-td-text">:mar15</span> <span className="text-td-text">:dec25</span> — month + day</div>
                      <div><span className="text-td-text">:2026-03-15</span> — exact date</div>
                      <div className="text-td-text font-medium font-sans mt-2 mb-1">Recurrence</div>
                      <div><span className="text-td-text">@daily</span> <span className="text-td-text">@weekly</span> <span className="text-td-text">@monthly</span> <span className="text-td-text">@yearly</span></div>
                      <div><span className="text-td-text">@biweekly</span> <span className="text-td-text">@quarterly</span></div>
                      <div className="text-td-text font-medium font-sans mt-2 mb-1">Tags & severity</div>
                      <div><span className="text-td-text">#tag</span> — add tags</div>
                      <div><span className="text-td-text">#1</span>–<span className="text-td-text">#4</span> — set severity (4 highest)</div>
                      <div><span className="text-td-text">#4 #work</span> — severity + tag together</div>
                      <div className="text-td-text font-medium font-sans mt-2 mb-1">Other</div>
                      <div><span className="text-td-text">-- note text</span> — add description</div>
                    </div>
                  )}

                  <div className="relative">
                    <textarea
                      ref={bulkTextareaRef}
                      value={bulkTasksInput}
                      onChange={handleBulkInputChange}
                      onKeyDown={handleBulkKeyDown}
                      onBlur={() => { setTimeout(() => { setBulkTrigger(null); setBulkSuggestions([]); }, 150); }}
                      className="w-full p-2 border border-td-border text-td-sm font-mono bg-transparent focus:outline-none"
                      rows="6"
                      placeholder={"Buy groceries :today #walmart\nCall dentist :tomorrow -- about cleaning\nTake vitamins :today @daily #health\nMom birthday :mar15 @yearly\nRenew subscription :+30d\nTeam meeting :monday @weekly #work"}
                    />
                    {bulkSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 bottom-0 translate-y-full border border-td-border bg-td-bg z-10 max-h-40 overflow-y-auto shadow-sm">
                        {bulkSuggestions.map((s, i) => (
                          <button
                            key={s.label}
                            className={`w-full text-left px-3 py-1.5 text-td-xs flex justify-between items-center ${
                              i === bulkSuggestionIndex ? 'bg-td-hover text-td-text' : 'text-td-muted hover:bg-td-hover'
                            }`}
                            onMouseDown={(e) => { e.preventDefault(); insertSuggestion(s); }}
                            onMouseEnter={() => setBulkSuggestionIndex(i)}
                          >
                            <span className="font-mono">{s.label}</span>
                            <span className="text-td-faint">{s.desc}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <label className="flex items-center gap-2 text-td-sm text-td-muted mt-2">
                    <input type="checkbox" checked={isShoppingList} onChange={() => setIsShoppingList(!isShoppingList)} className="border-td-border" />
                    Tag all as shopping
                  </label>

                  <div className="mt-2">
                    <input
                      type="text"
                      value={commonTag}
                      onChange={(e) => setCommonTag(e.target.value)}
                      className="w-full p-1.5 border border-td-border text-td-sm bg-transparent focus:outline-none"
                      placeholder="Common tag (optional)"
                      maxLength="20"
                    />
                  </div>

                  {bulkTasksInput && (
                    <div className="mt-2">
                      <div className="text-td-xs text-td-muted mb-1">
                        Preview ({getTaskPreview(bulkTasksInput).length}):
                      </div>
                      <div className="border border-td-border p-2 max-h-36 overflow-y-auto">
                        {getTaskPreview(bulkTasksInput).map((task, index) => (
                          <div key={index} className="text-td-xs text-td-muted mb-1">
                            <div className="flex items-baseline gap-1 flex-wrap">
                              <span>{index + 1}. {task.title}</span>
                              {task.tags.length > 0 && <span className="text-td-faint">{task.tags.join(', ')}</span>}
                              {task.severity && <span className="text-td-faint">S{task.severity}</span>}
                              {isShoppingList && <span className="text-td-faint">shopping</span>}
                              {commonTag.trim() && <span className="text-td-faint">{commonTag.trim().toLowerCase().replace(/\s+/g, '')}</span>}
                              {task.dueDate && <span className="text-td-text ml-auto">→ {formatPreviewDate(task.dueDate)}</span>}
                              {task.recurrence && <span className="text-td-faint">↻ {task.recurrence}</span>}
                            </div>
                            {task.description && <div className="text-td-faint pl-3 italic">— {task.description}</div>}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* === JSON TAB === */}
                {bulkUploadMode === 'json' && (
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-td-xs text-td-faint">Paste JSON array or upload a .json file</span>
                    <button
                      onClick={handleCopyAIPrompt}
                      className="flex items-center gap-1.5 px-2 py-1 text-td-xs text-td-muted hover:text-td-text border border-td-border hover:bg-td-hover"
                    >
                      <FontAwesomeIcon icon={faCopy} className="h-2.5 w-2.5" />
                      {jsonPromptCopied ? 'Copied!' : 'Copy AI prompt'}
                    </button>
                  </div>

                  <input
                    ref={jsonFileInputRef}
                    type="file"
                    accept=".json"
                    onChange={handleJsonFileUpload}
                    className="hidden"
                  />
                  <button
                    onClick={() => jsonFileInputRef.current?.click()}
                    className="w-full py-3 mb-2 border-2 border-dashed border-td-border text-td-sm text-td-faint hover:text-td-muted hover:border-td-muted text-center"
                  >
                    Choose .json file
                  </button>

                  <textarea
                    value={jsonInput}
                    onChange={(e) => {
                      setJsonInput(e.target.value);
                      parseAndValidateJson(e.target.value);
                    }}
                    className="w-full p-2 border border-td-border text-td-sm font-mono bg-transparent focus:outline-none"
                    rows="6"
                    placeholder={'[\n  {\n    "title": "Buy groceries",\n    "tags": ["shopping"],\n    "dueDate": "2026-03-15"\n  }\n]'}
                  />

                  {jsonError && (
                    <div className="mt-2 p-2 border border-red-400/50 bg-red-500/10 text-td-xs text-red-400 font-mono whitespace-pre-wrap max-h-24 overflow-y-auto">
                      {jsonError}
                    </div>
                  )}

                  <div className="mt-2">
                    <input
                      type="text"
                      value={commonTag}
                      onChange={(e) => setCommonTag(e.target.value)}
                      className="w-full p-1.5 border border-td-border text-td-sm bg-transparent focus:outline-none"
                      placeholder="Common tag (optional)"
                      maxLength="20"
                    />
                  </div>

                  {jsonParsedTasks.length > 0 && (
                    <div className="mt-2">
                      <div className="text-td-xs text-td-muted mb-1">
                        Preview ({jsonParsedTasks.length}):
                      </div>
                      <div className="border border-td-border p-2 max-h-36 overflow-y-auto">
                        {jsonParsedTasks.map((task, index) => (
                          <div key={index} className="text-td-xs text-td-muted mb-1">
                            <div className="flex items-baseline gap-1 flex-wrap">
                              <span>{index + 1}. {task.title}</span>
                              {task.tags.length > 0 && <span className="text-td-faint">{task.tags.join(', ')}</span>}
                              {task.severity && <span className="text-td-faint">S{task.severity}</span>}
                              <span className="text-td-faint">json</span>
                              {commonTag.trim() && <span className="text-td-faint">{commonTag.trim().toLowerCase().replace(/\s+/g, '')}</span>}
                              {task.dueDate && <span className="text-td-text ml-auto">→ {formatPreviewDate(task.dueDate)}</span>}
                              {task.recurrence && <span className="text-td-faint">↻ {task.recurrence}</span>}
                            </div>
                            {task.description && <div className="text-td-faint pl-3 italic">— {task.description}</div>}
                            {task.subtasks && task.subtasks.length > 0 && (
                              <div className="text-td-faint pl-3">{task.subtasks.length} subtask{task.subtasks.length !== 1 ? 's' : ''}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                )}

                {/* === AI TAB === */}
                {bulkUploadMode === 'ai' && (
                <div>
                  <div className="text-td-xs text-td-faint mb-2 flex items-center justify-between">
                    <span>Paste freeform text — AI extracts tasks, dates, tags, and severity. End a task with #work or #4.</span>
                    <span className={`tabular-nums ${aiBulkInput.length > 3600 ? 'text-yellow-400' : 'text-td-faint'}`}>
                      {aiBulkInput.length}/4000
                    </span>
                  </div>

                  {aiBulkLoading ? (
                    <div className="relative">
                      <textarea
                        value={aiBulkInput}
                        readOnly
                        className="w-full p-2 border border-td-border text-td-sm bg-td-hover/30 opacity-50 focus:outline-none"
                        rows="6"
                      />
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-td-bg/60">
                        <svg className="animate-spin h-6 w-6 text-td-muted" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                        </svg>
                        <span className="text-td-sm text-td-muted">Analyzing your text…</span>
                        <button
                          onClick={() => {
                            if (aiAbortRef.current) {
                              aiAbortRef.current.abort();
                              aiAbortRef.current = null;
                            }
                            setAiBulkLoading(false);
                            setAiBulkError(null);
                          }}
                          className="min-h-[44px] px-3 py-1 border border-td-border text-td-sm text-td-muted hover:text-td-text hover:bg-td-hover"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <textarea
                        value={aiBulkInput}
                        onChange={(e) => setAiBulkInput(e.target.value.slice(0, 4000))}
                        maxLength={4000}
                        className="w-full p-2 border border-td-border text-td-sm bg-transparent focus:outline-none"
                        rows="6"
                        placeholder={"Paste meeting notes, an email, a brainstorming session, or any text with action items.\n\nThe AI will extract tasks automatically."}
                      />

                      <button
                        onClick={handleAIBulkGenerate}
                        disabled={!aiBulkInput.trim()}
                        className="w-full mt-2 min-h-[44px] py-1.5 border border-td-text text-td-text text-td-sm hover:bg-td-hover disabled:opacity-30"
                      >
                        Generate
                      </button>

                      {aiBulkWarnings.length > 0 && (
                        <div className="mt-2 p-2 border border-yellow-400/30 bg-yellow-500/10 text-td-xs text-yellow-400">
                          {aiBulkWarnings.map((w, i) => <div key={i}>{w}</div>)}
                        </div>
                      )}

                      {aiBulkError && (
                        <div className="mt-2 p-2 border border-red-400/30 bg-red-500/10 text-td-xs text-red-400">
                          {aiBulkError}
                        </div>
                      )}

                      {aiBulkTasks.length > 0 && (
                        <div className="mt-3">
                          <div className="flex items-center justify-between mb-1">
                            <span className="text-td-xs text-td-muted">{aiBulkTasks.length} task{aiBulkTasks.length !== 1 ? 's' : ''} generated</span>
                            <button
                              onClick={() => {
                                setAiBulkTasks([]);
                                setAiBulkWarnings([]);
                                setAiBulkError(null);
                              }}
                              className="min-h-[44px] px-2 text-td-xs text-td-faint hover:text-td-muted underline"
                            >
                              Regenerate
                            </button>
                          </div>
                          <div className="border border-td-border p-2 max-h-36 overflow-y-auto">
                            {aiBulkTasks.map((task, index) => (
                              <div key={index} className="text-td-xs text-td-muted mb-1">
                                <div className="flex items-baseline gap-1 flex-wrap">
                                  <span>{index + 1}. {task.title}</span>
                                  {task.tags && task.tags.length > 0 && <span className="text-td-faint">{task.tags.join(', ')}</span>}
                                  {task.severity && <span className="text-td-faint">S{task.severity}</span>}
                                  {commonTag.trim() && <span className="text-td-faint">{commonTag.trim().toLowerCase().replace(/\s+/g, '')}</span>}
                                  {task.dueDate && <span className="text-td-text ml-auto">→ {formatPreviewDate(task.dueDate)}</span>}
                                  {task.recurrence && <span className="text-td-faint">↻ {task.recurrence}</span>}
                                </div>
                                {task.description && <div className="text-td-faint pl-3 italic">— {task.description}</div>}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div className="mt-2">
                    <input
                      type="text"
                      value={commonTag}
                      onChange={(e) => setCommonTag(e.target.value)}
                      className="w-full p-1.5 border border-td-border text-td-sm bg-transparent focus:outline-none"
                      placeholder="Common tag (optional)"
                      maxLength="20"
                    />
                  </div>
                </div>
                )}

                {/* Shared footer */}
                <div className="flex gap-2 pt-2 border-t border-td-border">
                  <button
                    onClick={bulkUploadMode === 'text' ? handleBulkUpload : bulkUploadMode === 'ai' ? handleAIBulkUpload : handleJsonBulkUpload}
                    className="flex-1 py-1.5 border border-td-text text-td-text text-td-sm hover:bg-td-hover disabled:opacity-30"
                    disabled={bulkUploadMode === 'text' ? getTaskPreview(bulkTasksInput).length === 0 : bulkUploadMode === 'ai' ? aiBulkTasks.length === 0 : jsonParsedTasks.length === 0}
                  >
                    Upload {bulkUploadMode === 'text' ? getTaskPreview(bulkTasksInput).length : bulkUploadMode === 'ai' ? aiBulkTasks.length : jsonParsedTasks.length}
                  </button>
                  <button
                    onClick={closeBulkUploadModal}
                    className="flex-1 py-1.5 border border-td-border text-td-muted text-td-sm hover:bg-td-hover"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* AI Task Generator Modal */}
      <AITaskGenerator
        isOpen={isAIGenOpen}
        onClose={() => { setIsAIGenOpen(false); setAiWorkspaceId(null); }}
        onTasksApproved={handleAITasksApproved}
      />

      <WorkspacePicker
        isOpen={isAddPickerOpen}
        onClose={() => finishAddPicker(null)}
        onChoose={(workspaceId) => finishAddPicker(workspaceId)}
        title="Add to which workspace?"
      />

      <WorkspaceDialog
        isOpen={Boolean(workspaceDialog)}
        mode={workspaceDialog?.mode || "create"}
        workspace={workspaceDialog?.workspace || null}
        onClose={() => setWorkspaceDialog(null)}
        onSaved={(workspace) => {
          if (workspace?.$id && workspaceDialog?.mode === "create") {
            setSearchParams({ workspace: workspace.$id }, { replace: true });
          }
        }}
      />

      <WorkspaceManageDialog
        isOpen={isManageOpen}
        onClose={() => setIsManageOpen(false)}
        onCreate={() => {
          setIsManageOpen(false);
          setWorkspaceDialog({ mode: "create", workspace: null });
        }}
        onRename={(workspace) => {
          setIsManageOpen(false);
          setWorkspaceDialog({ mode: "rename", workspace });
        }}
        onShare={(workspace) => {
          setIsManageOpen(false);
          setShareTarget(workspace);
        }}
        onDelete={(workspace) => {
          setIsManageOpen(false);
          setDeleteTarget(workspace);
        }}
        onBoard={(workspace) => {
          setIsManageOpen(false);
          setBoardTarget(workspace);
        }}
        onMigrate={() => {
          setIsManageOpen(false);
          setIsMigrationOpen(true);
        }}
      />

      <WorkspaceBoardDialog
        isOpen={Boolean(boardTarget)}
        workspace={boardTarget}
        onClose={() => setBoardTarget(null)}
      />

      <WorkspaceShareDialog
        isOpen={Boolean(shareTarget)}
        workspace={shareTarget}
        onClose={() => setShareTarget(null)}
      />

      <WorkspaceDeleteDialog
        isOpen={Boolean(deleteTarget)}
        workspace={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={() => {
          setDeleteTarget(null);
        }}
      />

      <WorkspaceMigrationDialog
        isOpen={isMigrationOpen}
        onClose={() => setIsMigrationOpen(false)}
      />

      {/* Edit Task Modal — responsive: bottom sheet on small screens, centered sheet on md+ */}
      {isEditModalOpen && editingTask && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center safe-area-overlay sm:items-center sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-task-title"
        >
          <div className="absolute inset-0 bg-black/30 backdrop-blur-[2px] sm:bg-black/25" aria-hidden />

          <div
            ref={editModalRef}
            tabIndex={-1}
            className="edit-task-modal relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-td-border bg-td-bg outline-none sm:max-h-[min(90vh,900px)] sm:max-w-[820px]"
          >
            <header className="flex flex-shrink-0 items-center justify-between gap-4 border-b border-td-border bg-td-bg px-5 py-4 sm:px-6 sm:py-5">
              <h3
                id="edit-task-title"
                className="min-w-0 truncate text-[15px] font-semibold tracking-[-0.01em] text-td-text sm:text-[17px]"
              >
                Edit task
              </h3>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-lg text-td-faint transition-colors hover:bg-td-hover hover:text-td-text sm:h-9 sm:w-9"
                aria-label="Close"
              >
                <FontAwesomeIcon icon={faTimes} className="h-3.5 w-3.5" />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              <div className="grid grid-cols-1 md:grid-cols-12">
                {/* Main column: title, description, checklist */}
                <div className="space-y-6 px-5 py-5 sm:px-6 sm:py-6 md:col-span-7 md:pr-7">
                  <div>
                    <label htmlFor="edit-task-title-input" className="mb-2 block text-td-sm font-medium text-td-muted">
                      Title
                    </label>
                    <input
                      id="edit-task-title-input"
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="etm-control text-[15px] font-medium"
                      autoComplete="off"
                    />
                  </div>

                  <div>
                    <label htmlFor="edit-task-description" className="mb-2 block text-td-sm font-medium text-td-muted">
                      Description
                    </label>
                    <textarea
                      id="edit-task-description"
                      value={editDescription}
                      onChange={(e) => setEditDescription(e.target.value)}
                      rows={4}
                      className="etm-control text-td-sm"
                      placeholder="Optional notes, links…"
                    />
                  </div>

                  <div>
                    <span className="mb-3 block text-td-base font-semibold tracking-[-0.01em] text-td-text">
                      Checklist (subtasks)
                    </span>
                    {editSubtasks.length > 0 && (
                      <ul className="mb-3 list-none space-y-1 p-0 m-0">
                        {editSubtasks.map((item, idx) => (
                          <li
                            key={idx}
                            className="group flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-td-hover"
                          >
                            <input
                              type="checkbox"
                              checked={item.done}
                              onChange={() => {
                                const updated = [...editSubtasks];
                                updated[idx] = { ...updated[idx], done: !updated[idx].done };
                                setEditSubtasks(updated);
                              }}
                              className="h-4 w-4 flex-shrink-0 cursor-pointer accent-current"
                              aria-label={`Done: ${item.text}`}
                            />
                            <span className={`min-w-0 flex-1 break-words text-td-sm ${item.done ? 'line-through text-td-faint' : 'text-td-text'}`}>
                              {item.text}
                            </span>
                            <div className="flex flex-shrink-0 items-center gap-0.5 opacity-70 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                              {idx > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...editSubtasks];
                                    [updated[idx - 1], updated[idx]] = [updated[idx], updated[idx - 1]];
                                    setEditSubtasks(updated);
                                  }}
                                  className="flex h-10 w-10 items-center justify-center rounded-md text-td-faint transition-colors hover:bg-td-border hover:text-td-text sm:h-8 sm:w-8"
                                  aria-label="Move item up"
                                >
                                  <FontAwesomeIcon icon={faArrowUp} className="h-3 w-3" />
                                </button>
                              )}
                              {idx < editSubtasks.length - 1 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const updated = [...editSubtasks];
                                    [updated[idx], updated[idx + 1]] = [updated[idx + 1], updated[idx]];
                                    setEditSubtasks(updated);
                                  }}
                                  className="flex h-10 w-10 items-center justify-center rounded-md text-td-faint transition-colors hover:bg-td-border hover:text-td-text sm:h-8 sm:w-8"
                                  aria-label="Move item down"
                                >
                                  <FontAwesomeIcon icon={faArrowDown} className="h-3 w-3" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setEditSubtasks(editSubtasks.filter((_, i) => i !== idx))}
                                className="flex h-10 w-10 items-center justify-center rounded-md text-td-faint transition-colors hover:bg-td-border hover:text-red-500 sm:h-8 sm:w-8"
                                aria-label={`Remove ${item.text}`}
                              >
                                <FontAwesomeIcon icon={faTrash} className="h-3 w-3" />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                    <input
                      type="text"
                      value={newSubtaskText}
                      onChange={(e) => setNewSubtaskText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const text = newSubtaskText.trim();
                          if (text) {
                            setEditSubtasks([...editSubtasks, { text, done: false }]);
                            setNewSubtaskText("");
                          }
                        }
                      }}
                      placeholder="Add item (enter)"
                      aria-label="Add checklist item"
                      className="etm-control etm-control-dashed mt-3 text-td-sm"
                    />
                  </div>
                </div>

                {/* Side column: properties & schedule */}
                <aside className="space-y-6 border-t border-td-border px-5 py-5 sm:px-6 sm:py-6 md:col-span-5 md:border-l md:border-t-0 md:pl-7">
                  <div>
                    <span className="mb-3 block text-td-base font-semibold tracking-[-0.01em] text-td-text">
                      Properties
                    </span>
                    <div className="space-y-5">
                      <div>
                        <label htmlFor="edit-task-workspace" className="mb-2 block text-td-sm font-medium text-td-muted">
                          Workspace
                        </label>
                        <WorkspaceSelect
                          id="edit-task-workspace"
                          value={editWorkspaceId}
                          onChange={setEditWorkspaceId}
                          onOpenChange={(open) => {
                            editWorkspaceMenuOpenRef.current = open;
                          }}
                        />
                      </div>

                      <div>
                        <label htmlFor="edit-task-tag-input" className="mb-2 block text-td-sm font-medium text-td-muted">
                          Tags
                        </label>
                        <div
                          className="etm-tag-field"
                          onClick={() => editTagInputRef.current?.focus()}
                        >
                          {editTags.map((tag) => (
                            <TaskTag key={tag} tag={tag} onRemove={(t) => setEditTags(editTags.filter(x => x !== t))} />
                          ))}
                          <input
                            ref={editTagInputRef}
                            id="edit-task-tag-input"
                            type="text"
                            value={editCustomTagInput}
                            onChange={(e) => setEditCustomTagInput(e.target.value)}
                            onKeyDown={(e) => handleCustomTagAdd(e, true)}
                            placeholder="Type tag, press Enter"
                            className="text-td-xs text-td-text placeholder:text-td-faint"
                          />
                        </div>
                        <div className="etm-tag-suggestions mt-2 flex max-h-[120px] flex-wrap gap-1.5 overflow-y-auto">
                          {(workspaceTagPool.length ? workspaceTagPool : PREDEFINED_TAGS).filter((tag) => !editTags.includes(tag)).slice(0, 12).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => {
                                if (!editTags.includes(tag)) setEditTags([...editTags, tag]);
                              }}
                              className="rounded-[6px] border border-td-border px-2.5 py-1 text-td-xs text-td-muted transition-colors hover:bg-td-hover hover:text-td-text"
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div>
                    <span className="mb-3 block text-td-base font-semibold tracking-[-0.01em] text-td-text">
                      Schedule
                    </span>
                    <div className="space-y-5">
                      <div>
                        <label htmlFor="edit-task-due" className="mb-2 block text-td-sm font-medium text-td-muted">
                          Due date
                        </label>
                        <div className="relative">
                          <FontAwesomeIcon
                            icon={faCalendarAlt}
                            className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-td-faint"
                          />
                          <input
                            id="edit-task-due"
                            type="date"
                            value={editDueDate}
                            onChange={(e) => setEditDueDate(e.target.value)}
                            className="etm-control etm-control-icon text-td-sm"
                          />
                        </div>
                      </div>
                      <div>
                        <label htmlFor="edit-task-repeat" className="mb-2 block text-td-sm font-medium text-td-muted">
                          Repeat
                        </label>
                        <div className="relative">
                          <FontAwesomeIcon
                            icon={faSync}
                            className="pointer-events-none absolute left-3 top-1/2 h-3 w-3 -translate-y-1/2 text-td-faint"
                          />
                          <select
                            id="edit-task-repeat"
                            value={editRecurrence}
                            onChange={(e) => setEditRecurrence(e.target.value)}
                            className="etm-control etm-control-icon text-td-sm"
                          >
                            <option value="">No repeat</option>
                            <option value="daily">Daily</option>
                            <option value="weekly">Weekly</option>
                            <option value="biweekly">Bi-weekly</option>
                            <option value="monthly">Monthly</option>
                            <option value="quarterly">Quarterly</option>
                            <option value="yearly">Yearly</option>
                          </select>
                        </div>
                        {editRecurrence && !editDueDate && (
                          <p className="mt-2 text-td-xs text-td-muted">Recurring task starts today</p>
                        )}
                      </div>
                      <div>
                        <span className="mb-2 block text-td-sm font-medium text-td-muted">
                          Severity
                        </span>
                        <SeverityControl
                          value={editSeverity}
                          onChange={setEditSeverity}
                          label={null}
                          hint
                          className="etm-severity"
                        />
                      </div>
                    </div>
                  </div>
                </aside>
              </div>
            </div>

            <footer className="flex flex-shrink-0 items-center justify-end gap-2 border-t border-td-border bg-td-bg px-5 py-3.5 pb-[max(0.875rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-4">
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="h-11 rounded-lg px-4 text-td-sm font-medium text-td-muted transition-colors hover:bg-td-hover hover:text-td-text sm:h-10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEdit}
                disabled={!editTitle.trim()}
                className="h-11 rounded-lg border border-td-text bg-td-text px-4 text-td-sm font-medium text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40 sm:h-10"
              >
                Save changes
              </button>
            </footer>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(taskToDelete)}
        title="Delete task?"
        description={
          taskToDelete
            ? `“${taskToDelete.title}” will be permanently deleted. This can’t be undone.`
            : ''
        }
        confirmLabel="Delete task"
        isBusy={isDeletingTask}
        onConfirm={handleConfirmDeleteTask}
        onCancel={() => setTaskToDelete(null)}
      />

      {/* Recurring Task Info Modal */}
      {showRecurringInfo && (
        <div className="fixed inset-0 bg-black/15 flex items-center justify-center z-50 safe-area-overlay">
          <div className="bg-td-bg border border-td-border max-w-xl w-full max-h-[90vh] overflow-y-auto">
            <div className="p-5">
              <div className="flex justify-between items-center mb-4">
                <h3 className="text-td-base font-medium text-td-text">Recurring Tasks</h3>
                <button onClick={() => setShowRecurringInfo(false)} className="text-td-faint hover:text-td-text">
                  <FontAwesomeIcon icon={faTimes} className="h-3 w-3" />
                </button>
              </div>

              <div className="space-y-4 text-td-sm text-td-muted">
                <div>
                  <h4 className="font-medium text-td-text mb-1">Date-Sensitive Tasks</h4>
                  <p>Tags like birthday, anniversary, bills, rent, mortgage always reschedule to the same date.</p>
                  <p className="text-td-xs text-td-faint mt-1">Example: "Mom's Birthday" due Jan 15 → Jan 15 next year, even if completed late.</p>
                </div>

                <div>
                  <h4 className="font-medium text-td-text mb-1">Regular Tasks</h4>
                  <p>Reschedule based on completion date.</p>
                  <p className="text-td-xs text-td-faint mt-1">Example: "Clean garage" (weekly) done Wed → next Wed.</p>
                </div>

                <div>
                  <h4 className="font-medium text-td-text mb-1">Patterns</h4>
                  <div className="grid grid-cols-3 gap-1 text-td-xs">
                    <span>Daily: every day</span>
                    <span>Weekly: 7 days</span>
                    <span>Biweekly: 14 days</span>
                    <span>Monthly: same date</span>
                    <span>Quarterly: 3 months</span>
                    <span>Yearly: same date</span>
                  </div>
                </div>

                <div className="text-td-xs text-td-faint">
                  Leap years handled automatically (Feb 29 → Feb 28).
                </div>
              </div>

              <div className="mt-4 pt-2 border-t border-td-border flex justify-end">
                <button
                  onClick={() => setShowRecurringInfo(false)}
                  className="px-3 py-1 border border-td-text text-td-text text-td-sm hover:bg-td-hover"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
