# Compounding Engineering Log

Lessons from adding the OpenRouter API provider to pixel-agents.
Each entry: what broke, why, and the fix — so the same mistake is never repeated.

---

## 1. Auto-generated files must be edited at the source

**Symptom**: Added `AgentChatText` and `SendAgentMessage` interfaces to `core/src/messages.ts`. Linter reverted all changes.

**Root cause**: `messages.ts` has an auto-generation banner — it's produced by `scripts/generate-messages.ts` from `core/asyncapi.yaml`. CI runs `asyncapi:generate` then `git diff --exit-code core/src/messages.ts`; any non-empty diff fails the build.

**Fix**: Edit `core/asyncapi.yaml` (add schema definitions + union membership), then run `npm run asyncapi:generate` to regenerate.

**Rule**: Never hand-edit `core/src/messages.ts`. Always edit `core/asyncapi.yaml` and regenerate.

---

## 2. Generated types are the source of truth for field names

**Symptom**: `TS2353: 'agentId' does not exist in type 'SendAgentMessage'`. Server handler used `msg.agentId`, webview sent `{ type: 'sendAgentMessage', agentId, content }`.

**Root cause**: The asyncapi schema defined the field as `id`, not `agentId`. The generated interface uses `id`. Both server and client code assumed `agentId`.

**Fix**: Changed all references to `id` — both `transport.send({ type: 'sendAgentMessage', id: agentId, content })` in the webview and `msg.id as number` in the server handler.

**Rule**: After regenerating `messages.ts`, grep for every new message type's usage and verify field names match the generated interface exactly.

---

## 3. `existingAgents` must carry all agent metadata

**Symptom**: Chat panel didn't appear. `hooksOnlyAgents` set was empty despite the server knowing the agent was API-managed.

**Root cause**: `existingAgents` message (sent on initial connect) didn't include `hooksOnlyAgents`. The `hooksOnly` flag was only in `agentCreated` (sent when agents are created live). API agents created before the webview connects are only seen via `existingAgents`.

**Fix**: Added `hooksOnlyAgents` field to the `ExistingAgents` schema in asyncapi.yaml, populated it server-side, and read it client-side in the `existingAgents` handler.

**Rule**: Any per-agent metadata needed by the UI must be in `existingAgents`, not just in `agentCreated`. The initial state snapshot must be complete.

---

## 4. Message ordering is not guaranteed to match processing assumptions

**Symptom**: Characters not visible. Console showed `layoutLoaded: adding 0 pending agents` then `existingAgents: pendingAgents count=1, layoutReady=true`.

**Root cause**: The server sends messages in this order: assets → layout → settings → existingAgents. The webview's `layoutLoaded` handler drains `pendingAgents`, but `existingAgents` arrives AFTER `layoutLoaded`. So the queue is empty when layout processes it, and full when nobody drains it.

**Fix**: In the `existingAgents` handler, check `layoutReadyRef.current` — if true, add agents immediately instead of waiting for another `layoutLoaded`.

**Rule**: When buffering work between two async events, handle both orderings: "buffer arrives first" AND "processor arrives first". Don't assume one specific order.

---

## 5. Characters need an explicit idle signal to start wandering

**Symptom**: Character created but sat at desk forever, never walked around.

**Root cause**: `createCharacter()` sets `isActive: true` and `state: CharacterState.TYPE`. The character only transitions to IDLE (and starts wandering) when `isActive` becomes false, which happens when `agentStatus: 'waiting'` arrives. For API agents created before the webview connects, this status was never broadcast.

**Fix**: After creating the API agent, immediately broadcast `agentStatus: { id, status: 'waiting', awaitingInput: true }`.

**Rule**: When creating entities that have a "resting" default state, broadcast the initial status explicitly. Don't assume the UI will infer the state from the entity's existence.

---

## 6. UI positioning must respect the content boundary

**Symptom**: Chat panel overlapped the pixel office, hiding the canvas.

**Root cause**: Chat panel was `absolute bottom-12 left-1/2 -translate-x-1/2` (center-bottom), which sits on top of the canvas.

**Fix**: Repositioned to `absolute right-0 top-1/2 -translate-y-1/2` (right edge, vertically centered) so it's flush with the screen edge and doesn't obscure the office.

**Rule**: When adding overlay UI to a full-screen canvas app, position it at screen edges and consider whether it blocks the primary content.

---

## 7. Environment variable loading order matters

**Symptom**: OpenRouter agent not created despite `.env` having `OPENROUTER_API_KEY`.

**Root cause**: Shell environment had an expired `OPENROUTER_API_KEY` that took precedence over `.env`. Default `dotenv.config()` doesn't override existing env vars.

**Fix**: Used `dotenv.config({ override: true })` to force `.env` values to take precedence.

**Rule**: When `.env` is the source of truth (not shell), always use `override: true`.

---

## 8. dotenv import syntax in ESM/TypeScript

**Symptom**: `dotenv is not a function` and `no default export` errors.

**Root cause**: Tried `import dotenv from 'dotenv'` (default import) and `import 'dotenv/config'` (side-effect import). The package uses named exports.

**Fix**: `import * as dotenv from 'dotenv'` then `dotenv.config({ override: true })`.

**Rule**: Check package export style before importing. `dotenv` uses namespace exports, not default.

---

## 9. Pre-commit hooks may require tools not in PATH

**Symptom**: Commit blocked by `gitleaks is not installed!`.

**Root cause**: `husky` pre-commit hook runs `gitleaks detect` for secret scanning. Tool wasn't installed.

**Fix**: Installed gitleaks to `~/.local/bin` and ensured PATH includes it when running git.

**Rule**: Check `.husky/pre-commit` before first commit in a new environment. Install required tools proactively.

---

## Summary of patterns

| Pattern                                     | Example from this session                |
| ------------------------------------------- | ---------------------------------------- |
| Don't edit generated files                  | `messages.ts` reverts on lint            |
| Generated types define the contract         | `agentId` vs `id` mismatch               |
| Initial state snapshots must be complete    | `existingAgents` missing `hooksOnly`     |
| Handle both async orderings                 | `layoutLoaded` before `existingAgents`   |
| Broadcast initial entity state              | Characters need `agentStatus: 'waiting'` |
| Overlay UI must not block primary content   | Chat panel covering canvas               |
| Env loading order: override vs inherit      | Shell env trumping `.env`                |
| Check package export style before importing | dotenv namespace exports                 |
| Check pre-commit hooks before first commit  | gitleaks not in PATH                     |
