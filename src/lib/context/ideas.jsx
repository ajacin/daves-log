import { createContext, useContext, useEffect, useState, useCallback, useRef } from "react";
import { databases } from "../appwrite";
import { ID, Query } from "appwrite";
import { useUser } from "./user";
import { useWorkspaces } from "./workspaces";
import { logAction, determineAction, extractRelevantBefore } from "../activityLogger";
import { normalizeSeverity } from "../utils/taskSyntax";
import { ALL_WORKSPACES_ID, personalWorkspaceId } from "../constants/workspaces";
import { effectiveWorkspaceId } from "../workspaces/scope";
import { taskPermissions } from "../workspaces/permissions";

export const DATABASE_ID = process.env.REACT_APP_DATABASE_ID; // Replace with your database ID
export const COLLECTION_ID = process.env.REACT_APP_COLLECTION_ID_IDEAS_TRACKER;

// Format a Date as YYYY-MM-DD in local time (avoids UTC day shifts from toISOString)
const toLocalDateString = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Parse dueDate string to local midnight without UTC conversion
const parseDueDateToLocal = (dueDateStr) => {
  if (!dueDateStr) return null;
  try {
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

const IdeasContext = createContext();

export function useIdeas() {
  return useContext(IdeasContext);
}

export function IdeasProvider(props) {
  const [ideas, setIdeas] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [hasPermission, setHasPermission] = useState(true);
  const { current: user } = useUser();

  // To avoid circular dependencies, declare this function first but define it later
  const createNextRecurringTaskRef = useRef(null);

  const handleError = useCallback((error) => {
    console.error("Operation error:", error);
    if (
      error.code === 403 ||
      error.message?.toLowerCase().includes("permission denied") ||
      error.message?.toLowerCase().includes("not authorized")
    ) {
      setHasPermission(false);
      setError(null);
    } else {
      setError(error.message);
    }
  }, []);

  const init = useCallback(async () => {
    if (!user) {
      setIdeas([]);
      setIsLoading(false);
      setError(null);
      return;
    }

    try {
      setIsLoading(true);
      setError(null);
      
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      // Appwrite returns only tasks this user is permitted to read, but the
      // collection can still hold more than one page. Page through it so
      // workspace scoping and migration see every task (bounded for safety).
      const PAGE_SIZE = 100;
      const MAX_TASKS = 5000;
      let allTasks = [];
      let cursor = null;

      while (allTasks.length < MAX_TASKS) {
        const queries = [
          Query.orderDesc("$createdAt"),
          Query.limit(PAGE_SIZE),
        ];
        if (cursor) queries.push(Query.cursorAfter(cursor));

        const response = await databases.listDocuments(
          DATABASE_ID,
          COLLECTION_ID,
          queries
        );
        const page = response?.documents || [];
        allTasks = allTasks.concat(page);

        if (page.length < PAGE_SIZE) break;
        cursor = page[page.length - 1].$id;
      }

      if (allTasks.length >= MAX_TASKS) {
        console.warn(
          `Task fetch hit the ${MAX_TASKS}-document safety cap; older tasks may be omitted.`
        );
      }

      setHasPermission(true);

      // Keep incomplete tasks, plus completed tasks completed today. A missing
      // completedAt must not fall back to $updatedAt: migration and edits bump
      // $updatedAt and would otherwise resurface old completed tasks.
      const filteredTasks = allTasks.filter((task) => {
        if (!task.completed) return true;
        if (!task.completedAt) return false;

        const completionDate = new Date(task.completedAt);
        return (
          !Number.isNaN(completionDate.getTime()) && completionDate >= today
        );
      });

      const sortedTasks = filteredTasks.sort(
        (a, b) => new Date(b.$createdAt) - new Date(a.$createdAt)
      );

      setIdeas(sortedTasks);

    } catch (error) {
      handleError(error);
      setIdeas([]);
    } finally {
      setIsLoading(false);
    }
  }, [user, handleError]);

  const add = useCallback(async (idea, meta) => {
    if (!hasPermission) return false;
    try {
      const workspaceState = useWorkspaces.getState();
      const ownerId = idea.userId || user?.$id;
      let workspaceId = idea.workspaceId;

      if (!workspaceId || workspaceId === ALL_WORKSPACES_ID) {
        workspaceId = ownerId
          ? personalWorkspaceId(ownerId)
          : workspaceState.getCreationWorkspaceId();

        if (process.env.NODE_ENV !== 'production') {
          console.warn(
            'Task created without a concrete workspaceId; using Personal.',
            idea.title
          );
        }
      }

      const workspace = workspaceState.getWorkspace(workspaceId);
      const permissions = taskPermissions(workspace, ownerId);

      // Ensure tags is an array and completed has a default value
      const ideaWithDefaults = {
        ...idea,
        workspaceId,
        tags: idea.tags || [],
        completed: idea.completed || false,
        dueDate: idea.dueDate || null,
        recurrence: idea.recurrence || null,
        subtasks: idea.subtasks || null,
        severity: normalizeSeverity(idea.severity)
      };

      const response = await databases.createDocument(
        DATABASE_ID,
        COLLECTION_ID,
        ID.unique(),
        ideaWithDefaults,
        permissions
      );

      if (response && response.$id) {
        setIdeas((prev) => [response, ...prev]);
        logAction({
          action: meta?.source === 'auto-recurring' ? 'recurring_task_created' : 'task_created',
          taskId: response.$id,
          taskTitle: ideaWithDefaults.title,
          userId: ideaWithDefaults.userId,
          userName: ideaWithDefaults.userName,
          before: null,
          after: ideaWithDefaults,
          meta,
        });
        return true;
      }
      return false;
    } catch (error) {
      handleError(error);
      return false;
    }
  }, [hasPermission, handleError, user]);

  const remove = useCallback(async (id, meta) => {
    if (!hasPermission) return false;
    try {
      const task = ideas.find((i) => i.$id === id);
      await databases.deleteDocument(DATABASE_ID, COLLECTION_ID, id);
      setIdeas((prev) => prev.filter((idea) => idea.$id !== id));
      if (task) {
        logAction({
          action: 'task_deleted',
          taskId: id,
          taskTitle: task.title,
          userId: task.userId,
          userName: task.userName,
          before: { title: task.title, description: task.description, tags: task.tags, dueDate: task.dueDate, completed: task.completed, recurrence: task.recurrence, severity: task.severity },
          after: null,
          meta,
        });
      }
      return true;
    } catch (error) {
      handleError(error);
      return false;
    }
  }, [ideas, hasPermission, handleError]);

  const update = useCallback(async (id, updates, meta) => {
    if (!hasPermission) return false;
    try {
      const task = ideas.find((i) => i.$id === id);

      let permissions;
      if (Object.prototype.hasOwnProperty.call(updates, 'workspaceId')) {
        const workspaceId = updates.workspaceId;
        if (!workspaceId || workspaceId === ALL_WORKSPACES_ID) return false;

        const workspace = useWorkspaces.getState().getWorkspace(workspaceId);
        if (!workspace) return false;

        permissions = taskPermissions(
          workspace,
          task?.userId || user?.$id
        );
      }

      const response = await databases.updateDocument(
        DATABASE_ID,
        COLLECTION_ID,
        id,
        updates,
        permissions
      );
      setIdeas((prev) =>
        prev.map((idea) => (idea.$id === id ? response : idea))
      );
      const action = determineAction(updates);
      const before = extractRelevantBefore(task, updates);
      logAction({
        action,
        taskId: id,
        taskTitle: task?.title || response.title,
        userId: user?.$id,
        userName: user?.name,
        before,
        after: updates,
        meta,
      });
      return true;
    } catch (error) {
      handleError(error);
      return false;
    }
  }, [ideas, user, hasPermission, handleError]);

  // Define the createNextRecurringTask function
  createNextRecurringTaskRef.current = async (completedTask, completionDate) => {
    try {
      const completionDateTime = new Date(completionDate);
      let nextDueDate = null;
      
      // Check if this is a birthday or anniversary task
      const isBirthdayTask = completedTask.tags?.includes('birthday') || 
                           completedTask.title?.toLowerCase().includes('birthday') ||
                           completedTask.tags?.includes('anniversary') ||
                           completedTask.title?.toLowerCase().includes('anniversary');
      
      // Check if this is a date-sensitive task (should maintain original date)
      const isDateSensitiveTask = isBirthdayTask || 
                                completedTask.tags?.includes('bills') ||
                                completedTask.tags?.includes('rent') ||
                                completedTask.tags?.includes('mortgage') ||
                                completedTask.title?.toLowerCase().includes('rent') ||
                                completedTask.title?.toLowerCase().includes('mortgage') ||
                                completedTask.title?.toLowerCase().includes('bill') ||
                                completedTask.title?.toLowerCase().includes('payment') ||
                                completedTask.title?.toLowerCase().includes('due');
      
      // For date-sensitive tasks, use original due date to maintain exact recurring dates
      // For other tasks, use completion date to allow flexible scheduling
      const baseDate = (isDateSensitiveTask && completedTask.dueDate)
        ? (parseDueDateToLocal(completedTask.dueDate) || completionDateTime)
        : completionDateTime;
      
      // Note: Date-sensitive tasks use original due date for precise recurring dates
      
      // Calculate the next due date based on recurrence pattern
      switch (completedTask.recurrence) {
        case 'daily':
          nextDueDate = new Date(completionDateTime); // Always use completion date for daily
          nextDueDate.setDate(nextDueDate.getDate() + 1);
          break;
        case 'weekly':
          nextDueDate = new Date(completionDateTime); // Always use completion date for weekly
          nextDueDate.setDate(nextDueDate.getDate() + 7);
          break;
        case 'biweekly':
          nextDueDate = new Date(completionDateTime); // Always use completion date for biweekly
          nextDueDate.setDate(nextDueDate.getDate() + 14);
          break;
        case 'monthly':
          nextDueDate = new Date(baseDate);
          nextDueDate.setMonth(nextDueDate.getMonth() + 1);
          
          // Handle month-end edge cases (e.g., Jan 31 -> Feb 28/29)
          if (baseDate.getDate() > 28) {
            const lastDayOfMonth = new Date(nextDueDate.getFullYear(), nextDueDate.getMonth() + 1, 0).getDate();
            if (baseDate.getDate() > lastDayOfMonth) {
              nextDueDate.setDate(lastDayOfMonth);
            }
          }
          break;
        case 'quarterly':
          nextDueDate = new Date(baseDate);
          nextDueDate.setMonth(nextDueDate.getMonth() + 3);
          break;
        case 'yearly':
          nextDueDate = new Date(baseDate);
          nextDueDate.setFullYear(nextDueDate.getFullYear() + 1);
          
          // Handle leap year edge case (Feb 29 -> Feb 28 in non-leap years)
          if (baseDate.getMonth() === 1 && baseDate.getDate() === 29) {
            // If original date was Feb 29 and next year is not a leap year
            if (nextDueDate.getMonth() !== 1) {
              nextDueDate.setMonth(1, 28); // Set to Feb 28
            }
          }
          break;
        default:
          return; // No valid recurrence pattern
      }
      
      // Create a new task with the same details but a new due date
      const existingTags = completedTask.tags || [];
      const tagsWithRecurring = existingTags.includes('recurring') 
        ? existingTags 
        : [...existingTags, 'recurring'];
        
      const newTask = {
        userId: completedTask.userId,
        userName: completedTask.userName,
        title: completedTask.title,
        description: completedTask.description || "",
        entryDate: new Date().toISOString(),
        tags: tagsWithRecurring,
        dueDate: toLocalDateString(nextDueDate),
        completed: false,
        recurrence: completedTask.recurrence,
        severity: normalizeSeverity(completedTask.severity),
        workspaceId: effectiveWorkspaceId(completedTask),
        parentTaskId: completedTask.$id, // Reference to the original task
        subtasks: null // Clear checklist for next occurrence
      };
      
      await add(newTask, { source: 'auto-recurring', parentTaskId: completedTask.$id, recurrence: completedTask.recurrence });

    } catch (error) {
      console.error("Error creating recurring task:", error);
    }
  };

  const toggleComplete = useCallback(async (id) => {
    if (!hasPermission) return false;
    try {
      const idea = ideas.find((i) => i.$id === id);
      if (idea) {
        // Store completion date to use for recurring task
        const now = new Date();
        const completedAt = now.toISOString();
        
        // Update the completed status and completedAt timestamp
        const updates = {
          completed: !idea.completed,
          completedAt: !idea.completed ? completedAt : null
        };
        
        const success = await update(id, updates, { source: 'toggle-complete' });

        // If task was marked as complete and has recurrence pattern, create the next instance
        if (success && !idea.completed && idea.recurrence && createNextRecurringTaskRef.current) {
          await createNextRecurringTaskRef.current(idea, completedAt);
        }
        
        return success;
      }
      return false;
    } catch (error) {
      handleError(error);
      return false;
    }
  }, [ideas, update, hasPermission, handleError]);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <IdeasContext.Provider 
      value={{ 
        current: ideas, 
        add, 
        remove, 
        update, 
        toggleComplete, 
        init,
        isLoading,
        error,
        hasPermission,
        retry: init
      }}
    >
      {props.children}
    </IdeasContext.Provider>
  );
}
