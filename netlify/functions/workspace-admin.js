/**
 * Netlify Function: workspace administration.
 *
 * Backend-enforced workspace sharing. All writes that change document
 * permissions, create teams, resolve emails, or migrate legacy tasks run here
 * with the Appwrite server API key. The caller is authenticated with the
 * Appwrite user JWT (`X-Appwrite-JWT`).
 *
 * Env vars required (Netlify dashboard):
 *   APPWRITE_PROJECT_ID
 *   APPWRITE_API_KEY
 *   APPWRITE_DATABASE_ID
 *   APPWRITE_IDEAS_COLLECTION_ID
 *   APPWRITE_WORKSPACES_COLLECTION_ID
 *   APPWRITE_ENDPOINT            - optional, defaults to cloud
 */

const crypto = require("crypto");

const ENDPOINT =
  process.env.APPWRITE_ENDPOINT ||
  process.env.REACT_APP_ENDPOINT ||
  "https://cloud.appwrite.io/v1";
const PROJECT = process.env.APPWRITE_PROJECT_ID || process.env.REACT_APP_PROJECT_ID;
const API_KEY = process.env.APPWRITE_API_KEY;
const DB = process.env.APPWRITE_DATABASE_ID || process.env.REACT_APP_DATABASE_ID;
const IDEAS =
  process.env.APPWRITE_IDEAS_COLLECTION_ID ||
  process.env.REACT_APP_COLLECTION_ID_IDEAS_TRACKER;
const WORKSPACES =
  process.env.APPWRITE_WORKSPACES_COLLECTION_ID ||
  process.env.REACT_APP_COLLECTION_ID_WORKSPACES;

const PAGE_SIZE = 50;
const SHOPPING_ID = "shopping";
const HOUSEHOLD_ID = "household";
const VIS = { PRIVATE: "private", SHARED: "shared", HOUSEHOLD: "household" };
const STRATEGIES = new Set(["by-creator", "household"]);

const {
  taskPermissions,
  workspacePermissions,
} = require("../lib/appwrite");

// ─── HTTP helpers ────────────────────────────────────────────

/**
 * CORS is an allowlist, not the security boundary. The JWT is. Never reflect
 * an arbitrary origin.
 */
function allowedOrigin(event) {
  const origin = event.headers?.origin;
  if (!origin) return null;

  const allowed = new Set();
  for (const value of [
    process.env.ALLOWED_ORIGINS,
    process.env.URL,
    process.env.DEPLOY_URL,
    process.env.DEPLOY_PRIME_URL,
  ]) {
    String(value || "")
      .split(",")
      .map((item) => item.trim().replace(/\/$/, ""))
      .filter(Boolean)
      .forEach((item) => allowed.add(item));
  }

  if (process.env.CONTEXT !== "production") {
    [
      "http://localhost:3000",
      "http://localhost:8888",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:8888",
    ].forEach((item) => allowed.add(item));
  }

  return allowed.has(origin.replace(/\/$/, "")) ? origin : null;
}

function corsHeaders(event) {
  const headers = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Appwrite-JWT",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
    "Content-Type": "application/json",
    Vary: "Origin",
  };
  const origin = allowedOrigin(event);
  if (origin) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

function reply(event, status, body) {
  return {
    statusCode: status,
    headers: corsHeaders(event),
    body: JSON.stringify(body),
  };
}

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function isConflict(error) {
  return error.status === 409 || error.code === 409;
}

function isNotFound(error) {
  return error.status === 404 || error.code === 404;
}

// ─── Appwrite REST helpers ───────────────────────────────────

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${ENDPOINT}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Appwrite-Project": PROJECT,
      "X-Appwrite-Key": API_KEY,
      // Keep the legacy query syntax used by the app's Appwrite SDK.
      // Without this header the server parses the new TablesDB query format
      // and rejects queries like limit(1) / isNull("workspaceId").
      "X-Appwrite-Response-Format": "1.4.0",
    },
    body: body == null ? undefined : JSON.stringify(body),
  });

  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { message: text };
    }
  }

  if (!res.ok) {
    const error = new Error(
      data.message || `Appwrite request failed (${res.status})`
    );
    error.status = res.status;
    error.code = data.code;
    throw error;
  }

  return data;
}

