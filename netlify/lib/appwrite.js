/**
 * Shared Appwrite REST helpers for Netlify functions.
 *
 * The rest of the app uses the Appwrite legacy Databases API (via the client
 * SDK), so these helpers keep the same `X-Appwrite-Response-Format: 1.4.0`
 * query syntax and produce the same permission strings as
 * `src/lib/workspaces/permissions.js`.
 */

const ENDPOINT =
  process.env.APPWRITE_ENDPOINT ||
  process.env.REACT_APP_ENDPOINT ||
  "https://cloud.appwrite.io/v1";
const PROJECT =
  process.env.APPWRITE_PROJECT_ID || process.env.REACT_APP_PROJECT_ID;
const API_KEY = process.env.APPWRITE_API_KEY;
const DATABASE_ID =
  process.env.APPWRITE_DATABASE_ID || process.env.REACT_APP_DATABASE_ID;
const IDEAS_COLLECTION_ID =
  process.env.APPWRITE_IDEAS_COLLECTION_ID ||
  process.env.REACT_APP_COLLECTION_ID_IDEAS_TRACKER;
const WORKSPACES_COLLECTION_ID =
  process.env.APPWRITE_WORKSPACES_COLLECTION_ID ||
  process.env.REACT_APP_COLLECTION_ID_WORKSPACES;

const VIS = { PRIVATE: "private", SHARED: "shared", HOUSEHOLD: "household" };

function queryString(queries) {
  return queries
    .map((q) => `queries[]=${encodeURIComponent(q)}`)
    .join("&");
}

const query = {
  equal: (attribute, values) =>
    `equal("${attribute}", ${JSON.stringify(values)})`,
  lessThanEqual: (attribute, values) =>
    `lessThanEqual("${attribute}", ${JSON.stringify(values)})`,
  greaterThanEqual: (attribute, values) =>
    `greaterThanEqual("${attribute}", ${JSON.stringify(values)})`,
  isNull: (attribute) => `isNull("${attribute}")`,
  orderAsc: (attribute) => `orderAsc("${attribute}")`,
  limit: (value) => `limit(${value})`,
  offset: (value) => `offset(${value})`,
};

async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`${ENDPOINT}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Appwrite-Project": PROJECT,
      "X-Appwrite-Key": API_KEY,
      // Without this header the server parses the new TablesDB query format
      // and rejects the legacy queries used throughout the app.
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

function isConflict(error) {
  return error.status === 409 || error.code === 409;
}

async function listDocuments(collectionId, queries = []) {
  const qs = queryString(queries);
  return api(
    `/databases/${DATABASE_ID}/collections/${collectionId}/documents${
      qs ? `?${qs}` : ""
    }`
  );
}

async function getDocument(collectionId, documentId) {
  return api(
    `/databases/${DATABASE_ID}/collections/${collectionId}/documents/${documentId}`
  );
}

async function createDocument(
  collectionId,
  documentId,
  data,
  permissions
) {
  return api(
    `/databases/${DATABASE_ID}/collections/${collectionId}/documents`,
    {
      method: "POST",
      body: { documentId, data, permissions },
    }
  );
}

async function updateDocument(collectionId, documentId, data) {
  return api(
    `/databases/${DATABASE_ID}/collections/${collectionId}/documents/${documentId}`,
    { method: "PATCH", body: { data } }
  );
}

// ─── Permission strings (mirror src/lib/workspaces/permissions.js) ───

const unique = (values) => Array.from(new Set(values.filter(Boolean)));

function userAccess(userId, { canDelete = true } = {}) {
  if (!userId || userId === "system") return [];
  const role = `user:${userId}`;
  const permissions = [`read("${role}")`, `update("${role}")`];
  if (canDelete) permissions.push(`delete("${role}")`);
  return permissions;
}

function teamAccess(teamId) {
  if (!teamId) return [];
  const role = `team:${teamId}`;
  return [`read("${role}")`, `update("${role}")`, `delete("${role}")`];
}

function usersAccess() {
  return ['read("users")', 'update("users")', 'delete("users")'];
}

function workspacePermissions({ ownerId, visibility, teamId, isProtected = false }) {
  const permissions = userAccess(ownerId, { canDelete: !isProtected });
  if (visibility === VIS.SHARED && teamId) {
    permissions.push(`read("team:${teamId}")`);
  }
  if (visibility === VIS.HOUSEHOLD) {
    permissions.push('read("users")');
  }
  return unique(permissions);
}

function taskPermissions(workspace, fallbackOwnerId) {
  if (!workspace) return userAccess(fallbackOwnerId);
  if (workspace.isSystem || workspace.visibility === VIS.HOUSEHOLD) {
    return usersAccess();
  }
  if (workspace.visibility === VIS.SHARED && workspace.teamId) {
    return unique([
      ...teamAccess(workspace.teamId),
      ...userAccess(workspace.ownerId || fallbackOwnerId),
    ]);
  }
  return userAccess(workspace.ownerId || fallbackOwnerId);
}

const appwrite = {
  endpoint: ENDPOINT,
  project: PROJECT,
  apiKey: API_KEY,
  databaseId: DATABASE_ID,
  ideasCollectionId: IDEAS_COLLECTION_ID,
  workspacesCollectionId: WORKSPACES_COLLECTION_ID,
  listDocuments,
  getDocument,
  createDocument,
  updateDocument,
  isConflict,
};

module.exports = {
  appwrite,
  query,
  queryString,
  api,
  isConflict,
  taskPermissions,
  workspacePermissions,
};
