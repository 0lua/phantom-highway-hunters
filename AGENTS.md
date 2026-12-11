<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Game architecture
- Keep simulation and content data in `src/game/sim` without React or Three imports; one scene stepper advances simulation, audio, rendering and camera so rules stay testable.
- Keep the full-bleed R3F canvas mounted on the client-only index route; Zustand holds discrete UI state and mutable simulation holds per-frame motion to avoid frame-driven React renders.
- Save single-player progress only at the diner using a versioned, validated localStorage snapshot; this game has no connected backend or shared saves.
- Centralize replaceable identity media in `src/assets/identidade/config.ts`; null entries preserve procedural placeholders without missing asset requests.
- Use WEAPON_ORDER for weapon controls and an exhaustive Record<WeaponId, LucideIcon> for UI icons so newly added weapons cannot disappear from selectors.
- Await requestLandscape from the start/resume user gesture before starting the game; keep the portrait coarse-pointer notice as the unsupported-browser fallback.
- Paginate cases and bestiary entries in the journal below 500px landscape height; this preserves full content without requiring a tall scrolling dialog.
