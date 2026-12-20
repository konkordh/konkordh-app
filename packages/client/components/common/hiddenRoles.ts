/**
 * Konkord: the role our bot gives to whoever uses our app (it keeps the calls
 * of these servers out of Stoat's own app, where they'd be a separate call).
 * It says nothing about the person, so profiles don't list it; server settings
 * still do. Same list as KONKORD_MEMBER_ROLES on the voice server.
 */
const MEMBER_ROLES = new Set([
  "01M5Z6Y8499EZHEPXCHTT0CXJ1", // our first server
  "01M6GRRCE7NECZ5XN5P2XS9G22", // Konkordh
]);

/** The servers of those roles, same order */
const MEMBER_SERVERS = new Set([
  "01M34X8RXB15V1FMF9APG39QZ9", // our first server
  "01M6GRQP6V3NM58EME028QF4CZ", // Konkordh
]);

/** One of our servers, whose channels show only with the role above */
export function isMemberServer(id: string) {
  return MEMBER_SERVERS.has(id);
}

export function isHiddenRole(id: string) {
  return MEMBER_ROLES.has(id);
}