async function verifyCaller(event) {
  const jwt =
    event.headers["x-appwrite-jwt"] || event.headers["X-Appwrite-JWT"] || "";
  if (!jwt) throw httpError(401, "Missing session token. Please sign in again.");

  let res;
  try {
    res = await fetch(`${ENDPOINT}/account`, {
      headers: {
        "X-Appwrite-Project": PROJECT,
        "X-Appwrite-JWT": jwt,
        "X-Appwrite-Response-Format": "1.4.0",
      },
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw httpError(503, "Unable to verify your session. Try again.");
  }

  if (!res.ok) {
    throw httpError(401, "Your session has expired. Please sign in again.");
  }

  const account = await res.json().catch(() => null);
  if (!account || !account.$id) {
    throw httpError(401, "Your session has expired. Please sign in again.");
  }
  return account;
}

function queryString(queries) {
  return queries
    .map((query) => `queries[]=${encodeURIComponent(query)}`)
    .join("&");
}

const query = {
  equal: (attribute, values) => `equal("${attribute}", ${JSON.stringify(values)})`,
  isNull: (attribute) => `isNull("${attribute}")`,
  limit: (value) => `limit(${value})`,
  offset: (value) => `offset(${value})`,
  cursorAfter: (id) => `cursorAfter("${id}")`,
  orderAsc: (attribute) => `orderAsc("${attribute}")`,
};

async function listDocuments(collectionId, queries = []) {
  const qs = queryString(queries);
  return api(
    `/databases/${DB}/collections/${collectionId}/documents${qs ? `?${qs}` : ""}`
  );
}

async function getDocumentOrNull(collectionId, documentId) {
  try {
    return await api(
      `/databases/${DB}/collections/${collectionId}/documents/${documentId}`
    );
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

async function createDocument(collectionId, documentId, data, permissions) {
  return api(`/databases/${DB}/collections/${collectionId}/documents`, {
    method: "POST",
    body: { documentId, data, permissions },
  });
}

async function updateDocument(
  collectionId,
  documentId,
  data,
  permissions
) {
  const body = { data };
  if (permissions) body.permissions = permissions;
  return api(
    `/databases/${DB}/collections/${collectionId}/documents/${documentId}`,
    { method: "PATCH", body }
  );
}

async function deleteDocument(collectionId, documentId) {
  return api(
    `/databases/${DB}/collections/${collectionId}/documents/${documentId}`,
    { method: "DELETE" }
  );
}

async function lockCollection(collectionId) {
  // `documentSecurity: true` is what makes document permissions authoritative.
  return api(`/databases/${DB}/collections/${collectionId}`, {
    method: "PUT",
    body: {
      documentSecurity: true,
      permissions: ['create("users")'],
    },
  });
}

// ─── Workspace data helpers ──────────────────────────────────

function personalWorkspaceId(userId) {
  return `personal_${userId}`;
}

function workWorkspaceId(userId) {
  return `work_${userId}`;
}

/**
 * Personal and Work are permanent fixtures of every account. They must never
 * be deleted. Match the fixed user-scoped IDs, falling back to the reserved
 * name for legacy rows that predate the fixed IDs.
 */
function isProtectedWorkspace(workspace, userId) {
  if (!workspace) return false;

  const id = typeof workspace === "string" ? workspace : workspace.$id;
  const nameLower =
    typeof workspace === "string"
      ? ""
      : String(workspace.nameLower || workspace.name || "").trim().toLowerCase();

  if (
    userId &&
    (id === personalWorkspaceId(userId) || id === workWorkspaceId(userId))
  ) {
    return true;
  }

  return nameLower === "personal" || nameLower === "work";
}

function parseSharedWith(value) {
  try {
    const parsed = JSON.parse(value || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function serializeSharedWith(entries) {
  return JSON.stringify(entries);
}

function personalWorkspaceData(ownerId, ownerName = "", ownerEmail = "") {
  return {
    name: "Personal",
    nameLower: "personal",
    ownerId,
    ownerName,
    ownerEmail,
    visibility: VIS.PRIVATE,
    sharedWith: "[]",
    teamPermissionsApplied: false,
    color: "#2563eb",
    sortOrder: 0,
    isSystem: false,
  };
}

function workWorkspaceData(ownerId, ownerName = "", ownerEmail = "") {
  return {
    name: "Work",
    nameLower: "work",
    ownerId,
    ownerName,
    ownerEmail,
    visibility: VIS.PRIVATE,
    sharedWith: "[]",
    teamPermissionsApplied: false,
    color: "#475569",
    sortOrder: 1,
    isSystem: false,
  };
}

function shoppingWorkspaceData() {
  return {
    name: "Shopping",
    nameLower: "shopping",
    ownerId: "system",
    ownerName: "",
    ownerEmail: "",
    visibility: VIS.HOUSEHOLD,
    sharedWith: "[]",
    teamPermissionsApplied: true,
    color: "#16a34a",
    sortOrder: 999,
    isSystem: true,
  };
}

function householdWorkspaceData(ownerId, ownerName = "", ownerEmail = "", name = "Household") {
  return {
    name,
    nameLower: name.toLowerCase(),
    ownerId,
    ownerName,
    ownerEmail,
    visibility: VIS.HOUSEHOLD,
    sharedWith: "[]",
    teamPermissionsApplied: false,
    color: "#0d9488",
    sortOrder: 2,
    isSystem: false,
  };
}

async function findWorkspaceByOwnerAndName(ownerId, nameLower) {
  const result = await listDocuments(WORKSPACES, [
    query.equal("ownerId", [ownerId]),
    query.equal("nameLower", [nameLower]),
    query.limit(1),
  ]);
  return result.documents?.[0] || null;
}

async function ensureWorkspace(workspaceId, data) {
  const existing = await getDocumentOrNull(WORKSPACES, workspaceId);
  if (existing) return existing;

  try {
    return await createDocument(
      WORKSPACES,
      workspaceId,
      data,
      workspacePermissions({
        ...data,
        isProtected: isProtectedWorkspace(
          { $id: workspaceId, ...data },
          data.ownerId
        ),
      })
    );
  } catch (error) {
    if (!isConflict(error)) throw error;
    const again = await getDocumentOrNull(WORKSPACES, workspaceId);
    if (again) return again;
    throw error;
  }
}

async function ensureUserWorkspace(ownerId, kind, ownerName = "", ownerEmail = "") {
  const workspaceId =
    kind === "work"
      ? workWorkspaceId(ownerId)
      : personalWorkspaceId(ownerId);
  const nameLower = kind === "work" ? "work" : "personal";

  const existingById = await getDocumentOrNull(WORKSPACES, workspaceId);
  if (existingById) return existingById;

  const existingByName = await findWorkspaceByOwnerAndName(ownerId, nameLower);
  if (existingByName) return existingByName;

  const data =
    kind === "work"
      ? workWorkspaceData(ownerId, ownerName, ownerEmail)
      : personalWorkspaceData(ownerId, ownerName, ownerEmail);

  return ensureWorkspace(workspaceId, data);
}

async function ensureShoppingWorkspace() {
  return ensureWorkspace(SHOPPING_ID, shoppingWorkspaceData());
}

async function ensureHouseholdWorkspace(caller) {
  const existingById = await getDocumentOrNull(WORKSPACES, HOUSEHOLD_ID);
  if (existingById) {
    if (existingById.visibility === VIS.HOUSEHOLD) return existingById;
    return updateDocument(
      WORKSPACES,
      HOUSEHOLD_ID,
      { visibility: VIS.HOUSEHOLD },
      workspacePermissions({
        ownerId: existingById.ownerId,
        visibility: VIS.HOUSEHOLD,
      })
    );
  }

  const existingByName = await findWorkspaceByOwnerAndName(
    caller.$id,
    "household"
  );
  if (existingByName?.visibility === VIS.HOUSEHOLD) return existingByName;

  try {
    return await ensureWorkspace(
      HOUSEHOLD_ID,
      householdWorkspaceData(caller.$id, caller.name, caller.email)
    );
  } catch (error) {
    if (!isConflict(error)) throw error;
    // Name collision on another owner's Household; use a distinct id/name.
    const suffix = Date.now().toString(36).slice(-6);
    const workspaceId = `household_${suffix}`;
    return ensureWorkspace(
      workspaceId,
      householdWorkspaceData(
        caller.$id,
        caller.name,
        caller.email,
        "Household (shared)"
      )
    );
  }
}

// ─── Users / teams ───────────────────────────────────────────

async function findUserByEmail(email) {
  const lower = String(email || "").trim().toLowerCase();
  if (!lower) return null;

  try {
    const result = await api(
      `/users?${queryString([
        query.equal("email", [lower]),
        query.limit(5),
      ])}`
    );
    const exact = (result.users || []).find(
      (user) => String(user.email || "").toLowerCase() === lower
    );
    if (exact) return exact;
  } catch {
    /* fall through to search */
  }

  const result = await api(
    `/users?search=${encodeURIComponent(lower)}&${queryString([query.limit(50)])}`
  );
  return (
    (result.users || []).find(
      (user) => String(user.email || "").toLowerCase() === lower
    ) || null
  );
}

async function ensureMembership(teamId, userId, roles) {
  try {
    await api(`/teams/${teamId}/memberships`, {
      method: "POST",
      body: { roles, userId },
    });
  } catch (error) {
    if (!isConflict(error)) throw error;
  }
}

async function listMemberships(teamId) {
  // Page through every membership. A squatter must not be able to hide
  // behind the first page of results.
  const memberships = [];
  let offset = 0;

  while (offset < 1000) {
    const result = await api(
      `/teams/${teamId}/memberships?${queryString([
        query.limit(100),
        query.offset(offset),
      ])}`
    );
    const page = result.memberships || [];
    memberships.push(...page);

    if (page.length < 100) break;
    offset += 100;
  }

  return memberships;
}

async function deleteMembershipById(teamId, membershipId) {
  await api(`/teams/${teamId}/memberships/${membershipId}`, {
    method: "DELETE",
  });
}

async function deleteTeam(teamId) {
  try {
    await api(`/teams/${teamId}`, { method: "DELETE" });
  } catch (error) {
    if (!isNotFound(error)) throw error;
  }
}

/**
 * Create a team with a server-generated, unguessable ID.
 *
 * The old code reused the workspace document ID as the team ID. Workspace IDs
 * can be predicted (for example `personal_<userId>`), and any signed-in user
 * can create a team with an ID of their choosing, so an attacker could squat
 * the ID and be inside the team when the owner first shared the workspace.
 */
async function createUniqueTeam(name) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const teamId = crypto.randomBytes(16).toString("hex");
    try {
      await api("/teams", {
        method: "POST",
        body: { teamId, name },
      });
      return teamId;
    } catch (error) {
      if (!isConflict(error)) throw error;
    }
  }
  throw httpError(500, "Could not create a secure sharing team");
}

/**
 * Return a team the workspace owner actually controls.
 *
 * Existing workspaces keep their team unless the caller is not an owner of it,
 * in which case we rotate to a fresh server-generated ID. Either way, the
 * share flow prunes any member who is not the owner or an invited user.
 */
async function resolveTeamId(workspace, caller) {
  if (workspace.teamId) {
    let memberships = [];
    try {
      memberships = await listMemberships(workspace.teamId);
    } catch (error) {
      if (!isNotFound(error)) throw error;
    }

    const callerIsOwner = memberships.some(
      (membership) =>
        membership.userId === caller.$id &&
        Array.isArray(membership.roles) &&
        membership.roles.includes("owner")
    );

    if (callerIsOwner) {
      return { teamId: workspace.teamId, rotated: false };
    }

    return { teamId: await createUniqueTeam(workspace.name), rotated: true };
  }

  return { teamId: await createUniqueTeam(workspace.name), rotated: false };
}

/**
 * Remove every team member who is not the workspace owner or an explicitly
 * shared user. This evicts a squatter who joined a predictable team ID.
 */
async function pruneTeamMembers(teamId, ownerId, allowedUserIds) {
  const memberships = await listMemberships(teamId);
  let removed = 0;

  for (const membership of memberships) {
    if (membership.userId === ownerId) continue;
    if (allowedUserIds.has(membership.userId)) continue;
    await deleteMembershipById(teamId, membership.$id);
    removed += 1;
  }

  return removed;
}

/**
 * One-shot hygiene action: prune every shared workspace the caller owns.
 * Use this after deploying the sharing fix so teams created by the old code
 * cannot retain a squatted membership.
 */
async function handleAudit(body, caller) {
  const result = await listDocuments(WORKSPACES, [
    query.equal("ownerId", [caller.$id]),
    query.limit(100),
  ]);

  const workspaces = (result.documents || []).filter(
    (workspace) =>
      workspace.teamId && workspace.visibility === VIS.SHARED && !workspace.isSystem
  );

  let removed = 0;
  for (const workspace of workspaces) {
    const allowed = new Set(
      parseSharedWith(workspace.sharedWith).map((entry) => entry.userId)
    );
    removed += await pruneTeamMembers(
      workspace.teamId,
      workspace.ownerId,
      allowed
    );
  }

  return { done: true, audited: workspaces.length, removed };
}

// ─── Actions ─────────────────────────────────────────────────

async function handleShare(body, caller) {
  const workspaceId = String(body.workspaceId || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const cursor = body.cursor || null;

  if (!workspaceId || !email) {
    throw httpError(400, "workspaceId and email are required");
  }

  const workspace = await getDocumentOrNull(WORKSPACES, workspaceId);
  if (!workspace) throw httpError(404, "Workspace not found");
  if (workspace.ownerId !== caller.$id) {
    throw httpError(403, "Only the workspace owner can share it");
  }
  if (workspace.isSystem) {
    throw httpError(400, "System workspaces cannot be shared");
  }

  const sharedWith = parseSharedWith(workspace.sharedWith);
  const alreadyShared = sharedWith.some(
    (entry) => String(entry.email || "").toLowerCase() === email
  );
  if (alreadyShared) {
    return { done: true, workspace, sharedWith, processed: 0 };
  }

  const target = await findUserByEmail(email);
  if (!target) {
    throw httpError(404, "No account with that email. Ask them to register first.");
  }
  if (target.status === false) {
    throw httpError(403, "That account is not active.");
  }
  // Sharing is keyed by email, so the target must prove it controls that
  // mailbox. Without this check, an attacker could register a victim's email
  // address and receive access when the owner shares the workspace.
  if (target.emailVerification !== true) {
    throw httpError(
      403,
      "That account must verify its email address before it can be shared with."
    );
  }
  if (target.$id === caller.$id) {
    throw httpError(400, "You already own this workspace");
  }
  if (
    sharedWith.some((entry) => entry.userId === target.$id)
  ) {
    return { done: true, workspace, sharedWith, processed: 0 };
  }

  const { teamId, rotated } = await resolveTeamId(workspace, caller);
  await ensureMembership(teamId, caller.$id, ["owner"]);

  // Only the owner and explicitly shared users may remain in the team.
  await pruneTeamMembers(
    teamId,
    workspace.ownerId,
    new Set(sharedWith.map((entry) => entry.userId))
  );

  if (workspace.teamId !== teamId) {
    await updateDocument(WORKSPACES, workspaceId, { teamId });
  }

  const needsPermissionRewrite =
    !workspace.teamPermissionsApplied || rotated || workspace.teamId !== teamId;

  if (needsPermissionRewrite) {
    const queries = [
      query.equal("workspaceId", [workspaceId]),
      query.limit(PAGE_SIZE),
      query.orderAsc("$createdAt"),
    ];
    if (cursor) queries.push(query.cursorAfter(cursor));

    const page = await listDocuments(IDEAS, queries);
    const documents = page.documents || [];
    const permissions = taskPermissions(
      { ...workspace, teamId, visibility: VIS.SHARED },
      workspace.ownerId
    );

    for (const task of documents) {
      await updateDocument(
        IDEAS,
        task.$id,
        { workspaceId },
        permissions
      );
    }

    if (documents.length >= PAGE_SIZE) {
      return {
        done: false,
        nextCursor: documents[documents.length - 1].$id,
        processed: documents.length,
        sharedWith,
      };
    }

    await updateDocument(WORKSPACES, workspaceId, {
      teamPermissionsApplied: true,
      teamId,
    });
  }

  await ensureMembership(teamId, target.$id, ["member"]);

  const nextSharedWith = [
    ...sharedWith,
    {
      userId: target.$id,
      email,
      name: target.name || "",
    },
  ];

  const updated = await updateDocument(
    WORKSPACES,
    workspaceId,
    {
      visibility: VIS.SHARED,
      teamId,
      sharedWith: serializeSharedWith(nextSharedWith),
    },
    workspacePermissions({
      ownerId: workspace.ownerId,
      visibility: VIS.SHARED,
      teamId,
      isProtected: isProtectedWorkspace(workspace, workspace.ownerId),
    })
  );

  return {
    done: true,
    workspace: updated,
    sharedWith: nextSharedWith,
    processed: 0,
  };
}

async function handleUnshare(body, caller) {
  const workspaceId = String(body.workspaceId || "").trim();
  const userId = String(body.userId || "").trim();

  if (!workspaceId || !userId) {
    throw httpError(400, "workspaceId and userId are required");
  }

  const workspace = await getDocumentOrNull(WORKSPACES, workspaceId);
  if (!workspace) throw httpError(404, "Workspace not found");
  if (workspace.ownerId !== caller.$id) {
    throw httpError(403, "Only the workspace owner can change sharing");
  }
  if (userId === workspace.ownerId) {
    throw httpError(400, "The workspace owner cannot be removed");
  }

  const teamId = workspace.teamId;
  if (teamId) {
    const memberships = await listMemberships(teamId);
    const membership = memberships.find((item) => item.userId === userId);
    if (membership) {
      await deleteMembershipById(teamId, membership.$id);
    }
  }

  const nextSharedWith = parseSharedWith(workspace.sharedWith).filter(
    (entry) => entry.userId !== userId
  );

  // Also evict anyone who is not the owner or an explicitly shared user.
  if (teamId) {
    await pruneTeamMembers(
      teamId,
      workspace.ownerId,
      new Set(nextSharedWith.map((entry) => entry.userId))
    );
  }

  const visibility =
    nextSharedWith.length > 0 ? VIS.SHARED : VIS.PRIVATE;

  const updated = await updateDocument(
    WORKSPACES,
    workspaceId,
    {
      sharedWith: serializeSharedWith(nextSharedWith),
      visibility,
      teamId: teamId || null,
    },
    workspacePermissions({
      ownerId: workspace.ownerId,
      visibility,
      teamId,
      isProtected: isProtectedWorkspace(workspace, workspace.ownerId),
    })
  );

  return { done: true, workspace: updated, sharedWith: nextSharedWith };
}

async function handleDelete(body, caller) {
  const workspaceId = String(body.workspaceId || "").trim();
  const strategy = String(body.strategy || "move");
  const destinationId = String(body.destinationId || "").trim();
  const confirmName = String(body.confirmName ?? "");

  if (!workspaceId) throw httpError(400, "workspaceId is required");
  if (!["move", "delete-tasks"].includes(strategy)) {
    throw httpError(400, "Invalid delete strategy");
  }

  const workspace = await getDocumentOrNull(WORKSPACES, workspaceId);
  if (!workspace) throw httpError(404, "Workspace not found");
  if (workspace.ownerId !== caller.$id) {
    throw httpError(403, "Only the workspace owner can delete it");
  }
  if (workspace.isSystem) {
    throw httpError(400, "System workspaces cannot be deleted");
  }
  if (isProtectedWorkspace(workspace, caller.$id)) {
    throw httpError(400, `${workspace.name} cannot be deleted`);
  }
  // Typed confirmation is compared byte-for-byte: same case, same spaces.
  if (confirmName !== workspace.name) {
    throw httpError(
      400,
      "Type the workspace name exactly to confirm deletion"
    );
  }

  let destination = null;
  if (strategy === "move") {
    if (!destinationId || destinationId === workspaceId) {
      throw httpError(400, "Choose a different destination workspace");
    }
    destination = await getDocumentOrNull(WORKSPACES, destinationId);
    if (!destination) throw httpError(404, "Destination workspace not found");
    if (destination.archivedAt) {
      throw httpError(400, "The destination workspace is archived");
    }

    const sharedWith = parseSharedWith(destination.sharedWith);
    const canUseDestination =
      destination.ownerId === caller.$id ||
      destination.isSystem ||
      destination.visibility === VIS.HOUSEHOLD ||
      sharedWith.some((entry) => entry.userId === caller.$id);
    if (!canUseDestination) {
      throw httpError(403, "You cannot move tasks to that workspace");
    }
  }

  const page = await listDocuments(IDEAS, [
    query.equal("workspaceId", [workspaceId]),
    query.limit(PAGE_SIZE),
  ]);

  const documents = page.documents || [];

  if (documents.length > 0) {
    for (const task of documents) {
      if (strategy === "move") {
        await updateDocument(
          IDEAS,
          task.$id,
          { workspaceId: destinationId },
          taskPermissions(destination, destination.ownerId)
        );
      } else {
        await deleteDocument(IDEAS, task.$id);
      }
    }

    return { done: false, processed: documents.length };
  }

  if (workspace.teamId) {
    await deleteTeam(workspace.teamId);
  }
  await deleteDocument(WORKSPACES, workspaceId);

  return { done: true, processed: 0 };
}

async function handleMigrate(body, caller) {
  const strategy = String(body.strategy || "");

  if (!STRATEGIES.has(strategy)) {
    throw httpError(400, "Invalid migration strategy");
  }
  if (!Array.isArray(caller.labels) || !caller.labels.includes("admin")) {
    throw httpError(403, "Only an admin can migrate tasks");
  }

  await ensureShoppingWorkspace();
  const household =
    strategy === "household" ? await ensureHouseholdWorkspace(caller) : null;

  const queries = [
    query.isNull("workspaceId"),
    query.limit(PAGE_SIZE),
    query.orderAsc("$createdAt"),
  ];

  const page = await listDocuments(IDEAS, queries);
  const documents = page.documents || [];

  const counts = {
    personal: 0,
    work: 0,
    shopping: 0,
    household: 0,
    failed: 0,
  };
  const cache = new Map();

  for (const task of documents) {
    try {
      const tags = Array.isArray(task.tags) ? task.tags : [];
      const ownerId = String(task.userId || "").trim() || caller.$id;
      const ownerName = task.userName || "";
      let destination;
      let permissions;

      if (tags.includes("shopping")) {
        destination = await ensureShoppingWorkspace();
        permissions = taskPermissions(destination, ownerId);
        counts.shopping += 1;
      } else if (strategy === "household") {
        destination = household;
        permissions = taskPermissions(destination, caller.$id);
        counts.household += 1;
      } else if (tags.includes("fs")) {
        const key = `work:${ownerId}`;
        if (!cache.has(key)) {
          cache.set(
            key,
            await ensureUserWorkspace(ownerId, "work", ownerName)
          );
        }
        destination = cache.get(key);
        permissions = taskPermissions(destination, ownerId);
        counts.work += 1;
      } else {
        const key = `personal:${ownerId}`;
        if (!cache.has(key)) {
          cache.set(
            key,
            await ensureUserWorkspace(ownerId, "personal", ownerName)
          );
        }
        destination = cache.get(key);
        permissions = taskPermissions(destination, ownerId);
        counts.personal += 1;
      }

      await updateDocument(
        IDEAS,
        task.$id,
        { workspaceId: destination.$id },
        permissions
      );
    } catch (error) {
      console.error("Migration failed for task", task.$id, error.message);
      counts.failed += 1;
    }
  }

  if (counts.failed > 0) {
    throw httpError(
      500,
      `${counts.failed} task${counts.failed === 1 ? "" : "s"} could not be migrated. Successful tasks were saved; retry to continue.`
    );
  }

  if (documents.length >= PAGE_SIZE) {
    // Processed tasks leave the isNull filter, so the next call takes the
    // next first page. This avoids cursor invalidation after updates.
    return {
      done: false,
      processed: documents.length,
      counts,
    };
  }

  // Lock both collections so document permissions become authoritative.
  await lockCollection(IDEAS);
  await lockCollection(WORKSPACES);

  return {
    done: true,
    processed: documents.length,
    counts,
  };
}

// ─── Handler ─────────────────────────────────────────────────

exports.handler = async (event) => {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: corsHeaders(event), body: "" };
  }
  if (event.httpMethod !== "POST") {
    return reply(event, 405, { error: "Method not allowed" });
  }

  if (!PROJECT || !API_KEY || !DB || !IDEAS || !WORKSPACES) {
    console.error("workspace-admin is not configured");
    return reply(event, 500, { error: "Workspace service is not configured" });
  }

  if (typeof event.body !== "string" || event.body.length > 20000) {
    return reply(event, 413, { error: "Request too large" });
  }

  let body;
  try {
    body = JSON.parse(event.body || "{}");
  } catch {
    return reply(event, 400, { error: "Invalid JSON body" });
  }

  try {
    const caller = await verifyCaller(event);

    switch (body.action) {
      case "share":
        return reply(event, 200, await handleShare(body, caller));
      case "unshare":
        return reply(event, 200, await handleUnshare(body, caller));
      case "delete":
        return reply(event, 200, await handleDelete(body, caller));
      case "migrate":
        return reply(event, 200, await handleMigrate(body, caller));
      case "audit":
        return reply(event, 200, await handleAudit(body, caller));
      default:
        return reply(event, 400, { error: "Unknown action" });
    }
  } catch (error) {
    console.error("workspace-admin error:", error.message);
    const status = Number(error.status) || 500;
    return reply(event, status, {
      error:
        status >= 500
          ? "Workspace request failed"
          : error.message || "Workspace request failed",
    });
  }
};
