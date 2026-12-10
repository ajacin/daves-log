#!/usr/bin/env node
/**
 * Disable new Appwrite account creation by setting the project's Users limit
 * to the current number of users.
 *
 * This is the authoritative switch: the browser talks to Appwrite directly,
 * so removing the registration page is not enough to stop `account.create()`.
 *
 * Usage:
 *   APPWRITE_ENDPOINT=https://cloud.appwrite.io/v1 \
 *   APPWRITE_PROJECT_ID=... \
 *   APPWRITE_API_KEY=... \
 *   CONFIRM_DISABLE_SIGNUP=yes \
 *   node scripts/disable-signup.mjs
 *
 * The API key needs permission to read users and update project policies.
 * Server-side user creation with an API key still works after this.
 */

const endpoint = (
  process.env.APPWRITE_ENDPOINT || "https://cloud.appwrite.io/v1"
).replace(/\/$/, "");
const project = process.env.APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;

if (!project || !apiKey) {
  console.error("Set APPWRITE_PROJECT_ID and APPWRITE_API_KEY.");
  process.exit(1);
}

if (process.env.CONFIRM_DISABLE_SIGNUP !== "yes") {
  console.error(
    "Refusing to change the policy. Re-run with CONFIRM_DISABLE_SIGNUP=yes."
  );
  process.exit(1);
}

const headers = {
  "X-Appwrite-Project": project,
  "X-Appwrite-Key": apiKey,
  "Content-Type": "application/json",
};

async function main() {
  const usersRes = await fetch(`${endpoint}/users?limit=1`, { headers });
  const users = await usersRes.json().catch(() => ({}));

  if (!usersRes.ok) {
    throw new Error(
      `Could not count users (${usersRes.status}): ${
        users.message || "unknown error"
      }`
    );
  }

  const total = Number(users.total);
  if (!Number.isInteger(total) || total < 1) {
    throw new Error(`Unexpected user total: ${users.total}`);
  }

  console.log(`Current users: ${total}`);
  console.log(`Setting Users limit to ${total} (new signups will be blocked).`);

  const policyRes = await fetch(`${endpoint}/project/policies/user-limit`, {
    method: "PATCH",
    headers,
    body: JSON.stringify({ total }),
  });

  const policy = await policyRes.json().catch(() => ({}));
  if (!policyRes.ok) {
    throw new Error(
      `Could not update the Users limit (${policyRes.status}): ${
        policy.message || "unknown error"
      }`
    );
  }

  console.log("Users limit updated. Existing users can still sign in.");
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
